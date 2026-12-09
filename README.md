# ajillo

[Repository](https://github.com/TokyoTF/ajillo) ·
[Issues](https://github.com/TokyoTF/ajillo/issues) ·
[MIT License](LICENSE)

A lightweight, fast HTML parser with CSS selectors and extraction helpers,
built as a dependency-free alternative to
[cheerio](https://github.com/cheeriojs/cheerio) when you don't need a fully
HTML5-compliant DOM, just speed and low memory usage.

- **Zero runtime dependencies.**
- **Flat store**: nodes live in typed arrays; objects are only materialized
  for the nodes returned to the caller.
- **Indexed queries**: seeds by tag/class/id/attribute plus a result cache.
- **ESM and CJS**, with TypeScript declarations included.

## Installation

```bash
npm install ajillo
```

## Quick start

```js
import { load } from 'ajillo'

const $ = load(`
  <ul class="list">
    <li data-id="1" class="item">Apple</li>
    <li data-id="2" class="item">Pear</li>
    <li data-id="3" class="item">Grape</li>
  </ul>
`)

$('li.item').length                 // 3
$('li[data-id="2"]').text()         // 'Pear'
$('.list > li:first-child').text()  // 'Apple'
$('li[data-id]').map((el) => el.getAttribute('data-id')) // ['1','2','3']

const $numbers = load('<p>1</p><p>2</p><p>3</p>')
$numbers('p').toInts()              // [1, 2, 3]
```

CommonJS is supported too:

```js
const { load } = require('ajillo')
```

## API

### Loading and parsing

| Function | Description |
|---|---|
| `load(html)` | Parses the HTML and returns a `$` function bound to the document. |
| `parse(html)` | Returns the document node (`DocumentNode`). |
| `loadCompact(html)` | Alias of `load()`, kept for backwards compatibility. |
| `parseCompact(html)` | Returns the underlying `CompactDocument`. |

`$` accepts a selector, a node, an array of nodes, or a `Selection`.

### Traversal

`find`, `children`, `parent`, `parents`, `closest`, `siblings`, `next`, `prev`,
`first`, `last`, `eq`, `get`, `toArray`.

```js
$('#main').find('li').length
$('li').parent().is('ul')       // true
$('.price').closest('div.theme')
$('li').eq(-1).text()
```

### Text, attributes, and serialization

`text()`, `html()` (inner HTML of the first node), `attr(name)`, `is(selector)`.

```js
$('div').html()                  // '<span>hi</span> &amp; bye'
$('a').attr('href')
serialize(doc.children[0])       // serialize a specific node
```

### Extraction helpers

These operate on the text of the first element in the selection, except for
the ones returning arrays:

| Method | Result |
|---|---|
| `number()`, `float()`, `int(radix?)` | `parseFloat` / `parseInt` |
| `bool()` | `true` for `true`, `1`, `yes`, `on`, `si` |
| `date()` | `new Date(text)` |
| `trim()`, `split(sep)`, `replace(a,b)`, `match(re)` | string operations |
| `extract(re, group?)` | regex group or `null` |
| `toNumbers()`, `toInts(radix?)` | array over all elements |
| `transform(fn)`, `map(fn)`, `each(fn)`, `filter(sel or fn)` | iteration |

### Supported selectors

- `*` and tag names (case-insensitive).
- `#id`, `.class`.
- Attributes: `[name]`, `[name="v"]`, `[name!="v"]`, `[name~="v"]`,
  `[name|="v"]`, `[name^="v"]`, `[name$="v"]`, `[name*="v"]` and the `i` flag.
- Combinators: descendant (` `), child (`>`), adjacent sibling (`+`) and
  general sibling (`~`).
- Comma-separated lists, returned in document order without duplicates.
- Pseudo-classes: `:root`, `:empty`, `:first-child`, `:last-child`,
  `:only-child`, `:nth-child(n|odd|even|an+b)` and `:not(...)`.

### Lower-level API

`tokenize`, `querySelector`, `querySelectorAll`, `matches`,
`parseSelectorList`, `serialize`, `VOID_ELEMENTS`, `NodeType` and the node
classes.

## Architecture

`tokenize` produces tokens; `parse` writes them into a **flat store**:

- `Int32Array` for parent, children and siblings.
- `Uint16Array` of tag IDs plus a name table.
- A linked attribute table (no `Map` per element).
- Text stored as flat entries.

The nodes handed to the caller are lightweight views over indices. The query
engine matches on indices, uses inverted lists stored in `Int32Array` and
caches results per selector; any mutation bumps a version that invalidates the
index. As a result, memory grows with the returned result, not with the size
of the document.

## Performance

Microbenchmarks: 5,000 rows / ~876 KiB HTML, median of several runs
(`npm run bench`, `npm run bench:compare`, `npm run bench:memory`):

| Metric | ajillo | cheerio | parse5 | linkedom | node-html-parser |
|---|---:|---:|---:|---:|---:|
| `load()` (Bun) | **37 ms** | 96 ms | 66 ms | 192 ms | 119 ms |
| `$('li')` warm | **~0.01–0.03 ms** | ~7–14 ms | — | ~8 ms | ~45 ms |
| `$('li:nth-child(2)')` | **~0.01–0.03 ms** | ~140–200 ms | — | ~900 ms | ~80 ms |
| Heap after parse | **3.5 MiB** | — | — | — | — |

Cold queries (first call for a given selector) take ~0.02–1 ms. The other
query figures benefit from the result cache; see
[bench/RESULTS.md](bench/RESULTS.md) and
[bench/COMPARISON.md](bench/COMPARISON.md).

## Limitations

- Does not implement the full HTML5 tree-construction algorithm or its
  error-recovery behavior for broken markup.
- Minimal entity table (`amp`, `lt`, `gt`, `quot`, `apos`, `nbsp`) plus
  numeric entities.
- The CSS subset documented above; no namespaces or form/UI selectors.
- Returned arrays are copies; mutating them does not affect the index.

## Development

```bash
npm install
npm test          # vitest
npm run typecheck # tsc --noEmit
npm run build     # tsup -> dist/
npm run bench     # performance
```

## License

[MIT](LICENSE).
