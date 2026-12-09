import { DocumentNode, Node } from './dom';
import { load, Ajillo } from './index';
import { NodeType } from './types';
import { tokenize, VOID_ELEMENTS } from './tokenizer';
import { escapeAttr, escapeText } from './serialize';
import { ComplexSelector, getNth, parseSelectorList, SimpleSelector } from './selector';

/**
 * Flat DOM: nodes live as indices in parallel arrays. Lightweight views are
 * created only for nodes that escape to the public API, so parsing and
 * querying a document do not allocate one JS object per DOM node.
 */
const TAG_DOCUMENT = 0;
const TAG_TEXT = 1;
const TAG_COMMENT = 2;

/** Growable typed buffer used while parsing the flat tree. */
class IntBuffer {
  data: Int32Array;
  length = 0;
  constructor(capacity = 256) {
    this.data = new Int32Array(capacity);
  }
  push(value: number): void {
    if (this.length === this.data.length) {
      const grown = new Int32Array(this.data.length * 2);
      grown.set(this.data);
      this.data = grown;
    }
    this.data[this.length++] = value;
  }
  get(index: number): number {
    return this.data[index];
  }
  set(index: number, value: number): void {
    this.data[index] = value;
  }
  trim(): Int32Array {
    return this.data.slice(0, this.length);
  }
}

export class CompactDocument {
  parent: Int32Array = new Int32Array([-1]);
  firstChild: Int32Array = new Int32Array([-1]);
  lastChild: Int32Array = new Int32Array([-1]);
  nextSibling: Int32Array = new Int32Array([-1]);
  prevSibling: Int32Array = new Int32Array([-1]);
  /** One 16-bit tag id per node instead of a string reference. */
  tagIds: Uint16Array = new Uint16Array([TAG_DOCUMENT, TAG_TEXT, TAG_COMMENT]);
  tagNames: string[] = ['#document', '#text', '#comment'];
  private tagLookup = new Map<string, number>([
    ['#document', TAG_DOCUMENT], ['#text', TAG_TEXT], ['#comment', TAG_COMMENT],
  ]);
  data: Array<string | null> = [null];
  /** Sparse linked attribute table instead of one Map per element. */
  attrHead: Int32Array = new Int32Array([-1]);
  attrTail: Int32Array = new Int32Array([-1]);
  attrNext: Int32Array = new Int32Array([0]);
  attrNames: string[] = [''];
  attrValues: string[] = [''];
  version = 0;
  count = 1;

  private views = new Map<number, CompactNode>();
  private imported = new WeakMap<Node, number>();

  ensureCapacity(): void {
    if (this.parent.length > this.count) return;
    const size = this.parent.length * 2;
    const grow = (source: Int32Array): Int32Array => {
      const next = new Int32Array(size);
      next.set(source);
      return next;
    };
    this.parent = grow(this.parent);
    this.firstChild = grow(this.firstChild);
    this.lastChild = grow(this.lastChild);
    this.nextSibling = grow(this.nextSibling);
    this.prevSibling = grow(this.prevSibling);
    this.attrHead = grow(this.attrHead);
    this.attrTail = grow(this.attrTail);
  }

  private ensureAttrCapacity(index: number): void {
    if (this.attrNext.length > index) return;
    let size = this.attrNext.length * 2;
    while (size <= index) size *= 2;
    const next = new Int32Array(size);
    next.set(this.attrNext);
    this.attrNext = next;
  }

  setAttr(nodeId: number, name: string, value: string): void {
    let entry = this.attrHead[nodeId];
    while (entry !== -1) {
      if (this.attrNames[entry] === name) {
        this.attrValues[entry] = value;
        return;
      }
      entry = this.attrNext[entry];
    }
    const id = this.attrNames.length;
    this.ensureAttrCapacity(id);
    this.attrNames.push(name);
    this.attrValues.push(value);
    this.attrNext[id] = -1;
    if (this.attrHead[nodeId] === -1) this.attrHead[nodeId] = id;
    else this.attrNext[this.attrTail[nodeId]] = id;
    this.attrTail[nodeId] = id;
  }

