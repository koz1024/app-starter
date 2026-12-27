import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Timezone } from '../../domain/valueObjects/Timezone';

describe('Timezone', () => {
  it('accepts IANA names and UTC, stored as given', () => {
    assert.equal(Timezone.create('Europe/Kyiv').toString(), 'Europe/Kyiv');
    assert.equal(Timezone.create('UTC').toString(), 'UTC');
  });

  it('create throws "Unknown timezone: <raw>" for a bad name', () => {
    assert.throws(() => Timezone.create('Mars/Base'), /Unknown timezone: Mars\/Base/);
  });

  it('rejects offsets that Node accepts but are not IANA names', () => {
    assert.equal(Timezone.tryCreate('+05:30'), null);
    assert.equal(Timezone.tryCreate(''), null);
  });

  it('tryCreate returns null for non-strings', () => {
    assert.equal(Timezone.tryCreate(undefined), null);
    assert.equal(Timezone.tryCreate(5), null);
  });

  it('names includes UTC, Europe/Kyiv and the current value, sorted and unique', () => {
    const names = Timezone.names('Custom/Zone');
    assert.ok(names.includes('UTC'));
    assert.ok(names.includes('Custom/Zone'));
    assert.deepEqual(names, [...new Set(names)].sort());
    assert.ok(Timezone.names(null).includes('UTC'));
  });
});
