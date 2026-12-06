# agent-extension

VS Code / Cursor extension: a read-only, pixel-art RPG dashboard of all running Claude Code agents across all projects on this machine.

## Goal and vision

- Show at a glance how many agents work right now, what each is doing, and how many tokens / dollars / how much context they use.
- Fun metaphor: each agent is an RPG hero fighting a monster. Every assistant message is a "hit" labelled with the tokens it used. A per-agent damage overview accumulates while the agent is active. Subagents appear as extra heroes.
- Scene has two zones: a battlefield for active agents and a camp/tavern where idle agents rest by the fire. Agents walk between them as their state changes.
- Personal tool first (macOS, Claude Code Pro plan, Cursor + VS Code). Possibly public later, so keep the code clean, but do not build for it yet.
- Out of scope: controlling/launching agents, other agent CLIs, Windows/Linux, telemetry, sounds, status bar, notifications.

## Hard rules

- Read-only: never modify `~/.claude` (no hooks installed in MVP). Data stays local, no network calls.
- Follow the `karpathy-guidelines` skill for all coding: think first, minimum code, surgical changes, verifiable goals.
- Style: TypeScript, minimalistic, no comments unless needed to understand non-obvious logic. No frameworks in the webview (plain TS + canvas). Build with esbuild. Minimal dependencies.
- Tests: unit tests for the transcript parser only.
- Naming in UI: "<project> 1", "<project> 2", ... (numbers per project); the session title is shown under the name. Colours per project (hash); the rest of the colours follow the VS Code theme (CSS variables).
- Language: this file and all code in English; `DOKUMENTACE.md` in Czech.
- Work autonomously in this project, but keep `DOKUMENTACE.md` up to date when architecture, data flow or decisions change. No need to log every small change.
- Testing: the user never uses F5. After finishing each phase from `plan.md`, run `npm run install:cursor` so the user only has to run "Developer: Reload Window" in this project's window and open the extension.
- Git: repo on GitHub, MIT licence, free extension. Never commit or push; the user always does that manually.

## Where things are

- `DOKUMENTACE.md` - architecture, data sources, state heuristics, decisions. Read it before changing anything structural.
- `plan.md` - step-by-step development checklist. Work through it in order and tick items off.
- `src/` - extension host (watcher, parser, store, pricing, limits, panel).
- `webview/` - canvas scene and UI, bundled separately.
- `test/` - tests for parser, pricing and limits (pure functions).

(Update this list when the layout is created.)

## Commands

- `npm run build` / `npm run watch` - esbuild bundles to `dist/`
- `npm test` - parser tests (`node:test` with `--experimental-strip-types`; avoid TS syntax that needs transpiling in `src/`, e.g. parameter properties, enums)
- `npx vsce package` - build `.vsix`
- `npm run install:cursor` - package and install into the local Cursor (then "Developer: Reload Window")
- F5 (Extension Development Host) is not used; see Testing in Hard rules.

## Publishing (later)

VS Code Marketplace via `vsce` (needs publisher + PAT); Cursor via Open VSX (`ovsx`, Eclipse account). Neither is set up yet; `.vsix` sideload is enough for now.