  getAttr(nodeId: number, name: string): string | undefined {
    let entry = this.attrHead[nodeId];
    while (entry !== -1) {
      if (this.attrNames[entry] === name) return this.attrValues[entry];
      entry = this.attrNext[entry];
    }
    return undefined;
  }

  hasAttr(nodeId: number, name: string): boolean {
    return this.getAttr(nodeId, name) !== undefined;
  }

  *attrsOf(nodeId: number): IterableIterator<[string, string]> {
    let entry = this.attrHead[nodeId];
    while (entry !== -1) {
      yield [this.attrNames[entry], this.attrValues[entry]];
      entry = this.attrNext[entry];
    }
  }

  tagId(name: string): number {
    let id = this.tagLookup.get(name);
    if (id === undefined) {
      id = this.tagNames.length;
      this.tagNames.push(name);
      this.tagLookup.set(name, id);
    }
    return id;
  }

  lookupTag(name: string): number | undefined {
    return this.tagLookup.get(name);
  }

  tagNameOf(id: number): string {
    return this.tagNames[this.tagIds[id]];
  }

  private ensureTagCapacity(): void {
    if (this.tagIds.length > this.count) return;
    const next = new Uint16Array(this.tagIds.length * 2);
    next.set(this.tagIds);
    this.tagIds = next;
  }

  addNode(tag: number, data: string | null): number {
    this.ensureCapacity();
    this.ensureTagCapacity();
    const id = this.count++;
    this.parent[id] = -1;
    this.firstChild[id] = -1;
    this.lastChild[id] = -1;
    this.nextSibling[id] = -1;
    this.prevSibling[id] = -1;
    this.attrHead[id] = -1;
    this.attrTail[id] = -1;
    this.tagIds[id] = tag;
    this.data.push(data);
    this.version++;
    return id;
  }

  unlink(id: number): void {
    const parent = this.parent[id];
    const prev = this.prevSibling[id];
    const next = this.nextSibling[id];
    if (prev !== -1) this.nextSibling[prev] = next;
    else if (parent !== -1) this.firstChild[parent] = next;
    if (next !== -1) this.prevSibling[next] = prev;
    else if (parent !== -1) this.lastChild[parent] = prev;
    this.parent[id] = -1;
    this.prevSibling[id] = -1;
    this.nextSibling[id] = -1;
    this.version++;
  }

  linkLast(id: number, parent: number): void {
    this.unlink(id);
    this.parent[id] = parent;
    const last = this.lastChild[parent];
    if (last === -1) this.firstChild[parent] = id;
    else this.nextSibling[last] = id;
    this.prevSibling[id] = last;
    this.nextSibling[id] = -1;
    this.lastChild[parent] = id;
    this.version++;
  }

  linkBefore(id: number, ref: number): void {
    this.unlink(id);
    const parent = this.parent[ref];
    const prev = this.prevSibling[ref];
    this.parent[id] = parent;
    this.prevSibling[id] = prev;
    this.nextSibling[id] = ref;
    this.prevSibling[ref] = id;
    if (prev !== -1) this.nextSibling[prev] = id;
    else this.firstChild[parent] = id;
    this.version++;
  }

  importedId(node: Node): number | undefined {
    return this.imported.get(node);
  }

  rememberImport(node: Node, id: number): void {
    this.imported.set(node, id);
  }

  view(id: number): CompactNode {
    let node = this.views.get(id);
    if (!node) {
      node = new CompactNode(this, id);
      this.views.set(id, node);
    }
    return node;
  }

  asDocument(): DocumentNode {
    return this.view(0) as unknown as DocumentNode;
  }
}

export class CompactNode {
  /** Assigned by the query index (same contract as ElementNode). */
  docIndex = -1;
  subtreeEndIndex = -1;

