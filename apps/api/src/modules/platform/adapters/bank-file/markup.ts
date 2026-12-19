/** A tiny linear scanner for the XML inside .xlsx files and for HTML tables. No DTDs, no entities beyond the basic ones. */
export type MarkupToken = { type: 'open'; name: string; attrs: string; selfClosing: boolean } | { type: 'close'; name: string } | { type: 'text'; text: string };

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', zwnj: '\u200c' };

export function decodeEntities(text: string): string {
  if (!text.includes('&')) return text;
  return text.replace(/&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|[a-zA-Z]{2,8});/g, (whole, body: string) => {
    if (body.startsWith('#')) {
      const code = body[1] === 'x' ? Number.parseInt(body.slice(2), 16) : Number.parseInt(body.slice(1), 10);
      return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : '';
    }
    return NAMED[body.toLowerCase()] ?? whole;
  });
}

/** Element names are lower-cased and lose their namespace prefix (`x:row` → `row`). */
export function* scanMarkup(source: string): Generator<MarkupToken> {
  let at = 0;
  while (at < source.length) {
    const lt = source.indexOf('<', at);
    if (lt < 0) {
      yield { type: 'text', text: decodeEntities(source.slice(at)) };
      return;
    }
    if (lt > at) yield { type: 'text', text: decodeEntities(source.slice(at, lt)) };
    if (source.startsWith('<!--', lt)) {
      const end = source.indexOf('-->', lt + 4);
      at = end < 0 ? source.length : end + 3;
      continue;
    }
    if (source.startsWith('<![CDATA[', lt)) {
      const end = source.indexOf(']]>', lt + 9);
      yield { type: 'text', text: source.slice(lt + 9, end < 0 ? undefined : end) };
      at = end < 0 ? source.length : end + 3;
      continue;
    }
    const gt = source.indexOf('>', lt + 1);
    if (gt < 0) return;
    const body = source.slice(lt + 1, gt);
    at = gt + 1;
    if (body[0] === '!' || body[0] === '?') continue;
    const closing = body[0] === '/';
    const name = /^[^\s/>]+/.exec(closing ? body.slice(1) : body)?.[0].toLowerCase().replace(/^.*:/, '');
    if (!name) continue;
    if (closing) yield { type: 'close', name };
    else yield { type: 'open', name, attrs: body, selfClosing: body.endsWith('/') };
  }
}

export function attribute(attrs: string, name: string): string | null {
  const m = new RegExp(`(?:^|\\s)(?:\\w+:)?${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i').exec(attrs);
  return m ? decodeEntities(m[1] ?? m[2] ?? m[3] ?? '') : null;
}
