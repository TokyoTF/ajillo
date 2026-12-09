import { Attribute, Token } from './types';

export const VOID_ELEMENTS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

const RAWTEXT_ELEMENTS = new Set(['script', 'style']);
const RCDATA_ELEMENTS = new Set(['title', 'textarea']);

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
};

function decodeEntities(input: string): string {
  if (input.indexOf('&') === -1) return input;
  return input.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, entity: string) => {
    if (entity[0] === '#') {
      const isHex = entity[1] === 'x' || entity[1] === 'X';
      const code = isHex ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
      return Number.isNaN(code) || code < 0 || code > 0x10ffff ? match : String.fromCodePoint(code);
    }
    return NAMED_ENTITIES[entity] ?? match;
  });
}

function toLowerAscii(s: string): string {
  let has = false;
  for (let k = 0; k < s.length; k++) {
    const c = s.charCodeAt(k);
    if (c >= 65 && c <= 90) { has = true; break; }
  }
  if (!has) return s;
  let out = '';
  for (let k = 0; k < s.length; k++) {
    const c = s.charCodeAt(k);
    out += c >= 65 && c <= 90 ? String.fromCharCode(c + 32) : s[k];
  }
  return out;
}

export type TokenHandler = (token: Token) => void;

export function tokenize(input: string): Token[];
export function tokenize(input: string, handler: TokenHandler): void;
export function tokenize(input: string, handler?: TokenHandler): Token[] | void {
  if (handler) return tokenizeInto(input, handler);
  const out: Token[] = [];
  tokenizeInto(input, (tk) => out.push(tk));
  return out;
}

function isWs(c: number): boolean {
  return c === 32 || c === 9 || c === 10 || c === 12 || c === 13;
}

function isAlpha(c: number): boolean {
  return (c >= 97 && c <= 122) || (c >= 65 && c <= 90);
}