  private childCache: CompactNode[] | null = null;
  private elementCache: CompactNode[] | null = null;
  private classCache: Set<string> | null = null;
  private indexCache: Map<CompactNode, number> | null = null;
  private attrMapCache: Map<string, string> | null = null;

  constructor(public doc: CompactDocument, public nodeId: number) {}

  get nodeType(): NodeType {
    const tag = this.doc.tagIds[this.nodeId];
    if (tag === TAG_DOCUMENT) return NodeType.Document;
    if (tag === TAG_COMMENT) return NodeType.Comment;
    if (tag === TAG_TEXT) return NodeType.Text;
    return NodeType.Element;
  }

  get tagName(): string {
    return this.doc.tagNameOf(this.nodeId);
  }

  get data(): string {
    return this.doc.data[this.nodeId] ?? '';
  }

  get parentNode(): CompactNode | null {
    const p = this.doc.parent[this.nodeId];
    return p === -1 ? null : this.doc.view(p);
  }

  private childrenList(): CompactNode[] {
    if (this.childCache === null) {
      const out: CompactNode[] = [];
      let c = this.doc.firstChild[this.nodeId];
      while (c !== -1) {
        out.push(this.doc.view(c));
        c = this.doc.nextSibling[c];
      }
      this.childCache = out;
    }
    return this.childCache;
  }

  get childNodes(): CompactNode[] {
    return this.childrenList();
  }

  get rawChildNodes(): CompactNode[] {
    return this.childrenList();
  }

  get children(): CompactNode[] {
    if (this.elementCache === null) {
      this.elementCache = this.childrenList().filter((n) => n.nodeType === NodeType.Element);
    }
    return this.elementCache;
  }

  get firstChild(): CompactNode | null {
    const c = this.doc.firstChild[this.nodeId];
    return c === -1 ? null : this.doc.view(c);
  }

  get lastChild(): CompactNode | null {
    const c = this.doc.lastChild[this.nodeId];
    return c === -1 ? null : this.doc.view(c);
  }

  get nextSibling(): CompactNode | null {
    const c = this.doc.nextSibling[this.nodeId];
    return c === -1 ? null : this.doc.view(c);
  }

  get prevSibling(): CompactNode | null {
    const c = this.doc.prevSibling[this.nodeId];
    return c === -1 ? null : this.doc.view(c);
  }

  get childIndex(): Map<CompactNode, number> {
    if (this.indexCache === null) {
      const map = new Map<CompactNode, number>();
      const kids = this.children;
      for (let i = 0; i < kids.length; i++) map.set(kids[i], i);
      this.indexCache = map;
    }
    return this.indexCache;
  }

  get textContent(): string {
    return textOfId(this.doc, this.nodeId);
  }

  get id(): string {
    return this.doc.getAttr(this.nodeId, 'id') ?? '';
  }

  get classList(): Set<string> {
    if (this.classCache === null) {
      const set = new Set<string>();
      const value = this.doc.getAttr(this.nodeId, 'class') ?? '';
      for (const token of value.split(/\s+/)) if (token) set.add(token);
      this.classCache = set;
    }
    return this.classCache;
  }

  get classTokenSource(): Set<string> | null {
    return this.doc.hasAttr(this.nodeId, 'class') ? this.classList : null;
  }

  get attributes(): Map<string, string> {
    if (this.attrMapCache === null) {
      const map = new Map<string, string>();
      for (const [name, value] of this.doc.attrsOf(this.nodeId)) map.set(name, value);
      this.attrMapCache = map;
    }
    return this.attrMapCache;
  }

  get rawAttributes(): Map<string, string> | null {
    return this.doc.attrHead[this.nodeId] === -1 ? null : this.attributes;
  }

  get singleAttributeName(): null {
    return null;
  }

  get singleAttributeValue(): string {
    return '';
  }

  getAttribute(name: string): string | undefined {
    return this.doc.getAttr(this.nodeId, name);
  }

  hasAttribute(name: string): boolean {
    return this.doc.hasAttr(this.nodeId, name);
  }

