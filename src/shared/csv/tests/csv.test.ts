import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Response } from 'express';
import { csvCell, toCsv } from '../csv';
import { sendCsv } from '../sendCsv';

describe('csvCell', () => {
  it('leaves plain text and numbers bare, and null empty', () => {
    assert.equal(csvCell('abc'), 'abc');
    assert.equal(csvCell(1.5), '1.5');
    assert.equal(csvCell(0), '0');
    assert.equal(csvCell(null), '');
  });

  it('quotes a cell with a comma, a quote, CR or LF and doubles the quotes', () => {
    assert.equal(csvCell('a,b'), '"a,b"');
    assert.equal(csvCell('say "hi"'), '"say ""hi"""');
    assert.equal(csvCell('a\nb'), '"a\nb"');
    assert.equal(csvCell('a\rb'), '"a\rb"');
  });

  it('prefixes an apostrophe to a cell starting with =, +, -, @, a tab or a carriage return', () => {
    for (const c of ['=1+1', '+1', '-1', '@sum', '\tx', '\rx']) {
      assert.ok(csvCell(c).replace(/^"/, '').startsWith("'"), JSON.stringify(c));
    }
    assert.equal(csvCell('=A1'), "'=A1");
    assert.equal(csvCell('=A1,B'), `"'=A1,B"`);
  });

  it('does not prefix a number, even a negative one', () => {
    assert.equal(csvCell(-3), '-3');
  });

  it('does not prefix a formula character that is not first', () => {
    assert.equal(csvCell('a=b'), 'a=b');
  });
});

describe('toCsv', () => {
  it('starts with a BOM, joins lines with CRLF and ends with one', () => {
    assert.equal(toCsv(['a', 'b'], [['1', null], [2, 'x,y']]), '\uFEFFa,b\r\n1,\r\n2,"x,y"\r\n');
  });

  it('gives only the header for no rows', () => {
    assert.equal(toCsv(['a'], []), '\uFEFFa\r\n');
  });
});

describe('sendCsv', () => {
  it('sends 200 with the CSV content type and an attachment filename', () => {
    const headers: Record<string, string> = {};
    let status = 0;
    let sent = '';
    const res = {
      status: (n: number) => { status = n; return res; },
      setHeader: (k: string, v: string) => { headers[k] = v; },
      send: (b: string) => { sent = b; },
    } as unknown as Response;
    sendCsv(res, 'time-entries-2026-12-21-2026-12-27.csv', 'body');
    assert.equal(status, 200);
    assert.equal(headers['Content-Type'], 'text/csv; charset=utf-8');
    assert.equal(headers['Content-Disposition'], 'attachment; filename="time-entries-2026-12-21-2026-12-27.csv"');
    assert.equal(sent, 'body');
  });
});
