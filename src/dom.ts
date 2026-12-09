import { NodeType } from './types';
import { touch } from './version';

const EMPTY_CHILDREN: Node[] = [];
Object.freeze(EMPTY_CHILDREN);


export abstract class Node {
  abstract nodeType: NodeType;
  parentNode: Node | null = null;
  private nodeList: Node[] | null = null;
  nextSibling: Node | null = null;
  prevSibling: Node | null = null;

  get rawChildNodes(): Node[] {
    return this.nodeList ?? EMPTY_CHILDREN;
  }

  /** Text is stored as a bare string in the child array until it is needed. */
  appendDeferredText(data: string): void {
    const kids = this.nodeList ?? (this.nodeList = []);
    kids.push(data as unknown as Node);
  }

  private materializeText(): void {
    const kids = this.nodeList;
    if (!kids) return;
    let changed = false;
    let previous: Node | null = null;
    for (let i = 0; i < kids.length; i++) {
      const child = kids[i];
      if (typeof child === 'string') {
        const node = new TextNode(child);
        node.parentNode = this;
        if (previous) {
          previous.nextSibling = node;
          node.prevSibling = previous;
        }
        kids[i] = node;
        previous = node;
        changed = true;
      } else {
        previous = child;
      }
    }
    if (changed) {
      this.invalidateChildren();
      touch();
    }
  }

  /** Leaf nodes share one frozen empty array instead of allocating their own. */
  get childNodes(): Node[] {
    this.materializeText();
    return this.nodeList ?? EMPTY_CHILDREN;
  }

  set childNodes(value: Node[]) {
    this.nodeList = value.length ? value : null;
  }

  // `children` and the positional index map are derived from `childNodes`.
  // They are built once on first access and invalidated by every structural
  // mutation. This keeps selectors like :nth-child / :first-child O(1)
  // instead of re-filtering (and re-allocating) the child list per candidate.
  private cachedChildren: ElementNode[] | null = null;
  private cachedChildIndex: Map<ElementNode, number> | null = null;

  protected invalidateChildren(): void {
    this.cachedChildren = null;
    this.cachedChildIndex = null;
  }

  get firstChild(): Node | null {
    return this.childNodes[0] ?? null;
  }

  get lastChild(): Node | null {
    return this.childNodes[this.childNodes.length - 1] ?? null;
  }

  get textContent(): string {
    let out = '';
    const kids = this.rawChildNodes;
    for (let i = 0; i < kids.length; i++) {
      const child = kids[i];
      out += typeof child === 'string' ? child : child.textContent;
    }
    return out;
  }

  get children(): ElementNode[] {
    if (this.cachedChildren === null) {
      const out: ElementNode[] = [];
      const kids = this.rawChildNodes;
      for (let i = 0; i < kids.length; i++) {
        const child = kids[i];
        if (child.nodeType === NodeType.Element) out.push(child as ElementNode);
      }
      this.cachedChildren = out;
    }
    return this.cachedChildren;
  }

  /** 0-based position of each element child; built lazily and cached. */
  get childIndex(): Map<ElementNode, number> {
    if (this.cachedChildIndex === null) {
      const map = new Map<ElementNode, number>();
      const kids = this.children;
      for (let i = 0; i < kids.length; i++) map.set(kids[i], i);
      this.cachedChildIndex = map;
    }
    return this.cachedChildIndex;
  }

  /** Parse-only path: no derived cache can exist while the tree is being built. */
  appendParsed(node: Node): void {
    node.parentNode = this;
    const kids = this.nodeList ?? (this.nodeList = []);
    let last: Node | null = null;
    for (let j = kids.length - 1; j >= 0; j--) {
      const prev = kids[j];
      if (typeof prev !== 'string') {
        last = prev;
        break;
      }
    }
    if (last) {
      last.nextSibling = node;
      node.prevSibling = last;
    } else {
      node.prevSibling = null;
    }
    node.nextSibling = null;
    kids.push(node);
  }

  appendChild(node: Node): Node {
    touch();
    if (node.parentNode) node.parentNode.removeChild(node);
    node.parentNode = this;
    const kids = this.nodeList ?? (this.nodeList = []);
    let last: Node | null = null;
    for (let j = kids.length - 1; j >= 0; j--) {
      const prev = kids[j];
      if (typeof prev !== 'string') {
        last = prev;
        break;
      }
    }
    if (last) {
      last.nextSibling = node;
      node.prevSibling = last;
    } else {
      node.prevSibling = null;
    }
    node.nextSibling = null;
    kids.push(node);
    this.invalidateChildren();
    return node;
  }

