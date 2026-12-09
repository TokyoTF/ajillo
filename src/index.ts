import { DocumentNode, ElementNode, Node } from './dom';
import { NodeType } from './types';
import { parse } from './parser';
import { matches, querySelectorAll } from './selector';
import { serialize } from './serialize';
import { CompactNode, compactFind, compactQuery, serializeCompactChildren } from './compact';

function dedupe<T>(arr: T[]): T[] {
  return Array.from(new Set(arr));
}

export class Selection {
  constructor(private doc: DocumentNode, public nodes: Node[]) {}

  get length(): number {
    return this.nodes.length;
  }

  private get elements(): ElementNode[] {
    return this.nodes.filter((n): n is ElementNode => n.nodeType === NodeType.Element);
  }

  // ----- navegación -----
  find(selector: string): Selection {
    if (this.nodes.length && this.nodes[0] instanceof CompactNode) {
      const compactDoc = (this.nodes[0] as CompactNode).doc;
      const roots = (this.nodes as unknown as CompactNode[]).map((n) => n.nodeId);
      const ids = compactFind(compactDoc, roots, selector);
      return new Selection(this.doc, ids.map((id) => compactDoc.view(id)) as unknown as Node[]);
    }
    const out: ElementNode[] = [];
    for (const n of this.nodes) out.push(...querySelectorAll(n, selector));
    return new Selection(this.doc, dedupe(out));
  }

  children(selector?: string): Selection {
    const out: ElementNode[] = [];
    for (const n of this.nodes) out.push(...n.children);
    let els = dedupe(out);
    if (selector) els = els.filter((e) => matches(e, selector));
    return new Selection(this.doc, els);
  }

  parent(): Selection {
    const out: ElementNode[] = [];
    for (const n of this.nodes) {
      if (n.parentNode && n.parentNode.nodeType === NodeType.Element) {
        out.push(n.parentNode as ElementNode);
      }
    }
    return new Selection(this.doc, dedupe(out));
  }

  parents(selector?: string): Selection {
    const out: ElementNode[] = [];
    for (const n of this.nodes) {
      let p = n.parentNode;
      while (p && p.nodeType === NodeType.Element) {
        out.push(p as ElementNode);
        p = p.parentNode;
      }
    }
    let els = dedupe(out);
    if (selector) els = els.filter((e) => matches(e, selector));
    return new Selection(this.doc, els);
  }

  closest(selector: string): Selection {
    const out: ElementNode[] = [];
    for (const n of this.nodes) {
      let p: Node | null = n;
      while (p && p.nodeType === NodeType.Element) {
        const el = p as ElementNode;
        if (matches(el, selector)) {
          out.push(el);
          break;
        }
        p = p.parentNode;
      }
    }
    return new Selection(this.doc, dedupe(out));
  }

  siblings(selector?: string): Selection {
    const out: ElementNode[] = [];
    for (const n of this.nodes) {
      if (!n.parentNode) continue;
      for (const s of n.parentNode.children) if (s !== n) out.push(s);
    }
    let els = dedupe(out);
    if (selector) els = els.filter((e) => matches(e, selector));
    return new Selection(this.doc, els);
  }

  next(): Selection {
    const out: ElementNode[] = [];
    for (const n of this.nodes) {
      let s = n.nextSibling;
      while (s && s.nodeType !== NodeType.Element) s = s.nextSibling;
      if (s) out.push(s as ElementNode);
    }
    return new Selection(this.doc, dedupe(out));
  }

  prev(): Selection {
    const out: ElementNode[] = [];
    for (const n of this.nodes) {
      let s = n.prevSibling;
      while (s && s.nodeType !== NodeType.Element) s = s.prevSibling;
      if (s) out.push(s as ElementNode);
    }
    return new Selection(this.doc, dedupe(out));
  }

  first(): Selection {
    return this.nodes.length ? new Selection(this.doc, [this.nodes[0]]) : new Selection(this.doc, []);
  }

  last(): Selection {
    return this.nodes.length
      ? new Selection(this.doc, [this.nodes[this.nodes.length - 1]])
      : new Selection(this.doc, []);
  }

  eq(i: number): Selection {
    const idx = i < 0 ? this.nodes.length + i : i;
    const node = this.nodes[idx];
    return new Selection(this.doc, node ? [node] : []);
  }

