import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { cleanBasicHtml, cleanHtml, excerpt, htmlToText, isBlankHtml, textToHtml } from '../richText';

describe('cleanBasicHtml', () => {
  it('keeps the allowed tags', () => {
    assert.equal(cleanBasicHtml('<p>a <b>b</b> <i>c</i><br>d</p><ul><li>x</li></ul>'), '<p>a <b>b</b> <i>c</i><br />d</p><ul><li>x</li></ul>');
  });

  it('removes scripts, with their content', () => {
    const out = cleanBasicHtml('hi<script>alert(1)</script>there');
    assert.ok(!out.includes('script') && !out.includes('alert'));
    assert.ok(out.includes('hi') && out.includes('there'));
  });

  it('removes on* and style attributes', () => {
    const out = cleanBasicHtml('<p onclick="x()" style="color:red" class="c">t</p>');
    assert.equal(out, '<p>t</p>');
  });

  it('drops javascript: links but keeps the text', () => {
    const out = cleanBasicHtml('<a href="javascript:alert(1)">go</a>');
    assert.ok(!out.includes('javascript'));
    assert.ok(out.includes('go'));
  });

  it('opens allowed links in a new tab with no opener, and only keeps href', () => {
    const out = cleanBasicHtml('<a href="https://example.com/x" onclick="y()" target="_self" rel="x">a</a>');
    assert.ok(out.includes('href="https://example.com/x"'));
    assert.ok(out.includes('target="_blank"'));
    assert.ok(out.includes('rel="noopener noreferrer"'));
    assert.ok(!out.includes('onclick'));
    assert.ok(!out.includes('_self'));
  });

  it('allows mailto and tel', () => {
    assert.ok(cleanBasicHtml('<a href="mailto:a@b.c">m</a>').includes('mailto:a@b.c'));
    assert.ok(cleanBasicHtml('<a href="tel:+123">t</a>').includes('tel:+123'));
  });

  it('turns div into p and unwraps other tags, keeping their text', () => {
    assert.equal(cleanBasicHtml('<div>a</div><span>b</span><h1>c</h1>'), '<p>a</p>bc');
  });

  it('removes images and iframes', () => {
    const out = cleanBasicHtml('<img src="x" onerror="y()"><iframe src="z"></iframe>t');
    assert.equal(out, 't');
  });
});

describe('cleanHtml', () => {
  it('keeps the allowed tags and attributes', () => {
    const html = '<h2 style="text-align:center">T</h2><p>a <strong>b</strong> <sub>1</sub><sup>2</sup></p><blockquote>q</blockquote><pre><code>c</code></pre>'
      + '<ol start="3"><li>x</li></ol><ul data-type="taskList"><li data-type="taskItem" data-checked="true">t</li></ul>'
      + '<table><thead><tr><th colspan="2" style="text-align:right">h</th></tr></thead><tbody><tr><td rowspan="2">c</td></tr></tbody></table>'
      + '<img src="https://x.test/a.png" alt="a" width="10" height="20">';
    const out = cleanHtml(html);
    for (const part of ['<h2 style="text-align:center">', '<sub>', '<sup>', '<blockquote>', '<pre><code>', '<ol start="3">', 'data-type="taskList"', 'data-type="taskItem"', 'data-checked="true"', 'colspan="2"', 'rowspan="2"', 'text-align:right', 'src="https://x.test/a.png"', 'alt="a"', 'width="10"']) {
      assert.ok(out.includes(part), `missing ${part} in ${out}`);
    }
  });

  it('maps h1 to h2 and h6 to h5', () => {
    assert.equal(cleanHtml('<h1>a</h1><h6>b</h6>'), '<h2>a</h2><h5>b</h5>');
  });

  it('removes scripts, event handlers, x-*, hx-*, id, class and other data-*', () => {
    const out = cleanHtml('<p id="i" class="c" x-data="1" @click="a()" hx-get="/x" data-foo="1" onclick="y()">t</p><script>alert(1)</script><iframe src="x"></iframe>');
    assert.equal(out, '<p>t</p>');
  });

  it('removes javascript: links in any case and encoding, and protocol-relative ones', () => {
    for (const href of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', '&#106;avascript:alert(1)', ' java\tscript:alert(1)', '//evil.test/x']) {
      assert.ok(!/href=/.test(cleanHtml(`<a href="${href}">x</a>`)), href);
    }
    assert.ok(cleanHtml('<a href="mailto:a@b.test">x</a>').includes('href="mailto:a@b.test"'));
  });

  it('opens links in a new tab', () => {
    assert.ok(cleanHtml('<a href="https://a.test">x</a>').includes('target="_blank" rel="noopener noreferrer"'));
  });

  it('refuses data: sources that are not images, and javascript: image sources', () => {
    assert.equal(cleanHtml('<img src="data:text/html;base64,AAAA">'), '');
    assert.equal(cleanHtml('<img src="javascript:alert(1)">'), '');
    assert.ok(cleanHtml('<img src="data:image/png;base64,AAAA">').includes('src="data:image/png;base64,AAAA"'));
  });

  it('drops colours, fonts and strike-through but keeps every word', () => {
    const out = cleanHtml('<p style="color:red;font-family:x"><font color="red">a</font> <span style="color:blue">b</span> <s>c</s> <del>d</del></p><hr><table><colgroup><col></colgroup><caption>e</caption><tr><td>f</td></tr></table>');
    for (const w of ['a', 'b', 'c', 'd', 'e', 'f']) assert.ok(out.includes(w), w);
    assert.ok(!/style|color|font|<s>|<del>|<hr|colgroup|caption/.test(out), out);
  });

  it('drops colspan that is not a whole number', () => {
    assert.ok(!cleanHtml('<table><tr><td colspan="2x">a</td></tr></table>').includes('colspan'));
  });
});