  insertBefore(node: Node, ref: Node | null): Node {
    touch();
    if (node.parentNode) node.parentNode.removeChild(node);
    if (!ref) return this.appendChild(node);
    const kids = this.nodeList;
    if (!kids) return this.appendChild(node);
    const idx = kids.indexOf(ref);
    if (idx === -1) return this.appendChild(node);
    node.parentNode = this;
    const prev = ref.prevSibling;
    if (prev) prev.nextSibling = node;
    node.prevSibling = prev;
    node.nextSibling = ref;
    ref.prevSibling = node;
    kids.splice(idx, 0, node);
    this.invalidateChildren();
    return node;
  }

  removeChild(node: Node): Node {
    touch();
    const kids = this.nodeList;
    if (!kids) return node;
    const idx = kids.indexOf(node);
    if (idx === -1) return node;
    kids.splice(idx, 1);
    if (kids.length === 0) this.nodeList = null;
    if (node.prevSibling) node.prevSibling.nextSibling = node.nextSibling;
    if (node.nextSibling) node.nextSibling.prevSibling = node.prevSibling;
    node.parentNode = null;
    node.prevSibling = null;
    node.nextSibling = null;
    this.invalidateChildren();
    return node;
  }
}

export class TextNode extends Node {
  nodeType = NodeType.Text;
  constructor(public data: string) {
    super();
  }
  get textContent(): string {
    return this.data;
  }
}

export class CommentNode extends Node {
  nodeType = NodeType.Comment;
  constructor(public data: string) {
    super();
  }
  get textContent(): string {
    return '';
  }
}

function isHtmlWs(c: number): boolean {
  return c === 32 || c === 9 || c === 10 || c === 11 || c === 12 || c === 13;
}

export class ElementNode extends Node {
  nodeType = NodeType.Element;
  /** The common case (one attribute) uses two scalars instead of a Map. */
  private singleAttrName: string | null = null;
  private singleAttrValue = '';
  /** Null until a second attribute is set. */
  rawAttributes: Map<string, string> | null = null;
  id = '';
  /** Pre-order rank assigned by the query index; -1 until indexed. */
  docIndex = -1;
  subtreeEndIndex = -1;
  private cachedClassList: Set<string> | null = null;

  constructor(public tagName: string) {
    super();
  }

  get attributes(): Map<string, string> {
    if (this.rawAttributes) return this.rawAttributes;
    const map = new Map<string, string>();
    if (this.singleAttrName !== null) map.set(this.singleAttrName, this.singleAttrValue);
    return map;
  }

  set attributes(value: Map<string, string>) {
    this.rawAttributes = value;
    this.singleAttrName = null;
    this.singleAttrValue = '';
  }

  /** Accessors used by the serializer and the attribute index. */
  get singleAttributeName(): string | null {
    return this.singleAttrName;
  }

  get singleAttributeValue(): string {
    return this.singleAttrValue;
  }

  /** Built on demand: most elements never need their class list. */
  get classList(): Set<string> {
    if (this.cachedClassList === null) {
      const set = new Set<string>();
      const value = this.rawAttributes?.get('class') ??
        (this.singleAttrName === 'class' ? this.singleAttrValue : '');
      let start = 0;
      for (let i = 0; i <= value.length; i++) {
        if (i === value.length || isHtmlWs(value.charCodeAt(i))) {
          if (i > start) set.add(value.slice(start, i));
          start = i + 1;
        }
      }
      this.cachedClassList = set;
    }
    return this.cachedClassList;
  }

  set classList(value: Set<string>) {
    this.cachedClassList = value;
  }

  /** Class tokens without allocating an empty Set for plain elements. */
  get classTokenSource(): Set<string> | null {
    return this.rawAttributes?.has('class') || this.singleAttrName === 'class'
      ? this.classList
      : this.cachedClassList;
  }

  setAttribute(name: string, value: string): void {
    touch();
    if (this.rawAttributes) {
      this.rawAttributes.set(name, value);
    } else if (this.singleAttrName === null || this.singleAttrName === name) {
      this.singleAttrName = name;
      this.singleAttrValue = value;
    } else {
      const map = new Map<string, string>();
      map.set(this.singleAttrName, this.singleAttrValue);
      map.set(name, value);
      this.rawAttributes = map;
      this.singleAttrName = null;
      this.singleAttrValue = '';
    }
    if (name === 'id') this.id = value;
    else if (name === 'class') this.cachedClassList = null;
  }

  getAttribute(name: string): string | undefined {
    if (this.rawAttributes) return this.rawAttributes.get(name);
    return this.singleAttrName === name ? this.singleAttrValue : undefined;
  }

  hasAttribute(name: string): boolean {
    if (this.rawAttributes) return this.rawAttributes.has(name);
    return this.singleAttrName === name;
  }
}

export class DocumentNode extends Node {
  nodeType = NodeType.Document;
}

export function isElement(node: Node | null): node is ElementNode {
  return !!node && node.nodeType === NodeType.Element;
}
