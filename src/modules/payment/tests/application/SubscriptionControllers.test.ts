import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { jwtUser } from '../../../../shared/tests/support/users';
import { BadRequestException } from '@nestjs/common';
import type { Response } from 'express';
import { SubscriptionWebController } from '../../infrastructure/controllers/SubscriptionWebController';
import { SubscriptionApiController } from '../../infrastructure/controllers/SubscriptionApiController';
import { parseCancelWhen } from '../../infrastructure/controllers/formParse';

const owner = jwtUser(6, { email: 'o@x.io', role: 'user' });
const admin = jwtUser(1, { email: 'a@x.io', role: 'admin' });

function build() {
  const listCalls: unknown[][] = [];
  const cancelCalls: unknown[][] = [];
  const adminService = {
    list: async (...args: unknown[]) => {
      listCalls.push(args);
      return { rows: [], page: 2, pageSize: 20, total: 45, totalPages: 3 };
    },
    detail: async (id: number, ownerId?: number) => ({ subscription: { id }, ownerId }),
  };
  const service = {
    cancel: async (...args: unknown[]) => {
      cancelCalls.push(args);
      return { toJSON: () => ({ id: args[0] }) };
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
    web: new SubscriptionWebController(adminService as never, service as never),
    api: new SubscriptionApiController(adminService as never, service as never),
    listCalls, cancelCalls, headers, res,
  };
}

describe('parseCancelWhen', () => {
  it('accepts period_end and now', () => {
    assert.equal(parseCancelWhen({ when: 'period_end' }), 'period_end');
    assert.equal(parseCancelWhen({ when: 'now' }), 'now');
  });

  it('rejects anything else with 400', () => {
    for (const body of [undefined, null, {}, [], { when: 'later' }, { when: '' }, 'now']) {
      assert.throws(() => parseCancelWhen(body), BadRequestException);
    }
  });
});

describe('SubscriptionWebController', () => {
  it('scopes the list to the owner, passes the status filter and keeps it in the page links', async () => {
    const { web, listCalls } = build();
    const data = await web.list({} as Response, owner, ' active ', '2');
    assert.deepEqual(listCalls[0], [{ status: ' active ', page: 2 }, 6]);
    assert.deepEqual(data.filters, { status: 'active' });
    assert.equal(data.pagination.hasPrev, true);
    assert.equal(data.pagination.hasNext, true);
    assert.equal(data.pagination.query, 'status=active&');
  });

  it('does not scope the list for an admin, and scopes any other user to themselves', async () => {
    const { web, listCalls } = build();
    await web.list({} as Response, admin);
    assert.equal(listCalls[0][1], undefined);
    await web.list({} as Response, jwtUser(3, { email: 'p@x.io', role: 'user' }));
    assert.equal(listCalls[1][1], 3);
  });

  it('cancels under the caller\'s owner scope and navigates to the detail page', async () => {
    const { web, cancelCalls, headers, res } = build();
    await web.cancel(5, { when: 'now' }, owner, res as unknown as Response);
    assert.deepEqual(cancelCalls[0], [5, 'now', { ownerId: 6 }]);
    assert.equal(res.code, 200);
    assert.deepEqual(JSON.parse(headers['HX-Location']), { path: '/subscriptions/5', target: '#main', swap: 'innerHTML' });
  });

  it('an unparsable body is 400 and cancels nothing', async () => {
    const { web, cancelCalls, res } = build();
    await assert.rejects(() => web.cancel(5, {}, owner, res as unknown as Response), BadRequestException);
    assert.equal(cancelCalls.length, 0);
  });
});

describe('SubscriptionApiController', () => {
  it('lists with paging fields and returns the detail under the owner scope', async () => {
    const { api } = build();
    const list = await api.list(owner, undefined, '2');
    assert.deepEqual([list.page, list.total, list.totalPages], [2, 45, 3]);
    assert.equal((await api.getById(4, owner) as { ownerId?: number }).ownerId, 6);
  });

  it('cancels at period end and returns the subscription', async () => {
    const { api, cancelCalls } = build();
    const result = await api.cancel(5, { when: 'period_end' }, owner);
    assert.deepEqual(cancelCalls[0], [5, 'period_end', { ownerId: 6 }]);
    assert.deepEqual(result, { subscription: { id: 5 } });
  });
});
