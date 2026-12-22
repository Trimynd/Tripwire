# ChaosBridge extension
The Chrome extension (Manifest V3) that injects API faults into localhost pages, pins failed requests for an AI agent, and replays them. Everything stays on your machine.

Files outside `src/` and `test/`:
- `build.mjs`: the build script. It bundles the side panel with Vite and bundles `background.ts`, `content.ts` and `injected.ts` as single scripts that Chrome can load. Run it with `npm run build -w @chaosbridge/extension`.
- `public/manifest.json`: the extension manifest (name, version, description and the localhost pages it runs on); the build copies it into `dist/`.