  setAttribute(name: string, value: string): void {
    this.doc.version++;
    this.doc.setAttr(this.nodeId, name, value);
    this.attrMapCache = null;
    if (name === 'class') this.classCache = null;
  }

  private clearCaches(): void {
    this.childCache = null;
    this.elementCache = null;
    this.indexCache = null;
  }

  private importNode(node: Node): number {
    if (node instanceof CompactNode && node.doc === this.doc) {
      this.doc.unlink(node.nodeId);
      return node.nodeId;
    }
    const existing = this.doc.importedId(node);
    if (existing !== undefined) {
      this.doc.unlink(existing);
      return existing;
    }
    const nodeType = node.nodeType;
    const tagName = nodeType === NodeType.Text ? '#text'
      : nodeType === NodeType.Comment ? '#comment'
      : nodeType === NodeType.Document ? '#document'
      : (node as unknown as { tagName: string }).tagName;
    const tag = this.doc.tagId(tagName);
    const data = nodeType === NodeType.Text || nodeType === NodeType.Comment
      ? (node as unknown as { data: string }).data
      : null;
    const legacy = (node as unknown as { rawAttributes?: Map<string, string> }).rawAttributes;
    const id = this.doc.addNode(tag, data);
    if (legacy) for (const [name, value] of legacy) this.doc.setAttr(id, name, value);
    this.doc.rememberImport(node, id);
    for (const child of node.childNodes) {
      this.doc.linkLast(this.importNode(child), id);
    }
    return id;
  }

  appendChild(node: Node): Node {
    this.doc.linkLast(this.importNode(node), this.nodeId);
    this.clearCaches();
    return node;
  }

  insertBefore(node: Node, ref: Node | null): Node {
    if (!ref) return this.appendChild(node);
    const refId = ref instanceof CompactNode && ref.doc === this.doc ? ref.nodeId : this.doc.importedId(ref);
    if (refId === undefined) return this.appendChild(node);
    this.doc.linkBefore(this.importNode(node), refId);
    this.clearCaches();
    return node;
  }

  removeChild(node: Node): Node {
    const nodeId = node instanceof CompactNode && node.doc === this.doc
      ? node.nodeId
      : this.doc.importedId(node);
    if (nodeId === undefined) return node;
    this.doc.unlink(nodeId);
    this.clearCaches();
    return node;
  }
}

