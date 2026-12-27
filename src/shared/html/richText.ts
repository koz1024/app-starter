import sanitizeHtml from 'sanitize-html';

const BASIC_OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: ['p', 'br', 'b', 'strong', 'i', 'em', 'u', 'ul', 'ol', 'li', 'a'],
  // `transformTags` runs before the attribute filter, so `target` and `rel` must be allowed too.
  allowedAttributes: { a: ['href', 'target', 'rel'] },
  allowedSchemes: ['http', 'https', 'mailto', 'tel'],
  allowProtocolRelative: false,
  disallowedTagsMode: 'discard',
  transformTags: {
    div: 'p',
    a: (tagName, attribs) => ({
      tagName,
      attribs: { ...attribs, target: '_blank', rel: 'noopener noreferrer' },
    }),
  },
};

/**
 * Safe basic formatting for HTML that comes from outside: `p br b strong i em u ul ol li a`,
 * links only to http, https, mailto and tel (opened in a new tab). `div` becomes `p`; every other
 * tag is removed and its text kept; no other attribute survives.
 */
export function cleanBasicHtml(html: string): string {
  return sanitizeHtml(html, BASIC_OPTIONS);
}

const BLOCK_TAGS = ['p', 'div', 'h2', 'h3', 'h4', 'h5', 'ul', 'ol', 'li', 'blockquote', 'pre', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td'];

const WHOLE_NUMBER = /^\d{1,4}$/;
const TEXT_ALIGN = /^(left|center|right|justify)$/i;

function onlyWholeNumbers(attribs: Record<string, string>, names: string[]): Record<string, string> {
  const out = { ...attribs };
  for (const name of names) {
    if (name in out && !WHOLE_NUMBER.test(out[name].trim())) delete out[name];
  }
  return out;
}

const RICH_OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: ['p', 'br', 'h2', 'h3', 'h4', 'h5', 'strong', 'b', 'em', 'i', 'u', 'sub', 'sup', 'a', 'ul', 'ol', 'li', 'blockquote', 'pre', 'code', 'div', 'img', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td'],
  // `transformTags` runs before the attribute filter, so `target` and `rel` must be allowed too.
  allowedAttributes: {
    a: ['href', 'target', 'rel'],
    img: ['src', 'alt', 'width', 'height'],
    ol: ['start'],
    ul: [{ name: 'data-type', values: ['taskList'] }],
    li: [{ name: 'data-type', values: ['taskItem'] }, { name: 'data-checked', values: ['true', 'false'] }],
    th: ['colspan', 'rowspan', 'style'],
    td: ['colspan', 'rowspan', 'style'],
    p: ['style'],
    h2: ['style'],
    h3: ['style'],
    h4: ['style'],
    h5: ['style'],
  },
  allowedStyles: { '*': { 'text-align': [TEXT_ALIGN] } },
  allowedSchemes: ['http', 'https', 'mailto', 'tel'],
  allowedSchemesByTag: { img: ['http', 'https', 'data'] },
  allowProtocolRelative: false,
  disallowedTagsMode: 'discard',
  transformTags: {
    h1: 'h2',
    h6: 'h5',
    a: (tagName, attribs) => ({
      tagName,
      attribs: { ...attribs, target: '_blank', rel: 'noopener noreferrer' },
    }),
    img: (tagName, attribs) => {
      const out = { ...attribs };
      // Only images may use the data: scheme, and only as `data:image/…`.
      if (typeof out.src === 'string' && /^\s*data:/i.test(out.src) && !/^\s*data:image\//i.test(out.src)) delete out.src;
      return { tagName, attribs: onlyWholeNumbers(out, ['width', 'height']) };
    },
    th: (tagName, attribs) => ({ tagName, attribs: onlyWholeNumbers(attribs, ['colspan', 'rowspan']) }),
    td: (tagName, attribs) => ({ tagName, attribs: onlyWholeNumbers(attribs, ['colspan', 'rowspan']) }),
  },
  // An image without a source is nothing.
  exclusiveFilter: (frame) => frame.tag === 'img' && !frame.attribs.src,
};

/**
 * Safe rich text (the editor's output) for HTML that comes from outside, an allow-list:
 * `p br h2-h5 strong b em i u sub sup a ul ol li blockquote pre code div img table thead tbody tfoot tr th td`.
 * `h1` becomes `h2`, `h6` becomes `h5`; every other tag is removed and its text kept. Only
 * `href`, `src alt width height`, `start`, `data-type`/`data-checked` (task lists), `colspan rowspan`
 * and `text-align` styles survive: never `id`, `class`, `x-*`, `hx-*` or other `data-*`.
 * Links go to http, https, mailto and tel (new tab); images to http, https and `data:image/…`.
 */
export function cleanHtml(html: string): string {
  return sanitizeHtml(html, RICH_OPTIONS);
}

/** Plain text as HTML: line endings unified, `& < >` escaped, LF as `<br />`, all in one `<p>`; blank gives ''. */
export function textToHtml(text: string): string {
  const unified = text.replace(/\r\n?/g, '\n');
  if (unified.trim() === '') return '';
  const escaped = unified.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<p>${escaped.replace(/\n/g, '<br />')}</p>`;
}

function decodeEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => safeCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => safeCodePoint(parseInt(d, 10)))
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function safeCodePoint(n: number): string {
  return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
}

/** Plain text of cleaned HTML: block ends become spaces, whitespace is collapsed. */
export function htmlToText(html: string): string {
  const blocks = new RegExp(`</?(?:${BLOCK_TAGS.join('|')}|br)\\b[^>]*>`, 'gi');
  const text = html.replace(blocks, ' ').replace(/<[^>]*>/g, '');
  return decodeEntities(text).replace(/\s+/g, ' ').trim();
}

/** The first `max` code points of the text of `html`, with `…` when it was cut. */
export function excerpt(html: string, max: number): string {
  const chars = Array.from(htmlToText(html));
  if (chars.length <= max) return chars.join('');
  return chars.slice(0, max).join('').trimEnd() + '…';
}

/** True when cleaned `html` shows nothing: no text and no image. */
export function isBlankHtml(html: string): boolean {
  return htmlToText(html) === '' && !/<img\b/i.test(html);
}
