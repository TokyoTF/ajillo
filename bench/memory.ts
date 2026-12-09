import { performance } from 'node:perf_hooks';
import { load } from '../dist/index.js';

const ROWS = 5000;

function makeHtml(rows: number, indent = false, attrs = true): string {
  const out: string[] = ['<!DOCTYPE html><html><head><title>Mem</title></head><body><ul class="list">'];
  for (let i = 0; i < rows; i++) {
    const nl = indent ? '\n  ' : '';
    const liAttrs = attrs ? ` class="item" data-id="${i}"` : '';
    const spanAttrs = attrs ? ' class="name"' : '';
    const aAttrs = attrs ? ` href="/${i}"` : '';
    out.push(
      `${nl}<li${liAttrs}><span${spanAttrs}>Item &amp; ${i}</span>` +
        `<span${attrs ? ' class="price"' : ''}>${i}.99</span>` +
        `<a${aAttrs}>link ${i}</a></li>`,
    );
  }
  out.push(indent ? '\n</ul></body></html>' : '</ul></body></html>');
  return out.join('');
}

function measure(label: string, html: string, selector: string): void {
  load(html.slice(0, 1000));
  global.gc!();
  const before = process.memoryUsage().heapUsed;
  const t = performance.now();
  const $ = load(html);
  const parseMs = performance.now() - t;
  global.gc!();
  const after = process.memoryUsage().heapUsed;

  const tq = performance.now();
  const found = $(selector);
  const queryMs = performance.now() - tq;
  global.gc!();
  const afterQuery = process.memoryUsage().heapUsed;

  console.log(`${label}:`.padEnd(26) +
    ` ${(html.length / 1024).toFixed(0).padStart(4)} KiB  ` +
    `parse ${parseMs.toFixed(1).padStart(5)} ms  ` +
    `heap ${((after - before) / 1024 / 1024).toFixed(2).padStart(5)} MiB  ` +
    `query ${queryMs.toFixed(1).padStart(5)} ms (${found.length})  ` +
    `índice +${((afterQuery - after) / 1024 / 1024).toFixed(2)} MiB`);
}

global.gc!();
measure('compacto + atributos', makeHtml(ROWS), 'li.item span.price');
global.gc!();
measure('indentado + atributos', makeHtml(ROWS, true), 'li.item span.price');
global.gc!();
measure('compacto sin atributos', makeHtml(ROWS, false, false), 'li span');