  // ----- getters -----
  get(i: number): Node | undefined {
    return this.nodes[i];
  }

  toArray(): Node[] {
    return this.nodes.slice();
  }

  text(): string {
    return this.nodes.map((n) => n.textContent).join('');
  }

  html(): string {
    const first = this.nodes[0];
    if (!first) return '';
    if (first instanceof CompactNode) return serializeCompactChildren(first);
    return first.rawChildNodes.map(serialize).join('');
  }

  attr(name: string): string | undefined {
    const el = this.elements[0];
    return el ? el.getAttribute(name) : undefined;
  }

  is(selector: string): boolean {
    return this.elements.some((e) => matches(e, selector));
  }

  // ----- helpers de lógica (sobre el texto de la selección) -----
  private firstText(): string {
    const first = this.nodes[0];
    return first ? first.textContent : '';
  }

  number(): number {
    return parseFloat(this.firstText());
  }

  float(): number {
    return parseFloat(this.firstText());
  }

  int(radix = 10): number {
    return parseInt(this.firstText(), radix);
  }

  bool(): boolean {
    const t = this.firstText().trim().toLowerCase();
    return t === 'true' || t === '1' || t === 'yes' || t === 'on' || t === 'si';
  }

  date(): Date {
    return new Date(this.firstText());
  }

  trim(): string {
    return this.firstText().trim();
  }

  split(sep: string | RegExp): string[] {
    return this.firstText().split(sep);
  }

  replace(search: string | RegExp, repl: string | ((sub: string, ...args: string[]) => string)): string {
    return this.firstText().replace(search as string | RegExp, repl as any);
  }

  match(re: RegExp): RegExpMatchArray | null {
    return this.firstText().match(re);
  }

  extract(re: RegExp, group = 0): string | null {
    const m = this.firstText().match(re);
    if (!m) return null;
    const v = m[group];
    return v === undefined ? null : v;
  }

  toNumbers(): number[] {
    return this.elements.map((e) => parseFloat(e.textContent));
  }

  toInts(radix = 10): number[] {
    return this.elements.map((e) => parseInt(e.textContent, radix));
  }

  transform<T>(fn: (text: string, i: number, el: ElementNode) => T): T[] {
    return this.elements.map((el, i) => fn(el.textContent, i, el));
  }

  map<T>(fn: (el: ElementNode, i: number) => T): T[] {
    return this.elements.map((el, i) => fn(el, i));
  }

  each(fn: (el: ElementNode, i: number) => void): this {
    this.elements.forEach((el, i) => fn(el, i));
    return this;
  }

  filter(selectorOrFn: string | ((el: ElementNode, i: number) => boolean)): Selection {
    const els = this.elements;
    const filtered =
      typeof selectorOrFn === 'string'
        ? els.filter((e) => matches(e, selectorOrFn))
        : els.filter(selectorOrFn);
    return new Selection(this.doc, filtered);
  }
}

export type Ajillo = ((arg: string | Node | Node[] | Selection) => Selection) & {
  root: () => Selection;
  document: DocumentNode;
};

export function load(html: string): Ajillo {
  const doc = parse(html);
  const rootSel = new Selection(doc, [doc]);
  const compactDoc = doc instanceof CompactNode ? doc.doc : null;

  function $(arg: string | Node | Node[] | Selection): Selection {
    if (typeof arg === 'string') {
      if (compactDoc) {
        return new Selection(doc, compactQuery(compactDoc, arg) as unknown as Node[]);
      }
      return new Selection(doc, querySelectorAll(doc, arg));
    }
    if (arg instanceof Selection) return arg;
    const nodes = Array.isArray(arg) ? arg : [arg];
    return new Selection(doc, nodes);
  }

  $.root = () => rootSel;
  $.document = doc;
  return $ as Ajillo;
}

export default load;

export { parse } from './parser';
export { loadCompact, parseCompact, CompactDocument, CompactNode, serializeCompact, serializeCompactChildren } from './compact';
export { tokenize, VOID_ELEMENTS } from './tokenizer';
export { querySelector, querySelectorAll, matches, parseSelectorList } from './selector';
export { serialize } from './serialize';
export * from './dom';
export * from './types';
