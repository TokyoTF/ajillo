# Changelog

## 1.0.0

First stable release.

- Unified flat store: `parse()` and `load()` use typed arrays instead of one
  object per node. `loadCompact()` remains as an alias.
- Index-based selector engine with `Int32Array` inverted lists, result cache
  and document-order output.
- Selectors: tag, id, class, attributes (all operators plus the `i` flag),
  combinators, lists and pseudo-classes (`first-child`, `last-child`,
  `only-child`, `root`, `empty`, `nth-child`, `not`).
- `Selection` API: traversal, getters, serialization and text helpers.
- DOM mutation with index invalidation.
- ESM + CJS, TypeScript declarations and zero runtime dependencies.
- Documentation and performance/memory benchmarks.
