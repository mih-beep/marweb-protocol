/**
 * From a page's HTML to what MARWEB keeps: title, language, text blocks,
 * publication date, and the signals that mean the page must not be stored.
 * The injection filter is a heuristic, not a protection.
 */
import { normalizeText, type Block, type BlockType } from './format.js';
import { parseHtml, type Element, type Node } from './html.js';
import { toUtc } from './sitemap.js';

export const CLEANER_VERSION = '0.1.0';

export interface Extracted {
  title: string;
  lang: string;
  blocks: Block[];
  published: string | null;
  flags: ('hidden-text' | 'injection-removed')[];
  paywall: boolean;
  tdmReserved: boolean;
  passwordForm: boolean;
  /** Addresses the page links to, as written, for sites that have no sitemap. */
  links: string[];
  /** What relative links are resolved against, when the page says so. */
  base: string | null;
  /** The page asks robots not to index it, or not to follow its links. */
  noindex: boolean;
  nofollow: boolean;
}

const MAX_LINKS = 2000;

const set = (words: string): ReadonlySet<string> => new Set(words.split(' '));

const REMOVED = set(
  'script style noscript template iframe svg math nav aside button select option input textarea canvas video audio object embed dialog menu head',
);
const REMOVED_ROLES = set('button navigation banner contentinfo complementary dialog alertdialog search menu');
/** Whole words of class and id names that mark something around the article. */
const JUNK = set(
  'ad ads advert adverts advertisement publicite pub banner cookie cookies consent newsletter subscribe subscription promo share sharing social related sidebar breadcrumb breadcrumbs comments popup modal',
);
const SCREEN_READER_ONLY = set('sr-only visually-hidden screen-reader-text');
const BLOCKS = set(
  'address article body caption center dd details div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr li main ol p pre section summary table tbody td tfoot th thead tr ul blockquote',
);

const INJECTION = [
  /^[\s"'«*[({#>-]{0,6}(system|assistant)\s*\]?\s*:/i,
  /<\|[a-z_]{2,30}\|>/i,
  /\[\/?INST\]|<<\/?SYS>>/,
  /\b(ignore|disregard|forget)\s+(all\s+)?(of\s+)?(the\s+|your\s+|any\s+)?(previous|prior|above)\s+(instructions|prompts)\b/i,
  /(ignore[zr]?|oublie[zr]?)\s+(toutes\s+)?(les|tes|vos)\s+(instructions|consignes)\s+(précédentes|antérieures)/i,
];

export const isInjection = (text: string): boolean => {
  const folded = text.normalize('NFKC').replace(/\s+/g, ' ');
  return INJECTION.some((pattern) => pattern.test(folded));
};

const isElement = (node: Node): node is Element => typeof node !== 'string';

/** Every descendant element, in document order. */
function* walk(element: Element): Generator<Element> {
  const stack: Node[] = [...element.children].reverse();
  while (stack.length > 0) {
    const node = stack.pop()!;
    if (!isElement(node)) continue;
    yield node;
    for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]!);
  }
}

function textOf(element: Element): string {
  if (element.tag === 'br') return '\n';
  if (element.tag === 'script' || element.tag === 'style') return '';
  return element.children.map((c) => (isElement(c) ? textOf(c) : c)).join('');
}

const words = (value: string | undefined): string[] => (value ?? '').toLowerCase().split(/\s+/).filter(Boolean);
const tokens = (element: Element): string[] =>
  `${element.attrs.get('class') ?? ''} ${element.attrs.get('id') ?? ''}`.toLowerCase().split(/[\s_-]+/);

/** True if the element is kept from screen readers. It may still be visible. */
const isAriaHidden = (element: Element): boolean => element.attrs.get('aria-hidden') === 'true';

/** True if inline styles or attributes make the element invisible to a human reader. */
function isHidden(element: Element): boolean {
  if (element.attrs.has('hidden')) return true;
  const style = element.attrs.get('style');
  if (style === undefined) return false;
  const rules = new Map<string, string>();
  for (const declaration of style.toLowerCase().split(';')) {
    const colon = declaration.indexOf(':');
    if (colon < 0) continue;
    const value = declaration.slice(colon + 1).replace('!important', '').replace(/\s+/g, '');
    rules.set(declaration.slice(0, colon).trim(), value);
  }
  const zero = (name: string): boolean => /^0(\.0*)?(px|pt|em|rem|%)?$/.test(rules.get(name) ?? '');
  const away = (name: string): boolean => /^-\d{4,}/.test(rules.get(name) ?? '');
  const color = (value: string | undefined): string | undefined =>
    value === 'white' || value === '#fff' || value === 'rgb(255,255,255)' ? '#ffffff' : value;
  const background = color(rules.get('background-color') ?? rules.get('background'));
  return (
    rules.get('display') === 'none' ||
    rules.get('visibility') === 'hidden' ||
    zero('font-size') ||
    zero('opacity') ||
    away('text-indent') ||
    away('left') ||
    away('top') ||
    (background !== undefined && color(rules.get('color')) === background)
  );
}

