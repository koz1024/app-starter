import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { makeProvider } from '../fixtures/Provider.generated';

describe('Provider', () => {
  it('never puts the sealed secret in toJSON, only the hint', () => {
    const json = makeProvider({ secret: 'v1:sealed', secretHint: '••••1234' }).toJSON();
    assert.equal('secret' in json, false);
    assert.equal(json.secretHint, '••••1234');
  });

  it('rejects invalid config JSON via withUpdates', () => {
    const provider = makeProvider({ config: '{}' });
    assert.throws(() => provider.withUpdates({ config: 'not-json' }), /Invalid JSON/);
  });
});
