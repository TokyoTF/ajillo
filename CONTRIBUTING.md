# Contributing

Thanks for helping improve ajillo.

## Setup

```bash
npm install
npm run typecheck
npm test
npm run build
```

Everything must pass before opening a PR.

## Layout

- `src/tokenizer.ts`: HTML tokenization and entity decoding.
- `src/compact.ts`: flat store, node views and query engine.
- `src/parser.ts`: builds the store from tokens.
- `src/selector.ts`: selector parser and public matching API.
- `src/serialize.ts`, `src/index.ts`: serialization and high-level API.
- `test/`: vitest suite; add tests for every behavior change.
- `bench/`: scripts and performance/memory notes.

## Guidelines

- Keep the existing public API unless the change is documented in the
  changelog.
- Any change to the store must preserve document order and version-based
  invalidation.
- Benchmarks are sensitive to machine load: compare medians over several runs,
  not a single number.

## License

By contributing, you agree that your code is published under the project's MIT
license.
