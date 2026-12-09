export enum NodeType {
  Document = 1,
  Element = 2,
  Text = 3,
  Comment = 4,
  Doctype = 5,
}

export interface Attribute {
  name: string;
  value: string;
}

export type Token =
  | { type: 'startTag'; name: string; attributes: Attribute[]; selfClosing: boolean }
  | { type: 'endTag'; name: string }
  | { type: 'text'; data: string }
  | { type: 'comment'; data: string }
  | { type: 'doctype'; data: string };
