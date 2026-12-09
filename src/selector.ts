import { ElementNode, Node } from './dom';
import { NodeType } from './types';
import { currentVersion } from './version';

export type Combinator = ' ' | '>' | '+' | '~';

export type SimpleSelector =
  | { kind: 'universal' }
  | { kind: 'tag'; name: string }
  | { kind: 'id'; name: string }
  | { kind: 'class'; name: string }
  | { kind: 'attr'; name: string; op?: string; value?: string; insensitive?: boolean }
  | { kind: 'pseudo'; name: string; arg?: string };

export interface Segment {
  combinator: Combinator | null;
  compound: SimpleSelector[];
}

export type ComplexSelector = Segment[];

const ELEMENT = NodeType.Element;
const DOCUMENT = NodeType.Document;

function splitTopLevel(input: string, sep: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote = '';
  let cur = '';
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (quote) {
      cur += c;
      if (c === quote) quote = '';
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      cur += c;
      continue;
    }
    if (c === '(' || c === '[') {
      depth++;
      cur += c;
      continue;
    }
    if (c === ')' || c === ']') {
      depth--;
      cur += c;
      continue;
    }
    if (c === sep && depth === 0) {
      out.push(cur);
      cur = '';
      continue;
    }
    cur += c;
  }
  if (cur.trim() !== '') out.push(cur);
  return out;
}

