import { describe, it, expect } from 'vitest';
import { load, loadCompact, parseCompact, serializeCompact } from '../src/index';

const HTML = `
<!DOCTYPE html><html><head><title>T &amp; C</title></head>
<body><div id="main" class="theme">
<ul class="list">
<li class="item" data-id="1">Manzana</li>
<li class="item" data-id="2">Pera</li>
<li class="item" data-id="3">Uva</li>
</ul>
<p class="empty"></p>
</div><script>var x = 1 &amp; 2;</script></body></html>`;

function text(sel: ReturnType<typeof load>): string[] {
  return sel.toArray().map((n) => n.textContent);
}

describe('modo compacto', () => {
  it('construye el mismo árbol y decodifica entidades', () => {
    const c = loadCompact(HTML);
    expect(c.document.nodeType).toBe(1);
    expect(c('title').text()).toBe('T & C');
    expect(c('script').text()).toBe('var x = 1 &amp; 2;');
    expect(c('li').length).toBe(3);
  });

  it('selectores equivalentes', () => {
    const a = load(HTML);
    const c = loadCompact(HTML);
    for (const selector of [
      '.theme .list li.item',
      '#main',
      'li[data-id="2"]',
      'li[data-id^="1"]',
      '.list > li',
      'li:first-child',
      'li:last-child',
      'li:nth-child(2)',
      'li:not(:first-child):not(:last-child)',
      'li, span, p',
      'li + li',
      'li ~ li',
      'li:empty',
      ':root',
      'li:only-child',
    ]) {
      expect(text(c(selector))).toEqual(text(a(selector)));
    }
  });

  it('navegación y textos', () => {
    const c = loadCompact(HTML);
    expect(c('li').parent().is('ul')).toBe(true);
    expect(c('.price').length).toBe(0);
    expect(c('#main').find('li').length).toBe(3);
    expect(c('li').eq(1).text()).toBe('Pera');
    expect(c('ul').children().length).toBe(3);
    expect(c('li[data-id="2"]').siblings().length).toBe(2);
  });

  it('find() compacto respeta el subárbol', () => {
    const $ = loadCompact('<div id="a"><span class="x">uno</span></div><div id="b"><span class="x">dos</span></div>');
    expect($('#a').find('.x').text()).toBe('uno');
    expect($('#b').find('.x').text()).toBe('dos');
  });

  it('la caché se invalida al cambiar atributos', () => {
    const $ = loadCompact('<ul><li class="a">uno</li><li class="b">dos</li></ul>');
    expect($('.a').length).toBe(1);
    $('li').eq(1).get(0)!.setAttribute('class', 'a');
    expect($('.a').length).toBe(2);
  });

  it('serialización', () => {
    const c = loadCompact('<div class="x">a &amp; <b>b</b></div>');
    expect(c('div').html()).toBe('a &amp; <b>b</b>');
    const doc = parseCompact('<p>x</p>');
    expect(serializeCompact(doc.view(1))).toBe('<p>x</p>');
  });
});
