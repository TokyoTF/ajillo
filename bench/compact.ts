import { performance } from 'node:perf_hooks';
import { load, loadCompact } from '../dist/index.js';

const ROWS = 5000;
const out = ['<!DOCTYPE html><html><body><ul class="list">'];
for (let i = 0; i < ROWS; i++) {
  out.push(`<li class="item" data-id="${i}"><span class="name">Item &amp; ${i}</span><span class="price">${i}.99</span><a href="/${i}">link ${i}</a></li>`);
}
out.push('</ul></body></html>');
const html = out.join('');

const gc = () => { global.gc!(); global.gc!(); };

function run(label: string, factory: (h: string) => (s: string) => { length: number; text(): string }): void {
  gc();
  const before = process.memoryUsage().heapUsed;
  const t = performance.now();
  const $ = factory(html);
  const parseMs = performance.now() - t;
  gc();
  const afterParse = process.memoryUsage().heapUsed;

  const tq = performance.now();
  const result = $('.list > li.item span.price');
  const queryMs = performance.now() - tq;
  gc();
  const afterQuery = process.memoryUsage().heapUsed;

  const tt = performance.now();
  const text = result.text();
  const textMs = performance.now() - tt;

  const tr = performance.now();
  for (let i = 0; i < 100; i++) $('.list > li.item span.price');
  const repeatMs = performance.now() - tr;

  console.log(`${label}:`);
  console.log(`  parse ${parseMs.toFixed(1).padStart(6)} ms  heap ${((afterParse - before) / 1048576).toFixed(2).padStart(6)} MiB`);
  console.log(`  query ${queryMs.toFixed(1).padStart(6)} ms  heap +${((afterQuery - afterParse) / 1048576).toFixed(2)} MiB  (${result.length} nodos, texto ${text.length} chars)`);
  console.log(`  text  ${textMs.toFixed(1).padStart(6)} ms`);
  console.log(`  100x consulta repetida ${repeatMs.toFixed(1).padStart(6)} ms`);
}

gc();
run('normal  load()', load as never);
gc();
run('compact loadCompact()', loadCompact as never);
