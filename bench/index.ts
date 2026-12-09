import { performance } from 'node:perf_hooks';
import { load, parse, serialize } from '../src/index';

const ROWS = 5000;

function makeHtml(rows: number): string {
  const out: string[] = [
    '<!DOCTYPE html><html><head><title>Bench &amp; Co</title></head>',
    '<body><div id="root" class="container"><ul class="list">',
  ];
  for (let i = 0; i < rows; i++) {
    out.push(
      `<li class="item ${i % 2 ? 'odd' : 'even'}" data-id="${i}" data-group="g${i % 10}">` +
        `<span class="name">Item &amp; ${i} &lt;label&gt;</span>` +
        `<span class="price">${i}.99</span>` +
        `<a href="/item/${i}">link ${i}</a></li>`,
    );
  }
  out.push('</ul></div></body></html>');
  return out.join('');
}

const HTML = makeHtml(ROWS);

type Result = { name: string; median: number; ops: number };
const results: Result[] = [];

function bench(name: string, fn: () => void, iterations = 15): number {
  for (let i = 0; i < 3; i++) fn();
  const times: number[] = [];
  for (let i = 0; i < iterations; i++) {
    const t = performance.now();
    fn();
    times.push(performance.now() - t);
  }
  times.sort((a, b) => a - b);
  const median = times[Math.floor(times.length / 2)];
  results.push({ name, median, ops: 1000 / median });
  console.log(`${name.padEnd(46)} ${median.toFixed(3).padStart(9)} ms   ${(1000 / median).toFixed(1).padStart(10)} ops/s`);
  return median;
}

console.log(`ajillo performance benchmark — ${ROWS} rows, ${(HTML.length / 1024).toFixed(0)} KiB HTML\n`);

// --- parsing ---------------------------------------------------------------
bench('parse(large html)', () => { parse(HTML); }, 10);
bench('load(large html)', () => { load(HTML); }, 10);

// --- selectors (document parsed once) --------------------------------------
const $ = load(HTML);
bench('$("li")', () => { $('li'); });
bench('$(".list > li.item")', () => { $('.list > li.item'); });
bench('$("li.odd span.price")', () => { $('li.odd span.price'); });
bench('$("li[data-group^=\\"g\\"]")', () => { $('li[data-group^="g"]'); });
bench('$("li[data-id=\\"4321\\"]")', () => { $('li[data-id="4321"]'); });
bench('$("li:nth-child(2)")', () => { $('li:nth-child(2)'); });
bench('$("li:not(:first-child):not(:last-child)")', () => { $('li:not(:first-child):not(:last-child)'); });
bench('$("li, span, a") (selector list)', () => { $('li, span, a'); });

// --- navigation & helpers --------------------------------------------------
const items = $('li');
bench('selection.find("span.price")', () => { items.find('span.price'); });
bench('selection.siblings()', () => { items.eq(100).siblings(); });
bench('selection.parent()', () => { items.parent(); });
bench('selection.children(".name")', () => { items.eq(100).children('.name'); });
bench('selection.toInts()', () => { items.toInts(); });
bench('selection.transform()', () => { items.transform((t) => t.trim().toUpperCase()); });
bench('serialize(whole document)', () => {
  let s = '';
  for (const n of $.document.childNodes) s += serialize(n);
  return s;
});

// --- repeated selector caching ---------------------------------------------
bench('100x $("li.odd") (parser cache)', () => {
  for (let i = 0; i < 100; i++) $('li.odd');
}, 10);

console.log('\nDone.');
void results;
