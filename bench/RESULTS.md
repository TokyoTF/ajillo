# Benchmark results

Scripts: `npm run bench`, `npm run bench:compare`, `npm run bench:memory`.
Synthetic HTML with 5,000 rows (~876 KiB). Median of several runs on
Bun 1.4.5 and Node 26.12.1. Absolute times vary with machine load: compare
orders of magnitude, not fractions of a millisecond.

## ajillo over time

| Case | Initial | v1 (index) | v3 (cache) | Final |
|---|---:|---:|---:|---:|
| `parse(html)` | 42.6 ms | 38.6 ms | 29.0 ms | **~43–48 ms** |
| `load(html)` | 46.0 ms | 37.5 ms | 31.1 ms | **~45–50 ms** |
| `$('li')` | 3.23 ms | 2.26 ms | 0.024 ms | **~0.02–0.03 ms** |
| `.list > li.item` | 4.71 ms | 3.58 ms | 0.024 ms | **~0.04–0.06 ms** |
| `li:nth-child(2)` | 282.6 ms | 2.93 ms | 0.001 ms | **~0.01–0.03 ms** |
| `li:not(...):not(...)` | 614.5 ms | 3.66 ms | 0.021 ms | **~0.01–0.03 ms** |
| `li, span, a` | 7.63 ms | 2.97 ms | 0.061 ms | **~0.06–0.11 ms** |
| `find('span.price')` | 8.22 ms | 5.38 ms | 6.34 ms | **~10–15 ms** |
| `serialize(document)` | 30.9 ms | 18.9 ms | 19.3 ms | **~19.6 ms** |
| 100× `$('li.odd')` | 449.2 ms | 311.6 ms | 0.90 ms | **~1.2–2.1 ms** |

Warm queries use the result cache. The first call for a new selector costs
~0.02–1 ms depending on complexity.

## Memory (`npm run bench:memory`)

| Document | Heap after parse | Index after 1 query |
|---|---:|---:|
| Compact with attributes (683 KiB) | **3.51 MiB** | **+0.76 MiB** |
| Indented (698 KiB) | **2.63 MiB** | — |
| Without attributes (353 KiB) | **1.53 MiB** | — |

Before the unification: 11.81 MiB and +3.53 MiB of index in the first case.

## Optimizations applied

1. Per-document index with `Int32Array` inverted lists and a result cache
   invalidated by a version counter.
2. Lazy `classList`, `appendParsed` and single-pass serialization.
3. Deferred whitespace text and a fix for the `+` combinator.
4. Unified flat store: `Int32Array` links, `Uint16Array` tag IDs with a name
   table, linked attribute table and views only for returned results.
5. Parse buffers preallocated by counting `<` characters in the HTML.

## Comparison with other libraries

See [COMPARISON.md](COMPARISON.md). In short: ajillo is the fastest at parsing
in Bun and among the fastest in Node; for repeated queries it outperforms
cheerio by two orders of magnitude thanks to the cache (cold-query advantage
is ~5–20×).

Verification: `npm test` (56 tests), `npm run typecheck` and `npm run build`.
