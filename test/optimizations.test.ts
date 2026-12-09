import { describe, it, expect } from 'vitest';
import { load, parse, serialize, querySelector, ElementNode, TextNode } from '../src/index';

describe('tokenizer text spans', () => {
  it('keeps a stray < as text and decodes entities', () => {
    const $ = load('<div>a < b &amp; c</div>');
    expect($('div').text()).toBe('a < b & c');
  });

  it('decodes RCDATA but leaves script/style raw', () => {
    const $ = load('<p>&lt;&amp;&gt;</p><script>a &amp; b</script><title>T &amp; X</title>');
    expect($('p').text()).toBe('<&>');
    expect($('script').text()).toBe('a &amp; b');
    expect($('title').text()).toBe('T & X');
  });

  it('handles empty raw elements and consecutive tags', () => {
    const $ = load('<div><script></script><span>x</span></div>');
    expect($('script').text()).toBe('');
    expect($('span').text()).toBe('x');
  });

  it('emits trailing text inside an unclosed element', () => {
    const $ = load('<div>abc');
    expect($('div').text()).toBe('abc');
  });

  it('preserves long text verbatim', () => {
    const text = 'lorem &amp; ipsum '.repeat(500);
    const $ = load(`<p>${text}</p>`);
    expect($('p').text()).toBe(text.replace(/&amp;/g, '&'));
  });

  it('leaves out-of-range numeric entities untouched', () => {
    const $ = load('<p>&#x110000; &#99999999; ok</p>');
    expect($('p').text()).toBe('&#x110000; &#99999999; ok');
  });
});

describe('attribute operators', () => {
  it('~= matches whitespace-separated tokens', () => {
    const $ = load('<div class="a  b\tc">x</div>');
    expect($('div[class~="b"]').length).toBe(1);
    expect($('div[class~="c"]').length).toBe(1);
    expect($('div[class~="d"]').length).toBe(0);
  });

  it('honours case-insensitive flags', () => {
    const $ = load('<a href="HTTP://Example.COM/X">x</a>');
    expect($('a[href^="http" i]').length).toBe(1);
    expect($('a[href*="EXAMPLE" i]').length).toBe(1);
    expect($('a[href="http://example.com/x" i]').length).toBe(1);
  });

  it('matches tag names case-insensitively', () => {
    const $ = load('<DIV><SPAN>x</SPAN></DIV>');
    expect($('div span').text()).toBe('x');
  });
});

describe('cached child indexes after DOM mutation', () => {
  it('updates nth-child / first-child / last-child on append and remove', () => {
    const $ = load('<ul><li>a</li><li>b</li></ul>');
    const ul = $('ul').get(0)!;
    const third = new ElementNode('li');
    third.appendChild(new TextNode('c'));
    ul.appendChild(third);
    expect($('li:nth-child(3)').text()).toBe('c');
    expect($('li:last-child').text()).toBe('c');
    ul.removeChild(third);
    expect($('li:nth-child(3)').length).toBe(0);
    expect($('li:last-child').text()).toBe('b');
  });

  it('updates on insertBefore', () => {
    const $ = load('<ul><li>a</li><li>b</li></ul>');
    const ul = $('ul').get(0)!;
    const first = new ElementNode('li');
    first.appendChild(new TextNode('z'));
    ul.insertBefore(first, ul.children[0]);
    expect($('li:first-child').text()).toBe('z');
    expect($('li:nth-child(2)').text()).toBe('a');
    expect($('li:nth-child(3)').text()).toBe('b');
  });
});

describe('querySelector', () => {
  it('returns the first match in document order', () => {
    const $ = load('<div><span class="x">a</span><span class="x">b</span></div>');
    expect(querySelector($.document, '.x')!.textContent).toBe('a');
  });
});

describe('documentation round-trip', () => {
  it('parses and serializes without losing data', () => {
    const source = '<!DOCTYPE html><div id="x" title="a &amp; &quot;b&quot;">hi &amp; &lt;bye&gt;</div>';
    const doc = parse(source);
    const el = doc.children[0];
    expect(el.getAttribute('title')).toBe('a & "b"');
    expect(serialize(el)).toBe('<div id="x" title="a &amp; &quot;b&quot;">hi &amp; &lt;bye&gt;</div>');
  });
});