export function parseCompact(html: string): CompactDocument {
  const doc = new CompactDocument();
  // One '<' per element/comment/closing tag: a tight upper bound for nodes.
  let openings = 1;
  for (let i = 0; i < html.length; i++) {
    if (html.charCodeAt(i) === 60 /* < */) openings++;
  }
  const capacity = Math.min(1 << 21, openings + 1);
  const parent = new IntBuffer(capacity);
  const firstChild = new IntBuffer(capacity);
  const lastChild = new IntBuffer(capacity);
  const nextSibling = new IntBuffer(capacity);
  const prevSibling = new IntBuffer(capacity);
  parent.push(-1);
  firstChild.push(-1);
  lastChild.push(-1);
  nextSibling.push(-1);
  prevSibling.push(-1);

  const stack = [0];
  const tagIds: number[] = [TAG_DOCUMENT];
  const attrHead: number[] = [-1];
  const attrTail: number[] = [-1];
  const attrNext: number[] = [0];
  const attrNames: string[] = [''];
  const attrValues: string[] = [''];

  const setAttr = (nodeId: number, name: string, value: string): void => {
    let entry = attrHead[nodeId];
    while (entry !== -1) {
      if (attrNames[entry] === name) {
        attrValues[entry] = value;
        return;
      }
      entry = attrNext[entry];
    }
    const id = attrNames.length;
    attrNames.push(name);
    attrValues.push(value);
    attrNext.push(-1);
    if (attrHead[nodeId] === -1) attrHead[nodeId] = id;
    else attrNext[attrTail[nodeId]] = id;
    attrTail[nodeId] = id;
  };

  const add = (parentIdx: number, tag: number, data: string | null): number => {
    const id = parent.length;
    parent.push(parentIdx);
    firstChild.push(-1);
    lastChild.push(-1);
    nextSibling.push(-1);
    prevSibling.push(-1);
    tagIds.push(tag);
    attrHead.push(-1);
    attrTail.push(-1);
    doc.data.push(data);

    const previous = lastChild.get(parentIdx);
    if (previous === -1) firstChild.set(parentIdx, id);
    else nextSibling.set(previous, id);
    prevSibling.set(id, previous);
    lastChild.set(parentIdx, id);
    return id;
  };

  tokenize(html, (token) => {
    const current = stack[stack.length - 1];
    const type = token.type;
    if (type === 'startTag') {
      const id = add(current, doc.tagId(token.name), null);
      for (const attr of token.attributes) setAttr(id, attr.name, attr.value);
      if (!token.selfClosing && !VOID_ELEMENTS.has(token.name)) stack.push(id);
    } else if (type === 'endTag') {
      const endId = doc.lookupTag(token.name);
      for (let s = stack.length - 1; s > 0; s--) {
        if (tagIds[stack[s]] === endId) {
          stack.length = s;
          break;
        }
      }
    } else if (type === 'text') {
      add(current, TAG_TEXT, token.data);
    } else if (type === 'comment') {
      add(current, TAG_COMMENT, token.data);
    }
  });

  doc.attrHead = Int32Array.from(attrHead);
  doc.attrTail = Int32Array.from(attrTail);
  doc.attrNext = Int32Array.from(attrNext);
  doc.attrNames = attrNames;
  doc.attrValues = attrValues;
  doc.tagIds = Uint16Array.from(tagIds);
  doc.parent = parent.trim();
  doc.firstChild = firstChild.trim();
  doc.lastChild = lastChild.trim();
  doc.nextSibling = nextSibling.trim();
  doc.prevSibling = prevSibling.trim();
  doc.count = doc.parent.length;
  return doc;
}

// ---- flat query engine: no Node objects until results are returned --------
interface CompactIndex {
  byTag: Map<number, Int32Array>;
  byClass: Map<string, Int32Array>;
  byId: Map<string, number[]>;
  byAttr: Map<string, Map<string, number | number[]>>;
  results: Map<string, Int32Array>;
  resultViews: Map<string, CompactNode[]>;
  version: number;
}
const compactIndexes = new WeakMap<CompactDocument, CompactIndex>();

function compactIndex(doc: CompactDocument): CompactIndex {
  const cached = compactIndexes.get(doc);
  if (cached) return cached;
  const tags = new Map<number, number[]>();
  const classes = new Map<string, number[]>();
  const ids = new Map<string, number[]>();
  const push = <K>(map: Map<K, number[]>, key: K, id: number): void => {
    let list = map.get(key);
    if (!list) map.set(key, list = []);
    list.push(id);
  };
  for (let id = 1; id < doc.parent.length; id++) {
    if (!isElementTag(doc.tagIds[id]) || doc.parent[id] === -1) continue;
    push(tags, doc.tagIds[id], id);
    const idValue = doc.getAttr(id, 'id');
    if (idValue) push(ids, idValue, id);
    const cls = doc.getAttr(id, 'class');
    if (cls) for (const token of cls.split(/\s+/)) if (token) push(classes, token, id);
  }
  const freeze = <K>(map: Map<K, number[]>): Map<K, Int32Array> => {
    const out = new Map<K, Int32Array>();
    for (const [key, list] of map) out.set(key, Int32Array.from(list));
    return out;
  };
  const built: CompactIndex = {
    byTag: freeze(tags), byClass: freeze(classes), byId: ids,
    byAttr: new Map(), results: new Map(), resultViews: new Map(), version: doc.version,
  };
  compactIndexes.set(doc, built);
  return built;
}

