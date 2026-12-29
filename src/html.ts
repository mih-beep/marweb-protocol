/**
 * A small, forgiving HTML parser: enough to find the text of a page. It runs in
 * linear time, never executes anything and bounds depth and node count.
 */
export interface Element {
  tag: string;
  attrs: Map<string, string>;
  children: Node[];
}

export type Node = Element | string;

const MAX_DEPTH = 200;
const MAX_ELEMENTS = 100_000;

const set = (words: string): ReadonlySet<string> => new Set(words.split(' '));

const VOID = set('area base br col embed hr img input link meta source track wbr param keygen');
/** Their content is text, up to the matching end tag. */
const RAW = set('script style textarea title xmp iframe noembed noframes noscript');
const CLOSES_P = set(
  'address article aside blockquote details div dl fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr main menu nav ol p pre section table ul li dt dd',
);
const HEADINGS = set('h1 h2 h3 h4 h5 h6');

/** An opening tag closes these, unless one of the boundaries comes first. */
const IMPLIED: Record<string, { closes: ReadonlySet<string>; until: ReadonlySet<string> }> = {
  li: { closes: set('li'), until: set('ul ol menu') },
  dt: { closes: set('dt dd'), until: set('dl') },
  dd: { closes: set('dt dd'), until: set('dl') },
  tr: { closes: set('tr'), until: set('table') },
  td: { closes: set('td th'), until: set('tr table') },
  th: { closes: set('td th'), until: set('tr table') },
  tbody: { closes: set('thead tbody tfoot'), until: set('table') },
  tfoot: { closes: set('thead tbody tfoot'), until: set('table') },
  option: { closes: set('option'), until: set('select datalist') },
};

// Latin-1 names, in order from U+00A0.
const LATIN1 =
  'nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml';
const OTHERS =
  'quot:22 amp:26 apos:27 lt:3c gt:3e OElig:152 oelig:153 Scaron:160 scaron:161 Yuml:178 fnof:192 circ:2c6 tilde:2dc ensp:2002 emsp:2003 thinsp:2009 zwnj:200c zwj:200d lrm:200e rlm:200f ndash:2013 mdash:2014 lsquo:2018 rsquo:2019 sbquo:201a ldquo:201c rdquo:201d bdquo:201e dagger:2020 Dagger:2021 bull:2022 hellip:2026 permil:2030 prime:2032 Prime:2033 lsaquo:2039 rsaquo:203a frasl:2044 euro:20ac trade:2122 larr:2190 uarr:2191 rarr:2192 darr:2193 harr:2194 minus:2212 infin:221e asymp:2248 ne:2260 le:2264 ge:2265';
const GREEK =
  'Alpha Beta Gamma Delta Epsilon Zeta Eta Theta Iota Kappa Lambda Mu Nu Xi Omicron Pi Rho - Sigma Tau Upsilon Phi Chi Psi Omega';

const ENTITIES = new Map<string, string>();
LATIN1.split(' ').forEach((name, i) => ENTITIES.set(name, String.fromCodePoint(0xa0 + i)));
for (const pair of OTHERS.split(' ')) {
  const [name, hex] = pair.split(':') as [string, string];
  ENTITIES.set(name, String.fromCodePoint(parseInt(hex, 16)));
}
GREEK.split(' ').forEach((name, i) => {
  if (name === '-') return;
  ENTITIES.set(name, String.fromCodePoint(0x391 + i));
  ENTITIES.set(name.toLowerCase(), String.fromCodePoint(0x3b1 + i));
});
ENTITIES.set('sigmaf', '\u03c2');

const cp1252 = new TextDecoder('windows-1252');

