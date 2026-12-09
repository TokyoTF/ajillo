import { describe, it, expect } from 'vitest';
import { load, ElementNode, TextNode, querySelector, querySelectorAll } from '../src/index';

function texts(nodes: Array<{ textContent: string }>): string[] {
  return nodes.map((n) => n.textContent);
}

describe('índice de documentos', () => {
  it('detecta cambios de atributos después de la primera consulta', () => {
    const $ = load('<ul><li class="a">uno</li><li class="b">dos</li></ul>');
    expect(texts($('.a'))).toEqual(['uno']); // construye el índice

    $('li').eq(1).get(0)!.setAttribute('class', 'a');
    expect(texts($('.a'))).toEqual(['uno', 'dos']);

    $('li').eq(0).get(0)!.setAttribute('class', 'c');
    expect(texts($('.a'))).toEqual(['dos']);
    expect(texts($('.c'))).toEqual(['uno']);
  });

  it('detecta altas y bajas después de la primera consulta', () => {
    const $ = load('<ul><li>a</li><li>b</li></ul>');
    const ul = $('ul').get(0)!;
    expect($('li').length).toBe(2); // construye el índice

    const third = new ElementNode('li');
    third.appendChild(new TextNode('c'));
    ul.appendChild(third);
    expect(texts($('li'))).toEqual(['a', 'b', 'c']);

    ul.removeChild(third);
    expect(texts($('li'))).toEqual(['a', 'b']);
    expect($('li:nth-child(3)').length).toBe(0);
  });

  it('find() solo devuelve descendientes del subárbol', () => {
    const $ = load(
      '<div id="one"><section><span class="x">a</span></section></div>' +
        '<div id="two"><span class="x">b</span></div>',
    );
    expect(texts($('#one').find('.x'))).toEqual(['a']);
    expect(texts($('#two').find('.x'))).toEqual(['b']);
    expect(texts($('#one span'))).toEqual(['a']);
  });

  it('respeta el orden del documento y deduplica listas de selectores', () => {
    const $ = load('<div id="d"><span class="x">a</span><p class="x">b</p><span class="y">c</span></div>');
    expect(texts($('.x, span'))).toEqual(['a', 'b', 'c']);
    expect(querySelector($.document, '.x, span')!.textContent).toBe('a');
    expect(querySelector($.document, 'p, span')!.textContent).toBe('a');
  });

  it('devuelve todos los elementos con id duplicado', () => {
    const $ = load('<div><p id="dup">a</p><p id="dup">b</p></div>');
    expect(texts($('#dup'))).toEqual(['a', 'b']);
  });

  it('no usa el índice exacto cuando hay flag insensitive', () => {
    const $ = load('<a data-x="ABC">a</a><a data-x="abc">b</a>');
    expect($('[data-x="abc" i]').length).toBe(2);
    expect($('[data-x="abc"]').length).toBe(1);
  });

  it('consulta subárboles sueltos (sin documento)', () => {
    const detached = new ElementNode('div');
    const child = new ElementNode('span');
    child.appendChild(new TextNode('x'));
    detached.appendChild(child);
    expect(querySelectorAll(detached, 'span').length).toBe(1);
    expect(querySelector(detached, 'span')!.textContent).toBe('x');
  });

  it('las copias devueltas no corrompen la caché de resultados', () => {
    const $ = load('<div><p>a</p><p>b</p></div>');
    const first = $('p');
    first.nodes.push(first.nodes[0]);
    expect($('p').length).toBe(2);
    expect(texts($('p'))).toEqual(['a', 'b']);
  });

  it('el índice de atributos por nombre se reutiliza y se invalida', () => {
    const $ = load('<div><p data-k="1">a</p><p data-k="2">b</p></div>');
    expect(texts($('[data-k="1"]'))).toEqual(['a']);
    expect(texts($('[data-k="2"]'))).toEqual(['b']);
    $('p').get(1)!.setAttribute('data-k', '1');
    expect(texts($('[data-k="1"]'))).toEqual(['a', 'b']);
  });
});
