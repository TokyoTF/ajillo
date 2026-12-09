import { describe, it, expect } from 'vitest';
import { load, parse } from '../src/index';

const HTML = `
<!DOCTYPE html>
<html>
  <head><title>Tienda</title></head>
  <body>
    <div class="theme" id="main">
      <div class="cls">
        <span class="price">1.299,90</span>
        <span class="stock">42</span>
        <span class="active">true</span>
      </div>
      <ul class="lista">
        <li class="item" data-id="1">Manzana</li>
        <li class="item" data-id="2">Pera</li>
        <li class="item" data-id="3">Uva</li>
      </ul>
      <p class="empty"></p>
      <div class="solo"><span>único</span></div>
    </div>
    <script>var x = 1 &amp; 2;</script>
  </body>
</html>
`;

describe('parser', () => {
  it('construye un árbol DOM con el documento', () => {
    const doc = parse(HTML);
    expect(doc.nodeType).toBe(1);
    expect(doc.children[0].tagName).toBe('html');
  });

  it('decodifica entidades en texto', () => {
    const $ = load(HTML);
    expect($('title').text()).toBe('Tienda');
  });

  it('deja el contenido de script como raw text', () => {
    const $ = load(HTML);
    expect($('script').text()).toContain('&amp;');
  });

  it('trata los elementos void sin etiqueta de cierre', () => {
    const $ = load('<div><br><img src="a.png">texto</div>');
    const div = $('div');
    expect(div.children().length).toBe(2); // br, img
    expect(div.text()).toBe('texto');
  });
});

describe('selectores', () => {
  const $ = load(HTML);

  it('selector por clase y descendiente', () => {
    expect($('.theme .cls span.price').length).toBe(1);
  });

  it('selector por id', () => {
    expect($('#main').length).toBe(1);
  });

  it('selector de atributo', () => {
    expect($('li[data-id="2"]').text()).toBe('Pera');
  });

  it('atributo con prefijo', () => {
    expect($('li[data-id^="1"]').length).toBe(1);
  });

  it('combinador child', () => {
    expect($('.lista > li').length).toBe(3);
  });

  it('pseudo :first-child y :last-child', () => {
    expect($('li:first-child').text()).toBe('Manzana');
    expect($('li:last-child').text()).toBe('Uva');
    expect($('li:not(:first-child):not(:last-child)').text()).toBe('Pera');
  });

  it(':nth-child', () => {
    expect($('li:nth-child(2)').text()).toBe('Pera');
    expect($('li:nth-child(odd)').length).toBe(2);
  });

  it(':empty', () => {
    expect($('p.empty').is(':empty')).toBe(true);
  });
});

describe('navegación', () => {
  const $ = load(HTML);

  it('find', () => {
    expect($('#main').find('li').length).toBe(3);
  });

  it('parent / parents', () => {
    expect($('li').parent().is('ul')).toBe(true);
    expect($('.price').parents('.theme').length).toBe(1);
  });

  it('siblings', () => {
    expect($('li[data-id="2"]').siblings().length).toBe(2);
  });

  it('closest', () => {
    expect($('.price').closest('div.theme').length).toBe(1);
  });
});

describe('helpers de lógica', () => {
  const $ = load(HTML);

  it('.number() parsea el texto a número', () => {
    expect($('.theme .cls span.price').number()).toBeCloseTo(1.2999);
  });

  it('.int()', () => {
    expect($('.stock').int()).toBe(42);
  });

  it('.bool()', () => {
    expect($('.active').bool()).toBe(true);
  });

  it('.toNumbers() sobre múltiples nodos', () => {
    const $n = load('<p>1</p><p>2</p><p>3</p>');
    expect($n('p').toNumbers()).toEqual([1, 2, 3]);
  });

  it('.transform() aplica una función al texto', () => {
    const $n = load('<p>  hola  </p><p>  mundo  </p>');
    expect($n('p').transform((t) => t.trim().toUpperCase())).toEqual(['HOLA', 'MUNDO']);
  });

  it('.extract() extrae con regex', () => {
    const $n = load('<span>Precio: $25.50</span>');
    expect($n('span').extract(/\$([\d.]+)/, 1)).toBe('25.50');
  });
});

describe('serialización', () => {
  it('html() devuelve el inner HTML', () => {
    const $ = load('<div><b>hi</b> &amp; bye</div>');
    expect($('div').html()).toBe('<b>hi</b> &amp; bye');
  });
});
