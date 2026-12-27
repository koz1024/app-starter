import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { jwtUser } from '../../../../shared/tests/support/users';
import { BadRequestException } from '@nestjs/common';
import type { Response } from 'express';
import { ChargeWebController } from '../../infrastructure/controllers/ChargeWebController';
import { ChargeApiController } from '../../infrastructure/controllers/ChargeApiController';
import { parseRefundTarget } from '../../infrastructure/controllers/formParse';
import { makeCharge } from '../fixtures/Charge.generated';

const owner = jwtUser(6, { email: 'o@x.io', role: 'user' });
const admin = jwtUser(1, { email: 'a@x.io', role: 'admin' });

function build() {
  const listCalls: unknown[][] = [];
  const refundCalls: unknown[][] = [];
  const admin_ = {
    list: async (...args: unknown[]) => {
      listCalls.push(args);
      return { rows: [], page: 2, pageSize: 20, total: 45, totalPages: 3 };
    },
    detail: async (id: number, ownerId?: number) => ({ charge: { id }, ownerId }),
  };
  const refunds = {
    refundItems: async (...args: unknown[]) => {
      refundCalls.push(args);
      return makeCharge({ id: 5 });
    },
  };
  const headers: Record<string, string> = {};
  const res = {
    setHeader: (k: string, v: string) => { headers[k] = v; },
    status(code: number) { this.code = code; return this; },
    send(body: string) { this.body = body; return this; },
    code: 0, body: undefined as string | undefined,
  };
  return {
    web: new ChargeWebController(admin_ as never, refunds as never),
    api: new ChargeApiController(admin_ as never, refunds as never),
    listCalls, refundCalls, headers, res,
  };
}

describe('parseRefundTarget', () => {
  it('reads all, one item id (a form posts a scalar), or a list', () => {
    assert.equal(parseRefundTarget({ all: 'true' }), 'all');
    assert.equal(parseRefundTarget({ all: true }), 'all');
    assert.deepEqual(parseRefundTarget({ itemIds: '4' }), [4]);
    assert.deepEqual(parseRefundTarget({ itemIds: ['4', 5, '4'] }), [4, 5]);
  });

  it('rejects an empty or malformed request with 400', () => {
    for (const body of [undefined, {}, { all: 'false' }, { itemIds: '' }, { itemIds: [] }, { itemIds: 'x' }, { itemIds: [0] }, { itemIds: [1.5] }]) {
      assert.throws(() => parseRefundTarget(body), BadRequestException);
    }
  });
});

describe('ChargeWebController', () => {
  it('scopes the list to the owner, passes the filters and keeps them in the page links', async () => {
    const { web, listCalls } = build();
    const data = await web.list({} as Response, owner, 'paid', ' a@b ', '2024-01-01', undefined, '2');
    assert.deepEqual(listCalls[0], [{ status: 'paid', email: ' a@b ', from: '2024-01-01', to: undefined, page: 2 }, 6]);
    assert.deepEqual(data.filters, { status: 'paid', email: 'a@b', from: '2024-01-01', to: '' });
    assert.equal(data.pagination.hasPrev, true);
    assert.equal(data.pagination.hasNext, true);
    assert.equal(data.pagination.query, 'status=paid&email=a%40b&from=2024-01-01&');
  });

  it('does not scope the list for an admin, and scopes any other user to themselves', async () => {
    const { web, listCalls } = build();
    await web.list({} as Response, admin);
    assert.equal(listCalls[0][1], undefined);
    await web.list({} as Response, jwtUser(3, { email: 'p@x.io', role: 'user' }));
    assert.equal(listCalls[1][1], 3);
  });

  it('refunds the posted items under the caller\'s scope and navigates to the detail page', async () => {
    const { web, refundCalls, headers, res } = build();
    await web.refund(5, { itemIds: ['3'] }, owner, res as unknown as Response);
    assert.deepEqual(refundCalls[0], [5, [3], 6]);
    assert.equal(res.code, 200);
    assert.deepEqual(JSON.parse(headers['HX-Location']), { path: '/charges/5', target: '#main', swap: 'innerHTML' });
  });

  it('refunds everything for { all: "true" }; an empty body is 400 and refunds nothing', async () => {
    const { web, refundCalls, res } = build();
    await web.refund(5, { all: 'true' }, admin, res as unknown as Response);
    assert.deepEqual(refundCalls[0], [5, 'all', undefined]);
    await assert.rejects(() => web.refund(5, {}, owner, res as unknown as Response), BadRequestException);
    assert.equal(refundCalls.length, 1);
  });
});

describe('ChargeApiController', () => {
  it('lists with paging fields and returns the detail under the owner scope', async () => {
    const { api } = build();
    const list = await api.list(owner, undefined, undefined, undefined, undefined, '2');
    assert.deepEqual([list.page, list.total, list.totalPages], [2, 45, 3]);
    assert.equal((await api.getById(4, owner) as { ownerId?: number }).ownerId, 6);
  });

  it('refunds and returns the charge', async () => {
    const { api, refundCalls } = build();
    const result = await api.refund(5, { itemIds: [1, 2] }, owner);
    assert.deepEqual(refundCalls[0], [5, [1, 2], 6]);
    assert.equal(result.id, 5);
  });
});
