# Comparison with other HTML parsers

Same HTML (5,000 rows, ~876 KiB) and the same operations; median of 10 runs.
`npm run bench:compare` (Bun, uses `src/`) and `node bench/compare.ts`
(Node, uses `dist/`). Matching counts were verified identical across the four
engines with a CSS selector.

Versions: ajillo 1.0.0, cheerio 1.2.0, parse5 8.0.1, linkedom 0.18.13,
node-html-parser 9.0.0, htmlparser2 10.1.0.

## Tree construction (ms)

| Parser | Bun | Node |
|---|---:|---:|
| **ajillo `load()`** | **37.4** | 51.7 |
| htmlparser2 `parseDocument()` | 74.2 | **63.5** |
| parse5 `parse()` | 65.9 | 86.4 |
| node-html-parser `parse()` | 119.2 | 74.4 |
| cheerio `load()` | 96.1 | 101.2 |
| linkedom `parseHTML()` | 191.7 | 269.2 |

ajillo was the fastest in this run in both runtimes. On Node, htmlparser2 was
close (63.5 ms vs 51.7 ms).

## CSS queries (ms)

Warm values: the benchmark repeats each selector 10 times and ajillo reuses
its result cache. Cold, ajillo takes ~0.02–1 ms, compared with ~5–15 ms for
cheerio on simple selectors.

### Bun

| Query | ajillo | cheerio | linkedom | node-html-parser |
|---|---:|---:|---:|---:|
| `li` | **0.013** | 14.4 | 8.7 | 46.4 |
| `.list > li.item` | **0.047** | 14.6 | 13.6 | 47.5 |
| `li:nth-child(2)` | **0.029** | 201.9 | 942.0 | 124.1 |
| `li:not(:first-child):not(:last-child)` | **0.013** | 9.8 | 1641.7 | 47.4 |

### Node

| Query | ajillo | cheerio | linkedom | node-html-parser |
|---|---:|---:|---:|---:|
| `li` | **0.013** | 7.5 | 7.7 | 45.2 |
| `.list > li.item` | **0.007** | 8.3 | 15.5 | 45.5 |
| `li:nth-child(2)` | **0.005** | 137.8 | 2660.4 | 77.4 |
| `li:not(:first-child):not(:last-child)` | **0.005** | 5.3 | 3588.3 | 39.9 |

## Caveats

- Not a strict apples-to-apples comparison: ajillo does not implement the
  full HTML5 tree construction or an exhaustive entity table.
- parse5 and htmlparser2 are tree builders: using them like ajillo requires
  adding `css-select`/`domutils` (which is what cheerio does).
- linkedom's extreme pseudo-class timings are specific to that implementation;
  the returned matches were verified to be identical.
- Single-machine microbenchmark: ordering may vary under different loads.
