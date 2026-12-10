# Contributing to har2flow

Contributions are welcome for parsers, noise domain rules, dependency solvers, emitters, and web workbench accessibility.

## Local setup

```bash
git clone https://github.com/alexandrmotologa/har2flow.git
cd har2flow
npm install
npm run build
npm test
```

## Development rules

- Keep all reverse-engineering logic (`har-core`, `chain-solver`, `schema-inferrer`, `emitters`) environment-agnostic so every feature works identically in Node.js CLI and browser WebAssembly/TypeScript runtimes.
- Never commit real production `.har` files or captured customer cookies. Use synthetic captures in test fixtures and `apps/web`.
- Run `npm run typecheck`, `npm test`, and `npm run build:web` before opening a pull request.
- Use Conventional Commits (`feat:`, `fix:`, `refactor:`, `docs:`, `test:`, `chore:`).
