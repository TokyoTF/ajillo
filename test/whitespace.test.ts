import { describe, it, expect } from 'vitest';
import { load, parse, serialize } from '../src/index';

const HTML = '<div>\n  <ul>\n    <li>a</li>\n    <li>b</li>\n  </ul>\n</div>\n';

describe('whitespace diferido', () => {
  it('text() conserva el whitespace original', () => {
    const $ = load(HTML);
    expect($('div').text()).toBe('\n  \n    a\n    b\n  \n');
  });

  it('html() y serialize() conservan el whitespace', () => {
    const $ = load(HTML);
    expect($('ul').html()).toBe('\n    <li>a</li>\n    <li>b</li>\n  ');
    expect(serialize(parse(HTML).children[0])).toBe(
      '<div>\n  <ul>\n    <li>a</li>\n    <li>b</li>\n  </ul>\n</div>',
    );
  });

  it('los nodos de texto aparecen al materializar childNodes', () => {
    const ul = load(HTML)('ul').get(0)!;
    // El store plano guarda el texto como nodos, no como strings diferidos.
    expect(ul.rawChildNodes.length).toBe(5);
    expect(ul.rawChildNodes.filter((c) => c.nodeType === 3).length).toBe(3);
    expect(ul.childNodes.length).toBe(5); // ws, li, ws, li, ws
    expect(ul.children.length).toBe(2);
  });

  it('el combinador + funciona antes y después de materializar', () => {
    const $ = load(HTML);
    expect($('li + li').text()).toBe('b');
    const ul = $('ul').get(0)!;
    void ul.childNodes; // fuerza la materialización
    expect($('li + li').text()).toBe('b');
  });

  it('un elemento con solo whitespace sigue sin estar :empty', () => {
    const $ = load('<p>   </p>');
    expect($('p').is(':empty')).toBe(false);
  });
});
