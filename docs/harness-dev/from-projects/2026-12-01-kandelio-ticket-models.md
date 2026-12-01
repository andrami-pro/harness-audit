# Changed from Kandelio, 2026-12-01: per-ticket `Models:` and per-seat `efforts`

**Who and where.** Edited by a Claude Code session opened in `~/projects/pro-projects/Kandelio`, not in this repo, at
Andrés's request. Loops 1.11.3 → 1.12.0.

**Why.** The Kandelio VPS mission (`kandelio-s11`, 37 tickets of sprint 11) was burning quota on Fable reviewers and
Opus everywhere. Andrés chose an economy line-up: scout haiku/high, analyst opus/high, implementer opus/medium,
reviewer sonnet/xhigh, preflight haiku. Two gaps in the loop stopped that from being applied as asked:

1. One reviewer for the whole waves run. Six tickets (03, 04, 21, 22, 24, 25: cabinet tenancy, RLS per cabinet,
   OAuth token isolation, consent) needed an Opus reviewer; a sonnet miss there exposes lawyers' data.
2. Effort per seat was not configurable: only `economy` set implementer=medium; a project's `efforts` key was ignored.

**What changed.**
- `workflow-src/develop-spec.js`: the read seat returns each ticket's `Models:` line; `ticketModels()` parses
  `seat=model` pairs; each ticket's develop-phase call merges them over the run's `models`.
- `workflows/develop-phase.js`: `EFFORT = { ...(economy ? { implementer: 'medium' } : {}), ...cfg.efforts }`.
- `workflows/develop-spec.js` rebuilt with `node scripts/build-workflows.js`.
- Pi runner (`scripts/develop-spec-pi.js`, `develop-phase-pi.js`) **not** updated: it ignores `Models:` and `efforts`.

**To review in the next update session.**
- Port both keys to the Pi runner, or document that they are Claude-only.
- Document `Models:` in the tickets convention (docs/loops.md, the develop-spec skill).
- The `models` override takes the seat name as written; no check that the model exists.