export function parseSelectorList(input: string): ComplexSelector[] {
  return splitTopLevel(input, ',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map(parseComplex);
}

function parseComplex(input: string): ComplexSelector {
  const segments: Segment[] = [];
  let i = 0;
  const len = input.length;

  const skipWs = () => {
    while (i < len && /\s/.test(input[i])) i++;
  };

  const parseCompound = (): SimpleSelector[] => {
    const simple: SimpleSelector[] = [];
    while (i < len) {
      const c = input[i];
      if (c === '>' || c === '+' || c === '~' || /\s/.test(c)) break;
      if (c === '*') {
        simple.push({ kind: 'universal' });
        i++;
      } else if (c === '#') {
        i++;
        const r = readIdent();
        simple.push({ kind: 'id', name: r.value });
        i = r.next;
      } else if (c === '.') {
        i++;
        const r = readIdent();
        simple.push({ kind: 'class', name: r.value });
        i = r.next;
      } else if (c === '[') {
        const r = readAttr();
        simple.push(r.value);
        i = r.next;
      } else if (c === ':') {
        const r = readPseudo();
        simple.push(r.value);
        i = r.next;
      } else if (/[a-zA-Z]/.test(c)) {
        const r = readIdent();
        simple.push({ kind: 'tag', name: r.value.toLowerCase() });
        i = r.next;
      } else {
        break;
      }
    }
    return simple;
  };

  const readIdent = () => {
    let j = i;
    let value = '';
    while (j < len && /[a-zA-Z0-9_-]/.test(input[j])) {
      value += input[j];
      j++;
    }
    return { value, next: j };
  };

  const readAttr = (): { value: SimpleSelector; next: number } => {
    let j = i + 1;
    while (j < len && input[j] !== ']') j++;
    const inner = input.slice(i + 1, j).trim();
    if (input[j] === ']') j++;
    let k = 0;
    let name = '';
    while (k < inner.length && /[\w-]/.test(inner[k])) {
      name += inner[k];
      k++;
    }
    while (k < inner.length && /\s/.test(inner[k])) k++;
    let op = '';
    const two = inner.slice(k, k + 2);
    if (two === '~=' || two === '|=' || two === '^=' || two === '$=' || two === '*=' || two === '!=') {
      op = two;
      k += 2;
    } else if (inner[k] === '=') {
      op = '=';
      k += 1;
    }
    while (k < inner.length && /\s/.test(inner[k])) k++;
    let value = '';
    if (inner[k] === '"' || inner[k] === "'") {
      const q = inner[k];
      k++;
      while (k < inner.length && inner[k] !== q) {
        value += inner[k];
        k++;
      }
      if (inner[k] === q) k++;
    } else {
      while (k < inner.length && !/\s/.test(inner[k])) {
        value += inner[k];
        k++;
      }
    }
    const rest = inner.slice(k).trim();
    const insensitive = /^i$/i.test(rest);
    return { value: { kind: 'attr', name, op: op || undefined, value, insensitive }, next: j };
  };

  const readPseudo = (): { value: SimpleSelector; next: number } => {
    let j = i + 1;
    if (input[j] === ':') j++;
    let name = '';
    while (j < len && /[a-zA-Z-]/.test(input[j])) {
      name += input[j];
      j++;
    }
    let arg: string | undefined;
    if (input[j] === '(') {
      let depth = 1;
      j++;
      let buf = '';
      while (j < len && depth > 0) {
        if (input[j] === '(') depth++;
        else if (input[j] === ')') {
          depth--;
          if (depth === 0) {
            j++;
            break;
          }
        }
        buf += input[j];
        j++;
      }
      arg = buf.trim();
    }
    return { value: { kind: 'pseudo', name: name.toLowerCase(), arg }, next: j };
  };

  while (i < len) {
    skipWs();
    if (i >= len) break;
    let combinator: Combinator | null = null;
    if (segments.length > 0) {
      if (input[i] === '>' || input[i] === '+' || input[i] === '~') {
        combinator = input[i] as Combinator;
        i++;
        skipWs();
      } else {
        combinator = ' ';
      }
    }
    const compound = parseCompound();
    if (compound.length === 0) break;
    segments.push({ combinator, compound });
  }

  return segments;
}

const nthCache = new Map<string, (i: number) => boolean>();
const notCache = new Map<string, ComplexSelector>();

function getNot(arg: string): ComplexSelector {
  let inner = notCache.get(arg);
  if (!inner) {
    inner = parseComplex(arg);
    if (notCache.size > 128) notCache.clear();
    notCache.set(arg, inner);
  }
  return inner;
}

export function getNth(arg: string): (i: number) => boolean {
  let fn = nthCache.get(arg);
  if (!fn) {
    fn = compileNth(arg);
    if (nthCache.size > 128) nthCache.clear();
    nthCache.set(arg, fn);
  }
  return fn;
}

function compileNth(arg: string): (index: number) => boolean {
  const a = arg.trim().toLowerCase().replace(/\s+/g, '');
  if (a === 'odd') return (i) => i % 2 === 1;
  if (a === 'even') return (i) => i % 2 === 0;
  let m = /^([+-]?\d*)n([+-]\d+)?$/.exec(a);
  if (m) {
    const an = m[1] === '' || m[1] === '+' ? 1 : m[1] === '-' ? -1 : parseInt(m[1], 10);
    const bn = m[2] ? parseInt(m[2], 10) : 0;
    return (i) => {
      if (an === 0) return i === bn;
      const d = i - bn;
      return d % an === 0 && d / an >= 0;
    };
  }
  m = /^([+-]?\d+)$/.exec(a);
  if (m) {
    const bn = parseInt(m[1], 10);
    return (i) => i === bn;
  }
  return () => false;
}

// Positional pseudo-classes consult the parent's cached element index instead
// of rebuilding the filtered `children` array for every candidate element.
function elementIndex(el: ElementNode): number {
  const parent = el.parentNode;
  if (!parent) return 1;
  const idx = parent.childIndex.get(el);
  return idx === undefined ? 1 : idx + 1;
}

function isFirstChild(el: ElementNode): boolean {
  const parent = el.parentNode;
  if (!parent) return true;
  return parent.childIndex.get(el) === 0;
}

function isLastChild(el: ElementNode): boolean {
  const parent = el.parentNode;
  if (!parent) return true;
  const kids = parent.children;
  return parent.childIndex.get(el) === kids.length - 1;
}

function isWs(c: number): boolean {
  return c === 32 || c === 9 || c === 10 || c === 11 || c === 12 || c === 13;
}

function strEq(a: string, b: string, insensitive: boolean): boolean {
  return insensitive ? a.toLowerCase() === b.toLowerCase() : a === b;
}

/** Matches whitespace-separated attribute tokens without allocating an array. */
function matchTokenList(value: string, target: string, insensitive: boolean): boolean {
  const len = value.length;
  let i = 0;
  while (i < len) {
    while (i < len && isWs(value.charCodeAt(i))) i++;
    const start = i;
    while (i < len && !isWs(value.charCodeAt(i))) i++;
    if (i > start && strEq(value.slice(start, i), target, insensitive)) return true;
  }
  return false;
}

function matchSimple(el: ElementNode, s: SimpleSelector): boolean {
  switch (s.kind) {
    case 'universal':
      return true;
    case 'tag':
      return el.tagName === s.name;
    case 'id':
      return el.id === s.name;
    case 'class':
      return el.classList.has(s.name);
    case 'attr': {
      const val = el.getAttribute(s.name);
      if (!s.op) return val !== undefined;
      if (val === undefined) return s.op === '!=';
      const target = s.value ?? '';
      const ci = !!s.insensitive;
      switch (s.op) {
        case '=':
          return strEq(val, target, ci);
        case '!=':
          return !strEq(val, target, ci);
        case '~=':
          return matchTokenList(val, target, ci);
        case '|=':
          return strEq(val, target, ci) || val.startsWith(target + '-');
        case '^=':
          return ci ? val.toLowerCase().startsWith(target.toLowerCase()) : val.startsWith(target);
        case '$=':
          return ci ? val.toLowerCase().endsWith(target.toLowerCase()) : val.endsWith(target);
        case '*=':
          return ci ? val.toLowerCase().includes(target.toLowerCase()) : val.includes(target);
        default:
          return false;
      }
    }
    case 'pseudo': {
      const arg = s.arg ?? '';
      switch (s.name) {
        case 'first-child':
          return isFirstChild(el);
        case 'last-child':
          return isLastChild(el);
        case 'only-child':
          return isFirstChild(el) && isLastChild(el);
        case 'root':
          return el.parentNode?.nodeType === DOCUMENT;
        case 'empty':
          return el.childNodes.length === 0;
        case 'nth-child':
          return getNth(arg)(elementIndex(el));
        case 'not':
          return !matchComplex(el, getNot(arg));
        default:
          return false;
      }
    }
  }
}

function matchCompound(el: ElementNode, compound: SimpleSelector[]): boolean {
  for (let i = 0; i < compound.length; i++) {
    if (!matchSimple(el, compound[i])) return false;
  }
  return true;
}

export function matchComplex(el: ElementNode, segs: ComplexSelector): boolean {
  if (segs.length === 0) return false;
  const last = segs[segs.length - 1];
  if (!matchCompound(el, last.compound)) return false;
  let current: Node = el;
  for (let k = segs.length - 2; k >= 0; k--) {
    const seg = segs[k];
    const comb = segs[k + 1].combinator;
    let found = false;
    if (comb === ' ') {
      let anc: Node | null = current.parentNode;
      while (anc && anc.nodeType === ELEMENT) {
        if (matchCompound(anc as ElementNode, seg.compound)) {
          found = true;
          current = anc;
          break;
        }
        anc = anc.parentNode;
      }
    } else if (comb === '>') {
      const p = current.parentNode;
      if (p && p.nodeType === ELEMENT && matchCompound(p as ElementNode, seg.compound)) {
        found = true;
        current = p;
      }
    } else if (comb === '+') {
      let prev = current.prevSibling;
      while (prev && prev.nodeType !== ELEMENT) prev = prev.prevSibling;
      if (prev && matchCompound(prev as ElementNode, seg.compound)) {
        found = true;
        current = prev;
      }
    } else if (comb === '~') {
      let sib = current.prevSibling;
      while (sib) {
        if (sib.nodeType === ELEMENT && matchCompound(sib as ElementNode, seg.compound)) {
          found = true;
          current = sib;
          break;
        }
        sib = sib.prevSibling;
      }
    }
    if (!found) return false;
  }
  return true;
}

const selectorCache = new Map<string, ComplexSelector[]>();

function getComplexes(selector: string): ComplexSelector[] {
  let cached = selectorCache.get(selector);
  if (!cached) {
    cached = parseSelectorList(selector);
    if (selectorCache.size > 256) selectorCache.clear();
    selectorCache.set(selector, cached);
  }
  return cached;
}

export function matches(el: ElementNode, selector: string): boolean {
  return getComplexes(selector).some((c) => matchComplex(el, c));
}

// ---- document-wide indexes -------------------------------------------------
// One index per document root, rebuilt only when the global mutation counter
// changes. Queries use it as a candidate seed instead of walking every node.
interface DocIndex {
  version: number;
  elements: ElementNode[];
  // Posting lists are element indices (4 B) instead of object references (8 B).
  byTag: Map<string, Int32Array>;
  byClass: Map<string, Int32Array>;
  byId: Map<string, Int32Array>;
  byAttr: Map<string, AttrIndex>;
  results: Map<string, ElementNode[]>;
}

type AttrIndex = Map<string, number | Int32Array>;
const EMPTY_INDEX = new Int32Array(0);

const indexCache = new WeakMap<Node, DocIndex>();

function rootOf(node: Node): Node {
  let root = node;
  while (root.parentNode) root = root.parentNode;
  return root;
}

function pushIndex(map: Map<string, number[]>, key: string, idx: number): void {
  let list = map.get(key);
  if (!list) map.set(key, list = []);
  list.push(idx);
}

function freezeIndexes(lists: Map<string, number[]>): Map<string, Int32Array> {
  const out = new Map<string, Int32Array>();
  for (const [key, list] of lists) out.set(key, Int32Array.from(list));
  return out;
}

function getIndex(root: Node): DocIndex {
  const key = rootOf(root);
  const version = currentVersion();
  const cached = indexCache.get(key);
  if (cached && cached.version === version) return cached;

  const ix: DocIndex = {
    version,
    elements: [],
    byTag: new Map(),
    byClass: new Map(),
    byId: new Map(),
    byAttr: new Map(),
    results: new Map(),
  };
  const tags = new Map<string, number[]>();
  const classes = new Map<string, number[]>();
  const ids = new Map<string, number[]>();
  let order = 0;
  const walk = (node: Node): void => {
    const kids = node.rawChildNodes;
    for (let i = 0; i < kids.length; i++) {
      const child = kids[i];
      if (child.nodeType !== ELEMENT) continue;
      const el = child as ElementNode;
      const idx = order++;
      el.docIndex = idx;
      ix.elements.push(el);
      pushIndex(tags, el.tagName, idx);
      if (el.id) pushIndex(ids, el.id, idx);
      const cs = el.classTokenSource;
      if (cs) for (const cls of cs) pushIndex(classes, cls, idx);
      walk(el);
      el.subtreeEndIndex = order;
    }
  };
  walk(key);
  ix.byTag = freezeIndexes(tags);
  ix.byClass = freezeIndexes(classes);
  ix.byId = freezeIndexes(ids);
  indexCache.set(key, ix);
  return ix;
}

function getAttrIndex(ix: DocIndex, name: string): AttrIndex {
  let byValue = ix.byAttr.get(name);
  if (!byValue) {
    const lists = new Map<string, number[]>();
    for (let i = 0; i < ix.elements.length; i++) {
      const value = ix.elements[i].getAttribute(name);
      if (value !== undefined) pushIndex(lists, value, i);
    }
    byValue = new Map();
    for (const [value, list] of lists) {
      byValue.set(value, list.length === 1 ? list[0] : Int32Array.from(list));
    }
    ix.byAttr.set(name, byValue);
  }
  return byValue;
}

function attrSeed(index: AttrIndex, value: string): Int32Array {
  const hit = index.get(value);
  if (hit === undefined) return EMPTY_INDEX;
  return typeof hit === 'number' ? new Int32Array([hit]) : hit;
}

/** Prefer the most selective simple selector in the rightmost compound. */
function seedFor(complex: ComplexSelector, ix: DocIndex): Int32Array | null {
  if (!complex.length) return null;
  let id: string | undefined;
  let attrName: string | undefined;
  let attrValue: string | undefined;
  let cls: string | undefined;
  let tag: string | undefined;
  const compound = complex[complex.length - 1].compound;
  for (const s of compound) {
    if (s.kind === 'id' && id === undefined) id = s.name;
    else if (s.kind === 'class' && cls === undefined) cls = s.name;
    else if (s.kind === 'tag' && tag === undefined) tag = s.name;
    else if (s.kind === 'attr' && attrName === undefined && !s.insensitive &&
             (s.op === undefined || s.op === '=') && s.value !== undefined) {
      attrName = s.name;
      attrValue = s.value;
    }
  }
  if (id !== undefined) return ix.byId.get(id) ?? EMPTY_INDEX;
  if (attrName !== undefined) return attrSeed(getAttrIndex(ix, attrName), attrValue!);
  if (cls !== undefined) return ix.byClass.get(cls) ?? EMPTY_INDEX;
  if (tag !== undefined) return ix.byTag.get(tag) ?? EMPTY_INDEX;
  return null;
}

/** Element `el` is inside `root` using pre-order ranges (O(1)). */
function inScope(el: ElementNode, root: Node, start: number, end: number): boolean {
  if (root.nodeType !== ELEMENT) return true;
  return el.docIndex >= start && el.docIndex < end;
}

function scopeRange(root: Node): { start: number; end: number } | null {
  if (root.nodeType !== ELEMENT) return { start: 0, end: Infinity };
  const el = root as ElementNode;
  return el.docIndex === -1 || el.subtreeEndIndex === -1
    ? null
    : { start: el.docIndex, end: el.subtreeEndIndex };
}

function walkMatches(root: Node, complex: ComplexSelector, out: ElementNode[]): void {
  const walk = (node: Node): void => {
    const kids = node.rawChildNodes;
    for (let i = 0; i < kids.length; i++) {
      const child = kids[i];
      if (child.nodeType !== ELEMENT) continue;
      const el = child as ElementNode;
      if (matchComplex(el, complex)) out.push(el);
      walk(el);
    }
  };
  walk(root);
}

/** Single document-order walk trying every complex at each element. */
function walkAny(root: Node, complexes: ComplexSelector[], out: ElementNode[], firstOnly: boolean): void {
  const walk = (node: Node): boolean => {
    const kids = node.rawChildNodes;
    for (let i = 0; i < kids.length; i++) {
      const child = kids[i];
      if (child.nodeType !== ELEMENT) continue;
      const el = child as ElementNode;
      for (let c = 0; c < complexes.length; c++) {
        if (matchComplex(el, complexes[c])) {
          out.push(el);
          if (firstOnly) return true;
          break;
        }
      }
      if (walk(el)) return true;
    }
    return false;
  };
  walk(root);
}

function queryUncached(root: Node, selector: string): ElementNode[] {
  const complexes = getComplexes(selector);
  if (complexes.length === 0) return [];
  const out: ElementNode[] = [];

  // Only documents and elements can contain element descendants.
  if (root.nodeType !== ELEMENT && root.nodeType !== DOCUMENT) return out;

  // A list of plain tag/universal selectors covers most of the document: a
  // single walk is cheaper than building seeds and merging their results.
  if (complexes.length > 1) {
    let allBroad = true;
    for (const complex of complexes) {
      if (complex.length !== 1 || complex[0].compound.length !== 1) {
        allBroad = false;
        break;
      }
      const kind = complex[0].compound[0].kind;
      if (kind !== 'tag' && kind !== 'universal') {
        allBroad = false;
        break;
      }
    }
    if (allBroad) {
      walkAny(root, complexes, out, false);
      return out;
    }
  }

  const ix = getIndex(root);
  const scope = scopeRange(root);
  if (!scope) {
    // Detached/unknown subtree: the index cannot describe it.
    walkAny(root, complexes, out, false);
    return out;
  }

  const seeds: Array<Int32Array | null> = [];
  let estimatedCost = 0;
  for (const complex of complexes) {
    const seed = seedFor(complex, ix);
    seeds.push(seed);
    estimatedCost += seed ? seed.length : ix.elements.length;
  }
  // Broad lists (e.g. "li, span, a") cover the whole document: one walk that
  // checks every complex is cheaper than indexing and merging all the lists.
  if (estimatedCost >= ix.elements.length) {
    walkAny(root, complexes, out, false);
    return out;
  }

  const lists: ElementNode[][] = [];
  for (let c = 0; c < complexes.length; c++) {
    const seed = seeds[c];
    // A small subtree is cheaper to walk than to filter out of a big seed.
    if (!seed || seed.length > scope.end - scope.start) {
      const list: ElementNode[] = [];
      walkMatches(root, complexes[c], list);
      lists.push(list);
      continue;
    }
    const list: ElementNode[] = [];
    for (let s = 0; s < seed.length; s++) {
      const el = ix.elements[seed[s]];
      if (inScope(el, root, scope.start, scope.end) && matchComplex(el, complexes[c])) list.push(el);
    }
    lists.push(list);
  }

  if (lists.length === 1) return lists[0];

  // Merge by document order; an element matching several complexes is returned
  // only once, as in the original implementation.
  const k = lists.length;
  const ptrs = new Int32Array(k);
  const seen = new Set<ElementNode>();
  const merged: ElementNode[] = [];
  for (;;) {
    let best = -1;
    let bestOrder = Infinity;
    for (let c = 0; c < k; c++) {
      if (ptrs[c] >= lists[c].length) continue;
      const order = lists[c][ptrs[c]].docIndex;
      if (order < bestOrder) {
        bestOrder = order;
        best = c;
      }
    }
    if (best === -1) break;
    const el = lists[best][ptrs[best]++];
    if (!seen.has(el)) {
      seen.add(el);
      merged.push(el);
    }
  }
  return merged;
}

export function querySelectorAll(root: Node, selector: string): ElementNode[] {
  if (root.nodeType !== ELEMENT && root.nodeType !== DOCUMENT) return [];
  const ix = getIndex(root);
  const scope = scopeRange(root);
  // Cache only document-wide queries: `find()` over thousands of small
  // subtrees would otherwise fill the cache with unique keys and churn it.
  const cacheable = !!scope && scope.start === 0 && scope.end === Infinity;
  if (cacheable) {
    const hit = ix.results.get(selector);
    // Return a copy: callers may mutate the array they receive.
    if (hit) return hit.slice();
  }

  const result = queryUncached(root, selector);
  if (cacheable) {
    if (ix.results.size > 256) ix.results.clear();
    ix.results.set(selector, result);
    return result.slice();
  }
  return result;
}

export function querySelector(root: Node, selector: string): ElementNode | null {
  const complexes = getComplexes(selector);
  if (complexes.length === 0) return null;
  if (root.nodeType !== ELEMENT && root.nodeType !== DOCUMENT) return null;

  const ix = getIndex(root);
  const scope = scopeRange(root);
  if (scope && scope.start === 0 && scope.end === Infinity) {
    const cached = ix.results.get(selector);
    if (cached) return cached[0] ?? null;
  }

  if (scope && complexes.length === 1) {
    const seed = seedFor(complexes[0], ix);
    if (seed && seed.length <= scope.end - scope.start) {
      for (let s = 0; s < seed.length; s++) {
        const el = ix.elements[seed[s]];
        if (inScope(el, root, scope.start, scope.end) && matchComplex(el, complexes[0])) return el;
      }
      return null;
    }
  }

  const first: ElementNode[] = [];
  walkAny(root, complexes, first, true);
  return first[0] ?? null;
}
