# agent-extension

VS Code / Cursor extension: a read-only, pixel-art RPG dashboard of all running Claude Code agents across all projects on this machine.

## Goal and vision

- Show at a glance how many agents work right now, what each is doing, and how many tokens / dollars / how much context they use.
- Fun metaphor: each agent is an RPG hero fighting a monster. Every assistant message is a "hit" labelled with the tokens it used. A per-agent damage overview accumulates while the agent is active. Subagents appear as extra heroes.
- Scene has two zones: a battlefield for active agents and a camp/tavern where idle agents rest by the fire. Agents walk between them as their state changes.
- Personal tool first (macOS, Claude Code Pro plan, Cursor + VS Code). Possibly public later, so keep the code clean, but do not build for it yet.
- Out of scope: controlling/launching agents, other agent CLIs, Windows/Linux, telemetry, sounds, status bar, notifications, auto-opening the panel.

## Hard rules

- Read-only: never modify `~/.claude` (no hooks installed in MVP). Data stays local, no network calls.
- Follow the `karpathy-guidelines` skill for all coding: think first, minimum code, surgical changes, verifiable goals.
- Style: TypeScript, minimalistic, no comments unless needed to understand non-obvious logic. No frameworks in the webview (plain TS + canvas). Build with esbuild. Minimal dependencies.
- Tests: unit tests for the transcript parser only.
- Naming in UI: "Agent 1", "Agent 2", ... Colours follow the VS Code theme (CSS variables).
- Language: this file and all code in English; `DOKUMENTACE.md` in Czech.
- Work autonomously in this project, but keep `DOKUMENTACE.md` up to date when architecture, data flow or decisions change. No need to log every small change.
- Git: repo on GitHub, MIT licence, free extension.

## Where things are

- `DOKUMENTACE.md` - architecture, data sources, state heuristics, decisions. Read it before changing anything structural.
- `plan.md` - step-by-step development checklist. Work through it in order and tick items off.
- `src/` - extension host (watcher, parser, state, pricing, limits, panel).
- `webview/` - canvas scene and UI, bundled separately.
- `test/` - parser tests.

(Update this list when the layout is created.)

## Commands

Fill in once `package.json` exists (expected: `npm run build`, `npm run watch`, `npm test`, `npx vsce package`). Debug with F5 (Extension Development Host).

## Publishing (later)

VS Code Marketplace via `vsce` (needs publisher + PAT); Cursor via Open VSX (`ovsx`, Eclipse account). Neither is set up yet; `.vsix` sideload is enough for now.
