/**
 * Real-SQL checks: the payments report reads of `ChargeStore`
 * (`findPaidBetween`, `countByStatusCreatedBetween`, `findEffectiveFiltered`).
 * Needs DATABASE_URL pointing at a throwaway database with the migrations applied.
 */
import 'reflect-metadata';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createPool, type Pool } from 'mysql2/promise';
import { drizzle } from 'drizzle-orm/mysql2';
import { eq, inArray } from 'drizzle-orm';
import type { AppDb } from '../../../../shared/persistence/db';
import { ChargeStore } from '../../infrastructure/stores/ChargeStore';
import { charges } from '../../infrastructure/schemas/charges.generated';
import { charge_events } from '../../infrastructure/schemas/charge_events.generated';
import { storedCriteriaFor } from '../../domain/services/effectiveChargeStatus';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');
if (url.includes(':3306')) throw new Error('Refusing to run against port 3306');

const OWNER = 880036;
const OTHER_OWNER = 880037;
const FROM = new Date('2030-01-10T00:00:00Z');
const TO = new Date('2030-01-17T00:00:00Z');

let pool: Pool;
let db: AppDb;
let store: ChargeStore;
const created: number[] = [];

before(() => {
  pool = createPool(url);
  db = drizzle(pool);
  store = new ChargeStore(db);
});

after(async () => {
  if (created.length > 0) await db.delete(charge_events).where(inArray(charge_events.chargeId, created));
  await db.delete(charges).where(inArray(charges.ownerId, [OWNER, OTHER_OWNER]));
  await pool.end();
});

async function insertCharge(status: string, createdAt: Date, extra: { paidAt?: Date; owner?: number; deleted?: boolean; failedEvents?: number } = {}): Promise<number> {
  const r = await db.insert(charges).values({
    contextType: 'order', contextId: 1, metadata: '{}', payerId: 1, priceId: 1, providerId: 1,
    amount: '9.99', currencyCode: 'USD', status, ownerId: extra.owner ?? OWNER,
    createdAt, paidAt: extra.paidAt ?? null, deletedAt: extra.deleted ? new Date() : null,
  });
  const id = r[0].insertId;
  created.push(id);
  for (let i = 0; i < (extra.failedEvents ?? 0); i++) {
    await db.insert(charge_events).values({ chargeId: id, type: 'failed', payload: '{}' });
  }
  return id;
}

const day = (d: number, h = 12) => new Date(Date.UTC(2030, 0, d, h));

describe('ChargeStore payments report reads', () => {
  it('findPaidBetween: paid only, [from, to), owner scoped, not soft-deleted', async () => {
    const atFrom = await insertCharge('paid', day(1), { paidAt: FROM });
    const atTo = await insertCharge('paid', day(1), { paidAt: TO });
    const inside = await insertCharge('paid', day(1), { paidAt: day(12) });
    await insertCharge('pending', day(12));
    await insertCharge('paid', day(1), { paidAt: day(12), deleted: true });
    await insertCharge('paid', day(1), { paidAt: day(12), owner: OTHER_OWNER });
    const ids = (await store.findPaidBetween(FROM, TO, OWNER)).map((c) => c.id);
    assert.deepEqual(ids, [atFrom, inside]);
    assert.ok(!ids.includes(atTo));
    const all = (await store.findPaidBetween(FROM, TO, undefined)).map((c) => c.id);
    assert.ok(all.length >= ids.length + 1);
  });

  it('countByStatusCreatedBetween: groups on status and ever-failed; several failed events count once', async () => {
    await insertCharge('canceled', day(14), { owner: OTHER_OWNER });
    const rows = await store.countByStatusCreatedBetween(day(13, 0), day(14, 0), OTHER_OWNER);
    assert.deepEqual(rows, []);
    await insertCharge('canceled', day(13), { owner: OTHER_OWNER, failedEvents: 2 });
    await insertCharge('canceled', day(13), { owner: OTHER_OWNER });
    await insertCharge('pending', day(14, 0), { owner: OTHER_OWNER });
    const grouped = await store.countByStatusCreatedBetween(day(13, 0), day(14, 0), OTHER_OWNER);
    const key = (g: { status: string; everFailed: boolean }) => `${g.status}:${g.everFailed}`;
    assert.deepEqual(grouped.map((g) => [key(g), g.count]).sort(), [['canceled:false', 1], ['canceled:true', 1]]);
  });

  it('findEffectiveFiltered: each effective filter returns exactly its charges, newest first', async () => {
    const owner = OTHER_OWNER;
    const failedThenCanceled = await insertCharge('canceled', day(15, 1), { owner, failedEvents: 1 });
    const failedThenPaid = await insertCharge('paid', day(15, 2), { owner, failedEvents: 1, paidAt: day(15, 3) });
    const plainCanceled = await insertCharge('canceled', day(15, 4), { owner });
    const plainPending = await insertCharge('pending', day(15, 5), { owner });
    const storedFailed = await insertCharge('failed', day(15, 6), { owner });
    const w = { from: day(15, 0), to: day(16, 0) };
    const ids = async (e: 'pending' | 'paid' | 'failed' | 'canceled' | undefined) =>
      (await store.findEffectiveFiltered({ statusCriteria: e ? storedCriteriaFor(e) : undefined, ...w }, 0, 50, owner)).rows.map((r) => r.charge.id);
    assert.deepEqual(await ids('failed'), [storedFailed, failedThenCanceled]);
    assert.deepEqual(await ids('canceled'), [plainCanceled]);
    assert.deepEqual(await ids('paid'), [failedThenPaid]);
    assert.deepEqual(await ids('pending'), [plainPending]);
    assert.deepEqual(await ids(undefined), [storedFailed, plainPending, plainCanceled, failedThenPaid, failedThenCanceled]);
  });

  it('findEffectiveFiltered: offset, limit, total and ever-failed flag', async () => {
    const page = await store.findEffectiveFiltered({ from: day(15, 0), to: day(16, 0) }, 1, 2, OTHER_OWNER);
    assert.equal(page.total, 5);
    assert.equal(page.rows.length, 2);
    const flags = (await store.findEffectiveFiltered({ from: day(15, 0), to: day(16, 0) }, 0, 50, OTHER_OWNER)).rows;
    assert.equal(flags.filter((r) => r.everFailed).length, 2);
  });
});
