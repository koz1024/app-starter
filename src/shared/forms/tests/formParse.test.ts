import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { blankToNullIfPresent, emptyToNull, parseIdList, parseOptionalId, toBoolean } from '../formParse';

describe('emptyToNull', () => {
  it('turns blank and absent into null', () => {
    assert.equal(emptyToNull(''), null);
    assert.equal(emptyToNull(undefined), null);
  });
  it('leaves other values alone, including 0 and whitespace', () => {
    assert.equal(emptyToNull('3'), '3');
    assert.equal(emptyToNull(0), 0);
    assert.equal(emptyToNull(' '), ' ');
    assert.equal(emptyToNull(null), null);
  });
});

describe('blankToNullIfPresent', () => {
  it('clears a key that is present but blank', () => {
    assert.equal(blankToNullIfPresent({ pageId: '' }, 'pageId'), null);
  });
  it('leaves an absent key undefined', () => {
    assert.equal(blankToNullIfPresent({ name: 'x' }, 'pageId'), undefined);
  });
  it('passes a filled value through', () => {
    assert.equal(blankToNullIfPresent({ pageId: '4' }, 'pageId'), '4');
  });
});

describe('parseIdList', () => {
  it('is empty for absent and blank', () => {
    assert.deepEqual(parseIdList(undefined), []);
    assert.deepEqual(parseIdList(null), []);
    assert.deepEqual(parseIdList(''), []);
  });
  it('accepts a scalar or a list', () => {
    assert.deepEqual(parseIdList('3'), [3]);
    assert.deepEqual(parseIdList(['1', '2']), [1, 2]);
  });
  it('drops junk, zero, negatives and decimals', () => {
    assert.deepEqual(parseIdList(['1', 'x', '0', '-2', '1.5', '7']), [1, 7]);
  });
});

describe('parseOptionalId', () => {
  it('is undefined for absent, blank and junk', () => {
    for (const raw of [undefined, '', 'abc', '0', '-3', '1.5']) assert.equal(parseOptionalId(raw), undefined, String(raw));
  });
  it('reads a positive integer', () => {
    assert.equal(parseOptionalId('12'), 12);
  });
});

describe('toBoolean', () => {
  it('reads a checkbox, alone or after its hidden "false"', () => {
    assert.equal(toBoolean('on'), true);
    assert.equal(toBoolean(['false', 'true']), true);
    assert.equal(toBoolean('false'), false);
    assert.equal(toBoolean(true), true);
  });
});