function compactAttrIndex(doc: CompactDocument, ix: CompactIndex, name: string): Map<string, number | number[]> {
  let byValue = ix.byAttr.get(name);
  if (!byValue) {
    byValue = new Map();
    for (let id = 1; id < doc.parent.length; id++) {
      const value = doc.getAttr(id, name);
      if (value === undefined) continue;
      const prev = byValue.get(value);
      if (prev === undefined) byValue.set(value, id);
      else if (Array.isArray(prev)) prev.push(id);
      else byValue.set(value, [prev, id]);
    }
    ix.byAttr.set(name, byValue);
  }
  return byValue;
}

function textOfId(doc: CompactDocument, id: number): string {
  const tag = doc.tagIds[id];
  if (tag === TAG_TEXT) return doc.data[id] ?? '';
  if (tag === TAG_COMMENT) return '';
  let out = '';
  let child = doc.firstChild[id];
  while (child !== -1) {
    out += textOfId(doc, child);
    child = doc.nextSibling[child];
  }
  return out;
}

function isElementTag(tag: number): boolean {
  return tag !== TAG_COMMENT && tag !== TAG_TEXT && tag !== TAG_DOCUMENT;
}

function prevElement(doc: CompactDocument, id: number): number {
  let p = doc.prevSibling[id];
  while (p !== -1 && !isElementTag(doc.tagIds[p])) p = doc.prevSibling[p];
  return p;
}

function nextElement(doc: CompactDocument, id: number): number {
  let n = doc.nextSibling[id];
  while (n !== -1 && !isElementTag(doc.tagIds[n])) n = doc.nextSibling[n];
  return n;
}

function firstElementChild(doc: CompactDocument, id: number): number {
  let child = doc.firstChild[id];
  while (child !== -1 && !isElementTag(doc.tagIds[child])) child = doc.nextSibling[child];
  return child;
}

function elementIndex(doc: CompactDocument, id: number): number {
  let index = 1;
  let p = prevElement(doc, id);
  while (p !== -1) {
    index++;
    p = prevElement(doc, p);
  }
  return index;
}

function ciEqual(a: string, b: string, insensitive: boolean): boolean {
  return insensitive ? a.toLowerCase() === b.toLowerCase() : a === b;
}

function matchSimple(doc: CompactDocument, id: number, s: SimpleSelector): boolean {
  switch (s.kind) {
    case 'universal': return true;
    case 'tag': {
      const wanted = doc.lookupTag(s.name);
      return wanted !== undefined && doc.tagIds[id] === wanted;
    }
    case 'id': return doc.getAttr(id, 'id') === s.name;
    case 'class': {
      const value = doc.getAttr(id, 'class');
      return !!value && value.split(/\s+/).includes(s.name);
    }
    case 'attr': {
      const value = doc.getAttr(id, s.name);
      if (!s.op) return value !== undefined;
      if (value === undefined) return s.op === '!=';
      const target = s.value ?? '';
      const ci = !!s.insensitive;
      switch (s.op) {
        case '=': return ciEqual(value, target, ci);
        case '!=': return !ciEqual(value, target, ci);
        case '~=': return value.split(/\s+/).some((t) => ciEqual(t, target, ci));
        case '|=': return ciEqual(value, target, ci) || value.startsWith(target + '-');
        case '^=': return ci ? value.toLowerCase().startsWith(target.toLowerCase()) : value.startsWith(target);
        case '$=': return ci ? value.toLowerCase().endsWith(target.toLowerCase()) : value.endsWith(target);
        case '*=': return ci ? value.toLowerCase().includes(target.toLowerCase()) : value.includes(target);
        default: return false;
      }
    }
    case 'pseudo': {
      const arg = s.arg ?? '';
      switch (s.name) {
        case 'first-child': return prevElement(doc, id) === -1;
        case 'last-child': return nextElement(doc, id) === -1;
        case 'only-child': return prevElement(doc, id) === -1 && nextElement(doc, id) === -1;
        case 'root': return doc.parent[id] === 0;
        case 'empty': return doc.firstChild[id] === -1;
        case 'nth-child': return getNth(arg)(elementIndex(doc, id));
        case 'not': {
          const inner = parseSelectorList(arg)[0];
          return !inner || !matchComplex(doc, id, inner);
        }
        default: return false;
      }
    }
  }
}

