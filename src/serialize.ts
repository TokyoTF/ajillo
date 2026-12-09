import { CommentNode, ElementNode, Node, TextNode } from './dom';
import { NodeType } from './types';
import { VOID_ELEMENTS } from './tokenizer';

export function escapeText(s: string): string {
  let out: string | null = null;
  let start = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    let rep: string;
    if (c === 38 /* & */) rep = '&amp;';
    else if (c === 60 /* < */) rep = '&lt;';
    else if (c === 62 /* > */) rep = '&gt;';
    else continue;
    if (out === null) out = '';
    out += s.slice(start, i) + rep;
    start = i + 1;
  }
  return out === null ? s : out + s.slice(start);
}

export function escapeAttr(s: string): string {
  let out: string | null = null;
  let start = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    let rep: string;
    if (c === 38 /* & */) rep = '&amp;';
    else if (c === 34 /* " */) rep = '&quot;';
    else continue;
    if (out === null) out = '';
    out += s.slice(start, i) + rep;
    start = i + 1;
  }
  return out === null ? s : out + s.slice(start);
}

export function serialize(node: Node | string): string {
  if (typeof node === 'string') return escapeText(node);
  switch (node.nodeType) {
    case NodeType.Element: {
      const el = node as ElementNode;
      let attrs = '';
      const raw = el.rawAttributes;
      if (raw) {
        for (const [k, v] of raw) attrs += ` ${k}="${escapeAttr(v)}"`;
      } else if (el.singleAttributeName !== null) {
        attrs = ` ${el.singleAttributeName}="${escapeAttr(el.singleAttributeValue)}"`;
      }
      const kids = el.rawChildNodes;
      if (VOID_ELEMENTS.has(el.tagName) && kids.length === 0) {
        return `<${el.tagName}${attrs}>`;
      }
      let inner = '';
      for (let i = 0; i < kids.length; i++) inner += serialize(kids[i]);
      return `<${el.tagName}${attrs}>${inner}</${el.tagName}>`;
    }
    case NodeType.Text:
      return escapeText((node as TextNode).data);
    case NodeType.Comment:
      return `<!--${(node as CommentNode).data}-->`;
    default:
      return '';
  }
}