export function decodeEntities(text: string): string {
  if (!text.includes('&')) return text;
  return text.replace(
    /&(?:#[xX]([0-9a-fA-F]+);?|#(\d+);?|([a-zA-Z][a-zA-Z0-9]{1,30});|(amp|lt|gt|quot|nbsp)(?![a-zA-Z0-9=]))/g,
    (whole, hex: string, decimal: string, name: string, legacy: string) => {
      if (name ?? legacy) return ENTITIES.get(name ?? legacy) ?? whole;
      const code = parseInt(hex ?? decimal, hex ? 16 : 10);
      if (code >= 0x80 && code <= 0x9f) return cp1252.decode(Uint8Array.of(code));
      if (code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return '\ufffd';
      return String.fromCodePoint(code);
    },
  );
}

/** Returns a root element with the tag "#root". */
export function parseHtml(html: string): Element {
  const root: Element = { tag: '#root', attrs: new Map(), children: [] };
  const stack: Element[] = [root];
  let elements = 0;

  const addText = (text: string): void => {
    if (text !== '') stack[stack.length - 1]!.children.push(text);
  };
  /** Pops up to the nearest open element of `names`, without crossing a boundary. */
  const closeNearest = (names: ReadonlySet<string>, until: ReadonlySet<string>): void => {
    for (let i = stack.length - 1; i > 0; i--) {
      const { tag } = stack[i]!;
      if (names.has(tag)) {
        stack.length = i;
        return;
      }
      if (until.has(tag)) return;
    }
  };
  const TABLE = set('table td th caption');
  const NONE = set('');
  const P = set('p');

  const tagName = /[a-zA-Z][^\s/>]*/y;
  const attribute = /[\s/]*([^\s/>=][^\s/>=]*)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s>]*))?/y;
  const tagEnd = /[\s/]*>?/y;

  let i = 0;
  while (i < html.length && elements < MAX_ELEMENTS) {
    const lt = html.indexOf('<', i);
    if (lt < 0) {
      addText(decodeEntities(html.slice(i)));
      break;
    }
    if (lt > i) addText(decodeEntities(html.slice(i, lt)));
    const next = html[lt + 1] ?? '';
    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4);
      i = end < 0 ? html.length : end + 3;
    } else if (next === '!' || next === '?') {
      const end = html.indexOf('>', lt + 2);
      i = end < 0 ? html.length : end + 1;
    } else if (next === '/') {
      tagName.lastIndex = lt + 2;
      const name = tagName.exec(html)?.[0].toLowerCase();
      const end = html.indexOf('>', lt + 2);
      i = end < 0 ? html.length : end + 1;
      if (name === 'br') stack[stack.length - 1]!.children.push({ tag: 'br', attrs: new Map(), children: [] });
      else if (name !== undefined) closeNearest(set(name), NONE);
    } else {
      tagName.lastIndex = lt + 1;
      const match = tagName.exec(html);
      if (!match) {
        addText('<');
        i = lt + 1;
        continue;
      }
      const tag = match[0].toLowerCase();
      const attrs = new Map<string, string>();
      i = tagName.lastIndex;
      for (;;) {
        attribute.lastIndex = i;
        const found = attribute.exec(html);
        if (!found) break;
        i = attribute.lastIndex;
        const name = found[1]!.toLowerCase();
        let value = found[2] ?? '';
        if (value.length > 1 && (value[0] === '"' || value[0] === "'") && value.endsWith(value[0])) {
          value = value.slice(1, -1);
        }
        if (!attrs.has(name)) attrs.set(name, decodeEntities(value));
      }
      tagEnd.lastIndex = i;
      tagEnd.exec(html);
      i = tagEnd.lastIndex || i;

      elements++;
      if (CLOSES_P.has(tag)) closeNearest(P, TABLE);
      if (HEADINGS.has(tag) && HEADINGS.has(stack[stack.length - 1]!.tag)) stack.pop();
      const implied = IMPLIED[tag];
      if (implied && Object.hasOwn(IMPLIED, tag)) closeNearest(implied.closes, implied.until);

      const element: Element = { tag, attrs, children: [] };
      stack[stack.length - 1]!.children.push(element);
      if (RAW.has(tag)) {
        const closing = new RegExp(`</${tag}(?=[\\s/>])`, 'gi');
        closing.lastIndex = i;
        const found = closing.exec(html);
        const end = found ? found.index : html.length;
        const text = html.slice(i, end);
        if (text !== '') element.children.push(tag === 'title' || tag === 'textarea' ? decodeEntities(text) : text);
        const gt = found ? html.indexOf('>', end) : -1;
        i = gt < 0 ? html.length : gt + 1;
      } else if (!VOID.has(tag) && stack.length < MAX_DEPTH) {
        stack.push(element);
      }
    }
  }
  return root;
}