function matchCompound(doc: CompactDocument, id: number, compound: SimpleSelector[]): boolean {
  for (let i = 0; i < compound.length; i++) {
    if (!matchSimple(doc, id, compound[i])) return false;
  }
  return true;
}

function matchComplex(doc: CompactDocument, id: number, complex: ComplexSelector): boolean {
  if (!complex.length) return false;
  if (!matchCompound(doc, id, complex[complex.length - 1].compound)) return false;
  let current = id;
  for (let k = complex.length - 2; k >= 0; k--) {
    const seg = complex[k];
    const combinator = complex[k + 1].combinator;
    let found = -1;
    if (combinator === ' ') {
      let ancestor = doc.parent[current];
      while (ancestor > 0) {
        if (isElementTag(doc.tagIds[ancestor]) && matchCompound(doc, ancestor, seg.compound)) {
          found = ancestor;
          break;
        }
        ancestor = doc.parent[ancestor];
      }
    } else if (combinator === '>') {
      const parent = doc.parent[current];
      if (parent > 0 && isElementTag(doc.tagIds[parent]) && matchCompound(doc, parent, seg.compound)) found = parent;
    } else if (combinator === '+') {
      const prev = prevElement(doc, current);
      if (prev !== -1 && matchCompound(doc, prev, seg.compound)) found = prev;
    } else if (combinator === '~') {
      let sibling = prevElement(doc, current);
      while (sibling !== -1) {
        if (matchCompound(doc, sibling, seg.compound)) {
          found = sibling;
          break;
        }
        sibling = prevElement(doc, sibling);
      }
    }
    if (found === -1) return false;
    current = found;
  }
  return true;
}

function compactSeed(doc: CompactDocument, complex: ComplexSelector, ix: CompactIndex): number[] | null {
  let idValue: string | undefined;
  let attrName: string | undefined;
  let attrValue: string | undefined;
  let cls: string | undefined;
  let tag: number | undefined;
  const compound = complex[complex.length - 1].compound;
  for (const s of compound) {
    if (s.kind === 'id' && idValue === undefined) idValue = s.name;
    else if (s.kind === 'class' && cls === undefined) cls = s.name;
    else if (s.kind === 'tag' && tag === undefined) {
      const id = doc.lookupTag(s.name);
      if (id !== undefined) tag = id;
    }
    else if (s.kind === 'attr' && attrName === undefined && !s.insensitive &&
             (s.op === undefined || s.op === '=') && s.value !== undefined) {
      attrName = s.name;
      attrValue = s.value;
    }
  }
  if (idValue !== undefined) return ix.byId.get(idValue) ?? [];
  if (attrName !== undefined) {
    const hit = compactAttrIndex(doc, ix, attrName).get(attrValue!);
    return hit === undefined ? [] : Array.isArray(hit) ? hit : [hit];
  }
  if (cls !== undefined) return Array.from(ix.byClass.get(cls) ?? []);
  if (tag !== undefined) return Array.from(ix.byTag.get(tag) ?? []);
  return null;
}

