import { performance } from 'node:perf_hooks';
// Bun runs the TypeScript source directly; Node uses the built package so
// neither runtime has to pay for on-the-fly type stripping.
const ajillo = process.versions.bun
  ? await import('../src/index')
  : await import('../dist/index.js');
const ajilloLoad = ajillo.load;
import { load as cheerioLoad } from 'cheerio';
import { parse as parse5Parse } from 'parse5';
import { parseHTML } from 'linkedom';
import { parse as nhpParse } from 'node-html-parser';
import { parseDocument } from 'htmlparser2';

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

const timings: Array<{ label: string; median: number }> = [];

function bench(label: string, fn: () => unknown, iterations = 10): number {
  for (let i = 0; i < 2; i++) fn();
  const times: number[] = [];
  for (let i = 0; i < iterations; i++) {
    const t = performance.now();
    fn();
    times.push(performance.now() - t);
  }
  times.sort((a, b) => a - b);
  const median = times[Math.floor(times.length / 2)];
  timings.push({ label, median });
  console.log(`  ${label.padEnd(34)} ${median.toFixed(3).padStart(9)} ms`);
  return median;
}

function ratio(ms: number, base: number): string {
  return `${(ms / base).toFixed(2)}x`;
}

console.log(`Comparativa de parsers HTML — ${ROWS} filas, ${(HTML.length / 1024).toFixed(0)} KiB\n`);

// ---------------------------------------------------------------- parse ----
console.log('1) Construir el árbol desde el HTML:');
const parseTimings: Record<string, number> = {};
parseTimings.ajillo = bench('ajillo load()', () => ajilloLoad(HTML));
parseTimings.cheerio = bench('cheerio load()', () => cheerioLoad(HTML));
parseTimings.parse5 = bench('parse5 parse()', () => parse5Parse(HTML));
parseTimings.linkedom = bench('linkedom parseHTML()', () => parseHTML(HTML));
parseTimings['node-html-parser'] = bench('node-html-parser parse()', () => nhpParse(HTML));
parseTimings.htmlparser2 = bench('htmlparser2 parseDocument()', () => parseDocument(HTML));

// --------------------------------------------------------------- queries ---
const ajilloDoc = ajilloLoad(HTML);
const cheerioDoc = cheerioLoad(HTML);
const { document: linkedomDoc } = parseHTML(HTML);
const nhpDoc = nhpParse(HTML);

type Query = { name: string; ajillo: string; cheerio: string; linkedom: string; nhp: string };
const queries: Query[] = [
  { name: 'li', ajillo: 'li', cheerio: 'li', linkedom: 'li', nhp: 'li' },
  { name: '.list > li.item', ajillo: '.list > li.item', cheerio: '.list > li.item', linkedom: '.list > li.item', nhp: '.list > li.item' },
  { name: 'li:nth-child(2)', ajillo: 'li:nth-child(2)', cheerio: 'li:nth-child(2)', linkedom: 'li:nth-child(2)', nhp: 'li:nth-child(2)' },
  { name: 'li:not(:first-child):not(:last-child)', ajillo: 'li:not(:first-child):not(:last-child)', cheerio: 'li:not(:first-child):not(:last-child)', linkedom: 'li:not(:first-child):not(:last-child)', nhp: 'li:not(:first-child):not(:last-child)' },
];

for (const q of queries) {
  console.log(`\n2) Consulta "${q.name}":`);
  const counts: Record<string, number> = {
    ajillo: ajilloDoc(q.ajillo).length,
    cheerio: cheerioDoc(q.cheerio).length,
    linkedom: linkedomDoc.querySelectorAll(q.linkedom).length,
    nhp: nhpDoc.querySelectorAll(q.nhp).length,
  };
  console.log(`  coincidencias: ajillo=${counts.ajillo} cheerio=${counts.cheerio} linkedom=${counts.linkedom} node-html-parser=${counts.nhp}`);
  const t: Record<string, number> = {};
  t.ajillo = bench('ajillo $()', () => ajilloDoc(q.ajillo));
  t.cheerio = bench('cheerio $()', () => cheerioDoc(q.cheerio));
  t.linkedom = bench('linkedom querySelectorAll()', () => linkedomDoc.querySelectorAll(q.linkedom));
  t.nhp = bench('node-html-parser querySelectorAll()', () => nhpDoc.querySelectorAll(q.nhp));
  console.log(`  relativos a ajillo: cheerio ${ratio(t.cheerio, t.ajillo)} | linkedom ${ratio(t.linkedom, t.ajillo)} | node-html-parser ${ratio(t.nhp, t.ajillo)}`);
}

// --------------------------------------------------------------- summary ---
console.log('\n3) Resumen (tiempo de parseo, relativo a ajillo):');
for (const [name, ms] of Object.entries(parseTimings)) {
  console.log(`  ${name.padEnd(20)} ${ms.toFixed(3).padStart(9)} ms   ${ratio(ms, parseTimings.ajillo).padStart(7)}   ${(parseTimings.ajillo / ms).toFixed(2)}x más rápido que ${name}`);
}
void timings;
