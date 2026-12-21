# Contributing

1. `npm install`
2. `npm run typecheck && npm test && npm run build` must pass before you open a PR.
3. Read [docs/TASKS.md](docs/TASKS.md) and pick an unchecked item. Agree on changes to `packages/shared` or `packages/extension/src/messages.ts` first, because they are contracts between people.

## Style
- Plain, readable TypeScript. Descriptive names, small functions, a short comment above every function (what, input, output).
- Every folder with code has a `README.md`: one line per file, function count, inputs and outputs. Update it when you change files.
- MCP server: never write to stdout (it carries the protocol). Use `log()` from `src/log.ts`.

## Non-negotiables
- Everything stays on `127.0.0.1`. No cloud calls, no telemetry, no analytics.
- Secrets are redacted in the browser before data leaves it. Any new field that can hold user data must go through `redactor.ts` and get a test.