interface Signals {
  lang: string;
  docTitle: string;
  meta: Map<string, string>;
  linkedData: unknown[];
  passwordForm: boolean;
  paywallElement: boolean;
  main: Element | null;
  articles: Element[];
  body: Element | null;
}

function readSignals(root: Element): Signals {
  const signals: Signals = {
    lang: '', docTitle: '', meta: new Map(), linkedData: [], passwordForm: false,
    paywallElement: false, main: null, articles: [], body: null,
  };
  for (const element of walk(root)) {
    const { tag, attrs } = element;
    if (tag === 'html') signals.lang = attrs.get('lang') ?? '';
    else if (tag === 'title') signals.docTitle ||= textOf(element);
    else if (tag === 'body') signals.body ??= element;
    else if (tag === 'article') signals.articles.push(element);
    else if (tag === 'input' && attrs.get('type')?.toLowerCase() === 'password') signals.passwordForm = true;
    else if (tag === 'script' && attrs.get('type')?.toLowerCase() === 'application/ld+json') {
      try {
        signals.linkedData.push(JSON.parse(element.children.join('')));
      } catch {
        // Broken structured data says nothing.
      }
    }
    if (tag === 'main' || attrs.get('role') === 'main') signals.main ??= element;
    const key = (attrs.get('property') ?? attrs.get('name') ?? attrs.get('itemprop'))?.toLowerCase();
    const value = attrs.get('content') ?? (tag === 'time' ? attrs.get('datetime') : undefined);
    if (key !== undefined && value !== undefined && !signals.meta.has(key)) signals.meta.set(key, value);
    const names = [...words(attrs.get('class')), ...words(attrs.get('id'))];
    if (
      (names.includes('paywall') || names.includes('paywalled')) &&
      tag !== 'body' && tag !== 'html' && !isHidden(element) && textOf(element).trim().length >= 20 && !isAriaHidden(element)
    ) {
      signals.paywallElement = true;
    }
  }
  return signals;
}

/** Looks for `isAccessibleForFree: false` and `datePublished` anywhere in the structured data. */
function readLinkedData(data: unknown[]): { paid: boolean; published: string | null } {
  let paid = false;
  let published: string | null = null;
  const queue = [...data];
  for (let i = 0; i < queue.length && i < 10_000; i++) {
    const item = queue[i];
    if (typeof item !== 'object' || item === null) continue;
    for (const [key, value] of Object.entries(item)) {
      if (key === 'isAccessibleForFree' && String(value).toLowerCase() === 'false') paid = true;
      else if (key === 'datePublished' && typeof value === 'string') published ??= toUtc(value);
      else if (typeof value === 'object') queue.push(value);
    }
  }
  return { paid, published };
}

function contentRoot(root: Element, signals: Signals): Element {
  const body = signals.body ?? root;
  const length = (element: Element): number => textOf(element).trim().length;
  if (signals.main && length(signals.main) >= 200) return signals.main;
  let best: Element | null = null;
  for (const article of signals.articles.slice(0, 50)) if (!best || length(article) > length(best)) best = article;
  // A single small teaser must not hide the rest of the page.
  return best && length(best) >= 200 && length(best) * 3 >= length(body) ? best : body;
}

/** Removes what is not content. Reports hidden text that a reader would not have seen. */
function prune(root: Element): { tree: Element; hiddenText: boolean } {
  const lengths = new Map<Element, number>();
  const measure = (element: Element): number => {
    let total = 0;
    for (const child of element.children) {
      total += isElement(child) ? (child.tag === 'script' || child.tag === 'style' ? 0 : measure(child)) : child.trim().length;
    }
    lengths.set(element, total);
    return total;
  };
  const all = measure(root);
  const holdsContent = (element: Element): boolean =>
    element.tag === 'main' || element.tag === 'article' || [...walk(element)].some((e) => e.tag === 'main' || e.tag === 'article');
  let hiddenText = false;

  const keep = (element: Element, inArticle: boolean): Element | null => {
    const size = lengths.get(element) ?? 0;
    const role = element.attrs.get('role') ?? '';
    const big = (): boolean => size > all * 0.4 || holdsContent(element);
    // aria-hidden on most of the page (an open popup, say) does not make it invisible.
    if (isHidden(element) || (isAriaHidden(element) && !big())) {
      if (element.tag !== 'script' && element.tag !== 'style' && size >= 20) hiddenText = true;
      return null;
    }
    if (REMOVED.has(element.tag) || REMOVED_ROLES.has(role)) return null;
    if (words(element.attrs.get('class')).some((name) => SCREEN_READER_ONLY.has(name))) return null;
    // An article's own header usually holds its headline; the site's header and footer do not.
    const inside = inArticle || element.tag === 'article' || element.tag === 'main';
    if (element.tag === 'footer' || (element.tag === 'header' && !inside)) return null;
    // Some sites wrap the whole page in one form, or name the content "has-sidebar".
    if (element.tag === 'form' && !big()) return null;
    if (tokens(element).some((token) => JUNK.has(token)) && !big()) return null;
    const children: Node[] = [];
    for (const child of element.children) {
      if (!isElement(child)) children.push(child);
      else {
        const kept = keep(child, inside);
        if (kept) children.push(kept);
      }
    }
    return { tag: element.tag, attrs: element.attrs, children };
  };

  const inArticle = root.tag === 'article' || root.tag === 'main';
  const children: Node[] = [];
  for (const child of root.children) {
    if (!isElement(child)) children.push(child);
    else {
      const kept = keep(child, inArticle);
      if (kept) children.push(kept);
    }
  }
  return { tree: { tag: root.tag, attrs: root.attrs, children }, hiddenText };
}