/** Query over ids: views are created only for the returned elements. */
export function compactQuery(doc: CompactDocument, selector: string): CompactNode[] {
  const complexes = parseSelectorList(selector);
  if (!complexes.length) return [];
  let ix = compactIndex(doc);
  if (ix.version !== doc.version) {
    compactIndexes.delete(doc);
    ix = compactIndex(doc);
  }
  const cached = ix.resultViews.get(selector);
  if (cached) return cached.slice();
  const lists: number[][] = [];
  for (const complex of complexes) {
    const seed = compactSeed(doc, complex, ix);
    const list: number[] = [];
    if (seed) {
      for (const id of seed) if (matchComplex(doc, id, complex)) list.push(id);
    } else {
      for (let id = 1; id < doc.parent.length; id++) {
        if (isElementTag(doc.tagIds[id]) && doc.parent[id] !== -1 && matchComplex(doc, id, complex)) list.push(id);
      }
    }
    lists.push(list);
  }

  let ids: number[];
  if (lists.length === 1) {
    ids = lists[0];
  } else {
    const pointers = new Int32Array(lists.length);
    const seen = new Set<number>();
    ids = [];
    for (;;) {
      let best = -1;
      let bestId = Infinity;
      for (let c = 0; c < lists.length; c++) {
        if (pointers[c] >= lists[c].length) continue;
        const id = lists[c][pointers[c]];
        if (id < bestId) {
          bestId = id;
          best = c;
        }
      }
      if (best === -1) break;
      const id = lists[best][pointers[best]++];
      if (!seen.has(id)) {
        seen.add(id);
        ids.push(id);
      }
    }
  }
  if (ix.results.size > 256) {
    ix.results.clear();
    ix.resultViews.clear();
  }
  const views = ids.map((id) => doc.view(id));
  ix.results.set(selector, Int32Array.from(ids));
  ix.resultViews.set(selector, views);
  return views.slice();
}

/** Descendant search over flat ids, with no generic-Node allocation. */
export function compactFind(doc: CompactDocument, roots: number[], selector: string): number[] {
  const complexes = parseSelectorList(selector);
  if (!complexes.length) return [];
  const ids: number[] = [];
  const seen = new Set<number>();
  for (const rootId of roots) {
    const stack: number[] = [];
    let id = firstElementChild(doc, rootId);
    while (id !== -1 || stack.length) {
      if (id === -1) id = stack.pop()!;
      for (const complex of complexes) {
        if (matchComplex(doc, id, complex)) {
          if (!seen.has(id)) {
            seen.add(id);
            ids.push(id);
          }
          break;
        }
      }
      const child = firstElementChild(doc, id);
      if (child !== -1) stack.push(child);
      id = nextElement(doc, id);
    }
  }
  ids.sort((a, b) => a - b);
  return ids;
}

/** Serializes straight from the flat arrays, without creating text nodes. */
export function serializeCompact(node: CompactNode): string {
  const doc = node.doc;
  const inner = (id: number): string => {
    const tagId = doc.tagIds[id];
    if (tagId === TAG_TEXT) return escapeText(doc.data[id] ?? '');
    if (tagId === TAG_COMMENT) return `<!--${doc.data[id] ?? ''}-->`;
    const tag = doc.tagNames[tagId];
    if (tagId === TAG_DOCUMENT) {
      let body = '';
      let c = doc.firstChild[id];
      while (c !== -1) {
        body += inner(c);
        c = doc.nextSibling[c];
      }
      return body;
    }
    let attrs = '';
    let entry = doc.attrHead[id];
    while (entry !== -1) {
      attrs += ` ${doc.attrNames[entry]}="${escapeAttr(doc.attrValues[entry])}"`;
      entry = doc.attrNext[entry];
    }
    let body = `<${tag}${attrs}>`;
    let c = doc.firstChild[id];
    while (c !== -1) {
      body += inner(c);
      c = doc.nextSibling[c];
    }
    if (!VOID_ELEMENTS.has(tag)) body += `</${tag}>`;
    return body;
  };
  return inner(node.nodeId);
}

/** Equivalent to Selection.html(): children only, no surrounding tag. */
export function serializeCompactChildren(node: CompactNode): string {
  const doc = node.doc;
  let body = '';
  let c = doc.firstChild[node.nodeId];
  while (c !== -1) {
    body += serializeCompact(doc.view(c));
    c = doc.nextSibling[c];
  }
  return body;
}

/** Kept as an alias: both loaders now share the same flat store and engine. */
export function loadCompact(html: string): Ajillo {
  return load(html);
}