function tokenizeInto(input: string, emit: TokenHandler): void {
  const len = input.length;
  let i = 0;

  // Text is accumulated as a span of the source string instead of being
  // appended one character at a time. This avoids building long rope chains
  // on text-heavy documents.
  let textStart = -1;
  const startText = (at: number): void => {
    if (textStart < 0) textStart = at;
  };
  function flushText(end: number, decode: boolean): void {
    if (textStart >= 0 && end > textStart) {
      const data = input.slice(textStart, end);
      emit({ type: 'text', data: decode ? decodeEntities(data) : data });
    }
    textStart = -1;
  }

  let nameBuf = '';
  let attrs: Attribute[] = [];
  let attrNameBuf = '';
  let attrValBuf = '';

  // rawtext state
  let rawEnd = '';
  let rawName = '';
  let rawDecode = false;
  let inRaw = false;

  function emitStart(selfClosing: boolean): void {
    const name = toLowerAscii(nameBuf);
    if (attrs.length) {
      for (let a = 0; a < attrs.length; a++) attrs[a].name = toLowerAscii(attrs[a].name);
    }
    emit({ type: 'startTag', name, attributes: attrs, selfClosing });
    attrs = [];
    nameBuf = '';
    if (!selfClosing && (RAWTEXT_ELEMENTS.has(name) || RCDATA_ELEMENTS.has(name))) {
      rawEnd = '</' + name;
      rawName = name;
      rawDecode = RCDATA_ELEMENTS.has(name);
      textStart = -1;
      inRaw = true;
    }
  }

  function pushAttr(): void {
    if (attrNameBuf.length > 0) {
      attrs.push({ name: attrNameBuf, value: decodeEntities(attrValBuf) });
    }
    attrNameBuf = '';
    attrValBuf = '';
  }

  while (i < len) {
    const c = input.charCodeAt(i);

    if (inRaw) {
      startText(i);
      if (c === 60 /* < */) {
        const re = rawEnd;
        const rl = re.length;
        let m = true;
        if (i + rl > len) m = false;
        else {
          for (let k = 0; k < rl; k++) {
            if (input.charCodeAt(i + k) !== re.charCodeAt(k)) { m = false; break; }
          }
        }
        if (m) {
          flushText(i, rawDecode);
          emit({ type: 'endTag', name: rawName });
          i += rl;
          while (i < len && input.charCodeAt(i) !== 62 /* > */) i++;
          if (i < len) i++;
          inRaw = false;
          continue;
        }
      }
      i++;
      continue;
    }

    if (c === 60 /* < */) {
      flushText(i, true);
      const lt = i;
      i++;
      if (i >= len) break;
      const d = input.charCodeAt(i);
      if (d === 33 /* ! */) {
        if (input.startsWith('!--', i)) {
          i += 3;
          let j = input.indexOf('-->', i);
          if (j === -1) j = len;
          emit({ type: 'comment', data: input.slice(i, j) });
          i = j < len ? j + 3 : len;
        } else if (input.startsWith('!doctype', i) || input.startsWith('!DOCTYPE', i)) {
          let j = i + 7;
          while (j < len && input.charCodeAt(j) !== 62 /* > */) j++;
          emit({ type: 'doctype', data: input.slice(i + 7, j).trim() });
          i = j < len ? j + 1 : len;
        } else {
          let j = i;
          while (j < len && input.charCodeAt(j) !== 62 /* > */) j++;
          i = j < len ? j + 1 : len;
        }
      } else if (d === 47 /* / */) {
        i++;
        let j = i;
        while (j < len && input.charCodeAt(j) !== 62 /* > */ && !isWs(input.charCodeAt(j))) j++;
        const ename = toLowerAscii(input.slice(i, j));
        i = j;
        while (i < len && input.charCodeAt(i) !== 62 /* > */) i++;
        if (i < len) i++;
        emit({ type: 'endTag', name: ename });
      } else if (d === 63 /* ? */ || d === 37 /* % */) {
        let j = i;
        while (j < len && input.charCodeAt(j) !== 62 /* > */) j++;
        i = j < len ? j + 1 : len;
      } else if (isAlpha(d)) {
        let j = i;
        while (j < len) {
          const cc = input.charCodeAt(j);
          if (isWs(cc) || cc === 47 /* / */ || cc === 62 /* > */) break;
          j++;
        }
        nameBuf = input.slice(i, j);
        i = j;
        // attribute loop
        attrLoop: while (i < len) {
          const cc = input.charCodeAt(i);
          if (isWs(cc)) { i++; continue; }
          if (cc === 62 /* > */) { i++; emitStart(false); break attrLoop; }
          if (cc === 47 /* / */) {
            i++;
            while (i < len && isWs(input.charCodeAt(i))) i++;
            if (i < len && input.charCodeAt(i) === 62 /* > */) i++;
            emitStart(true);
            break attrLoop;
          }
          // attribute name
          let aj = i;
          while (aj < len) {
            const ac = input.charCodeAt(aj);
            if (isWs(ac) || ac === 61 /* = */ || ac === 47 /* / */ || ac === 62 /* > */) break;
            aj++;
          }
          attrNameBuf = input.slice(i, aj);
          i = aj;
          // skip ws
          while (i < len && isWs(input.charCodeAt(i))) i++;
          if (i < len && input.charCodeAt(i) === 61 /* = */) {
            i++;
            while (i < len && isWs(input.charCodeAt(i))) i++;
            if (i < len) {
              const vc = input.charCodeAt(i);
              if (vc === 34 /* " */) {
                let vj = i + 1;
                let end = input.indexOf('"', vj);
                if (end === -1) end = len;
                attrValBuf = input.slice(vj, end);
                i = end < len ? end + 1 : len;
              } else if (vc === 39 /* ' */) {
                let vj = i + 1;
                let end = input.indexOf("'", vj);
                if (end === -1) end = len;
                attrValBuf = input.slice(vj, end);
                i = end < len ? end + 1 : len;
              } else {
                let vj = i;
                while (vj < len) {
                  const wc = input.charCodeAt(vj);
                  if (isWs(wc) || wc === 62 /* > */ || wc === 47 /* / */) break;
                  vj++;
                }
                attrValBuf = input.slice(i, vj);
                i = vj;
              }
            }
          }
          pushAttr();
        }
      } else {
        startText(lt);
      }
    } else {
      startText(i);
      i++;
    }
  }

  flushText(len, true);
}