describe('htmlToText and excerpt', () => {
  it('turns block ends into spaces and collapses whitespace', () => {
    assert.equal(htmlToText('<p>a</p><p>b<br>c</p><ul><li>d</li><li>e</li></ul>'), 'a b c d e');
    assert.equal(htmlToText('<table><tr><td>x</td><td>y</td></tr></table>'), 'x y');
  });

  it('decodes entities', () => {
    assert.equal(htmlToText('<p>a &amp; b &lt;i&gt; &#39;q&#39;</p>'), "a & b <i> 'q'");
  });

  it('cuts by code points and adds an ellipsis only when cut', () => {
    assert.equal(excerpt('<p>abc</p>', 3), 'abc');
    assert.equal(excerpt('<p>abcd</p>', 3), 'abc…');
    assert.equal(excerpt('<p>😀😀😀😀</p>', 3), '😀😀😀…');
    assert.equal(excerpt('<table><tr><td>ab</td><td>cd</td></tr></table>', 10), 'ab cd');
  });
});

describe('textToHtml', () => {
  it('turns line breaks into <br /> inside one paragraph, whatever their form', () => {
    assert.equal(textToHtml('a\r\nb\rc\nd'), '<p>a<br />b<br />c<br />d</p>');
  });

  it('escapes & < >', () => {
    assert.equal(textToHtml('a & <b> c'), '<p>a &amp; &lt;b&gt; c</p>');
  });

  it('gives an empty string for blank text', () => {
    assert.equal(textToHtml(''), '');
    assert.equal(textToHtml(' \r\n \n'), '');
  });

  it('keeps blank lines and emoji', () => {
    assert.equal(textToHtml('a\n\nb 😀'), '<p>a<br /><br />b 😀</p>');
  });

  it('is left alone by both cleaners', () => {
    for (const t of ['plain', 'a\r\nb', 'x & <script>alert(1)</script> y', 'e 😀\n\n\nz', '1 < 2 > 0']) {
      const html = textToHtml(t);
      assert.equal(cleanBasicHtml(html), html, t);
      assert.equal(cleanHtml(html), html, t);
    }
  });
});

describe('isBlankHtml', () => {
  it('is true for empty markup and false for text', () => {
    assert.equal(isBlankHtml(''), true);
    assert.equal(isBlankHtml('<p></p><p><br /></p>'), true);
    assert.equal(isBlankHtml('<p>a</p>'), false);
  });

  it('is false for an image alone', () => {
    assert.equal(isBlankHtml('<p><img src="https://a.test/x.png" /></p>'), false);
  });
});

describe('cleaning twice', () => {
  it('changes nothing the second time, so saving an unchanged form is safe', () => {
    for (const html of ['a & b', '<h1>T</h1><p>x &lt;b&gt;</p>', '<img src="https://a.test/x.png?a=1&b=2">', '<a href="https://a.test/?a=1&b=2">l</a>', '<p>unclosed <b>bold']) {
      const once = cleanHtml(html);
      assert.equal(cleanHtml(once), once, html);
    }
  });
});