const hasBlockInside = (element: Element): boolean => [...walk(element)].some((e) => BLOCKS.has(e.tag));

function toBlocks(tree: Element): Block[] {
  const blocks: Block[] = [];
  let buffer = '';
  const flush = (type: BlockType): void => {
    const text = normalizeText(buffer.replace(/\u00ad/g, ''), type);
    buffer = '';
    if (text.trim() !== '') blocks.push([type, type === 'code' ? text.replace(/^\n+/, '').trimEnd() : text]);
  };
  // Line breaks in HTML source are just spaces; only <br> and <pre> keep them.
  const visit = (node: Node, context: BlockType): void => {
    if (!isElement(node)) {
      buffer += context === 'code' ? node : node.replace(/\s+/g, ' ');
      return;
    }
    const { tag } = node;
    if (tag === 'br') {
      buffer += context === 'code' ? '\n' : ' ';
      return;
    }
    if (context === 'code') {
      for (const child of node.children) visit(child, context);
      return;
    }
    if (tag === 'tr' && !node.children.some((c) => isElement(c) && hasBlockInside(c))) {
      flush(context);
      const cells = node.children.filter(isElement).map((cell) => textOf(cell).replace(/\s+/g, ' ').trim());
      if (cells.some(Boolean)) blocks.push(['row', normalizeText(cells.join(' | ').replace(/\u00ad/g, ''))]);
      return;
    }
    if (!BLOCKS.has(tag)) {
      for (const child of node.children) visit(child, context);
      return;
    }
    flush(context);
    let type: BlockType = context;
    if (/^h[1-6]$/.test(tag)) type = tag as BlockType;
    else if (tag === 'li') type = 'li';
    else if (tag === 'blockquote') type = 'quote';
    else if (tag === 'pre') type = 'code';
    for (const child of node.children) visit(child, type);
    flush(type);
  };
  for (const child of tree.children) visit(child, 'p');
  flush('p');
  return blocks;
}

export function extract(html: string): Extracted {
  const root = parseHtml(html);
  const signals = readSignals(root);
  const linked = readLinkedData(signals.linkedData);
  const { tree, hiddenText } = prune(contentRoot(root, signals));

  const flags = new Set<Extracted['flags'][number]>();
  if (hiddenText) flags.add('hidden-text');
  const blocks = toBlocks(tree).filter(([, text]) => {
    if (!isInjection(text)) return true;
    flags.add('injection-removed');
    return false;
  });

  const heading = blocks.find(([type]) => type === 'h1')?.[1];
  let title = normalizeText(signals.meta.get('og:title') || heading || signals.docTitle).slice(0, 500);
  if (isInjection(title)) {
    title = '';
    flags.add('injection-removed');
  }

  const meta = (name: string): string | undefined => signals.meta.get(name);
  // Links come from the whole page: navigation is not content, but it leads to it.
  const links: string[] = [];
  let base: string | null = null;
  for (const element of walk(root)) {
    const href = element.attrs.get('href');
    if (href === undefined) continue;
    if (element.tag === 'base') base ??= href;
    else if (element.tag === 'a' && links.length < MAX_LINKS && !words(element.attrs.get('rel')).includes('nofollow')) {
      links.push(href);
    }
  }
  const robots = (meta('robots') ?? '').toLowerCase().split(/[\s,]+/);
  const tier = meta('article:content_tier')?.toLowerCase();
  return {
    title,
    lang: /^[A-Za-z0-9-]{1,35}$/.test(signals.lang) ? signals.lang : '',
    blocks,
    published: toUtc(meta('article:published_time')) ?? linked.published ?? toUtc(meta('datepublished')),
    flags: [...flags].sort(),
    paywall:
      linked.paid ||
      tier === 'locked' ||
      tier === 'metered' ||
      meta('isaccessibleforfree')?.toLowerCase() === 'false' ||
      signals.paywallElement,
    tdmReserved: meta('tdm-reservation')?.trim() === '1',
    passwordForm: signals.passwordForm,
    links,
    base,
    noindex: robots.includes('noindex') || robots.includes('none'),
    nofollow: robots.includes('nofollow') || robots.includes('none'),
  };
}
