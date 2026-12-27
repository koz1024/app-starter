import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { formatDate, dateHelper } from '../formatDate';

const source = readFileSync(join(process.cwd(), 'web/js/format-date.js'), 'utf8');
const sandbox: { formatDate?: any; dateHelper?: any } = {};
vm.runInNewContext(source, { window: sandbox, Intl, Date, String, isNaN });

const NOON_UTC = '2026-12-21T12:00:00Z';
const copies: [string, (v: unknown, tz?: string | null) => string, (v: unknown, o?: any) => string][] = [
  ['server', formatDate, dateHelper],
  ['client', (v, tz) => sandbox.formatDate(v, tz), (v, o) => sandbox.dateHelper(v, o)],
];

describe('formatDate (server and client copies agree)', () => {
  for (const [name, format, helper] of copies) {
    describe(name, () => {
      it('shows the date in the user timezone', () => {
        assert.match(format(NOON_UTC, 'Asia/Tokyo'), /Dec 21, 2026, 9:00 PM/);
        assert.match(format(NOON_UTC, 'America/New_York'), /Dec 21, 2026, 7:00 AM/);
      });
      it('a missing, blank or unsupported zone means UTC', () => {
        for (const tz of [null, undefined, '', 'Not/AZone', '+05:30']) {
          assert.match(format(NOON_UTC, tz), /Dec 21, 2026, 12:00 PM/);
        }
      });
      it('empty values are empty and unparsable ones are shown as given', () => {
        assert.equal(format(null, 'UTC'), '');
        assert.equal(format('', 'UTC'), '');
        assert.equal(format('soon', 'UTC'), 'soon');
      });
      it('the helper reads the zone from options.data.root.user', () => {
        const options = { data: { root: { user: { timezone: 'Asia/Tokyo' } } } };
        assert.match(helper(NOON_UTC, options), /9:00 PM/);
        assert.match(helper(NOON_UTC, { data: { root: {} } }), /12:00 PM/);
        assert.match(helper(NOON_UTC), /12:00 PM/);
      });
    });
  }
});
