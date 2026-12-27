import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PermanentJobError } from '../jobTypes';
import { errorKind, safeJobError } from '../safeJobError';

describe('safeJobError', () => {
  it('keeps what failed and the class name, never the message', () => {
    const error = safeJobError('Export #4, notes', new TypeError('secret note title'));
    assert.equal(error.message, 'Export #4, notes: TypeError');
    assert.equal(error.cause, undefined);
    assert.ok(!`${error.stack}`.includes('secret'));
  });

  it('prefers the error code, also one of a wrapped cause', () => {
    const driver = Object.assign(new Error("Duplicate entry 'a@b.c'"), { code: 'ER_DUP_ENTRY' });
    assert.equal(safeJobError('Erase #1', driver).message, 'Erase #1: ER_DUP_ENTRY');
    const wrapped = new Error("Failed query: insert ... params: a@b.c", { cause: driver });
    assert.equal(safeJobError('Erase #1', wrapped).message, 'Erase #1: ER_DUP_ENTRY');
  });

  it('ignores a code that is not a plain code', () => {
    const odd = Object.assign(new Error('m'), { code: 'no such file: /home/a@b.c' });
    assert.equal(errorKind(odd), 'Error');
  });

  it('passes a PermanentJobError through', () => {
    const permanent = new PermanentJobError('the export is gone');
    assert.equal(safeJobError('Export #4', permanent), permanent);
  });

  it('a thrown value that is not an error does not reach the message', () => {
    assert.equal(safeJobError('Export #4', 'a@b.c').message, 'Export #4: unknown error');
    assert.equal(safeJobError('Export #4', null).message, 'Export #4: unknown error');
  });
});
