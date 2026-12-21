# Project rules (forge-mcp)

The owner is learning to code by reading this repo. Optimise for being understood, not for being short.

## Code style
- Plain, simple JavaScript. One idea per line. No clever one-liners, no nested ternaries, no chained tricks.
- Descriptive names (`pluginFilePath`, not `f`). Small functions that do one thing.
- Put a short plain-English comment above every function: what it does, what goes in, what comes out.
- Comment the *why* for anything non-obvious. Explain new concepts briefly the first time they appear.
- Prefer a few more lines over a hard-to-read line.

## Folder READMEs (required)
Every folder with code has a `README.md` with:
1. One line: what the folder contains.
2. A table or list per file: one line on what the file does, number of functions, and for each function its inputs and output.
Update the folder README whenever a file in it is added, removed, or its functions change.

## Who does what (save tokens)
- READMEs are written by the cheap background agent `readme-writer` (Haiku). Do not write them yourself in the main session.
- Use the `critic` agent (strong model) ONLY when the owner asks for a review / critic / bug fix. Do not spend it otherwise.
- Everything else: do the work directly, carefully, with minimal reads and no extra agents.

## Git (hard rule)
NEVER run `git add`, `git commit`, `git push`, or create branches/PRs until the owner explicitly says so in that moment. Reading git state (status, log, diff) is fine.

## Project
ChaosBridge MCP: Chrome extension + local MCP server for injecting API faults and replaying them. Spec: docs/idea.md. npm workspaces (pnpm is not installed). Local-only: everything stays on 127.0.0.1, no telemetry.
