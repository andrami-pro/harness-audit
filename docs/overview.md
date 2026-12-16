# harness-audit — overview

The parts of the tour that do not fit in a README someone reads before installing: where the harness
runs today, the operator loop, ticket waves, the reports, the evals and the repo layout.

## Where it runs today

In production on real projects through the OpenCode Go subscription
(implementer `kimi-k2.7-code`, reviewer `mimo-v2.6-pro`, architect `grok-4.7` — per-seat models,
reviewer never the implementer's family) and on Pi with `deepseek-v4-pro` / `deepseek-flash`.
A deterministic daily advisor (rankings × price × data policy, **zero LLM calls**) keeps every
seat current and only ever *suggests* — nothing switches without you saying so.

## Loop 6 — the operator loop

Loop 6 is the one people miss: it reads the transcripts already on your disk, counts what recurs
(a script, not a context window), and returns **growth-edge cards with suggestions** — the prompt
you keep retyping (make it a skill), the correction you keep issuing (make it an `AGENTS.md` rule),
the dispatch you keep doing by hand (make it a criterion). It proposes and never applies: you
promote. Real run: 27 sessions, 165 prompts, 5 cards.

## Develop-spec: tickets as a graph, worked in waves

`/develop-phase` gates one feature. Real phases are graphs of features. `develop-spec` takes a
folder of ticket files — each with `Status:` and `Blocked by:` lines — and works them:

1. **Plan first, changes nothing.** Waves, cycle warnings, the longest chain, how parallel the
   plan is. Two human checkpoints total: this plan, and one final brief.
2. **Up to two tickets in flight**, each through the full loop (seams agreed, test-first, both
   review axes, preflight, commit) inside its own git worktree.
3. **A merge starts its dependents.** The frontier recomputes the moment a ticket lands. Migrations
   never share a wave. A stuck ticket is marked `blocked` with its findings; the rest of the graph
   goes on.

Measured over 41 runs on four projects — and fixed what the numbers showed: of 36 blocked tickets,
~30 were plumbing, not code. Now a red preflight goes back to the implementer, a dead implementer
is retried, a merge conflict gets one repair attempt, and a ticket that never started leaves
nothing behind.

## The reports: does any of this help?

The harness counts what it catches, on your machine only:

| Report | What it answers |
|---|---|
| `/session-review` | What you should change about how you drive — recurring prompts, corrections, manual dispatch, each with the verbatim evidence and a concrete suggestion |
| `harness-panel` | One page, one minute: what the gate caught, why waves tickets blocked, how parallel your plans are, what you never ran, one proposal for the week. Zero tokens |
| `coach` (opt-in) | Once a week, one agent pass over ~5k tokens of your pushbacks: 3–6 observations, each with the rule to paste. Marks it Applied once it's in your `CLAUDE.md` |
| `gate-stats` | Per project: how many turns the gate stopped on a failing tree, and how many got fixed before the turn ended |
| `ci-watch` | Did `main` pass CI after your push? Each session start reads `gh run list -R <origin> --branch main` into `~/.claude/ci-log.ndjson` (one line per run: sha, workflow, conclusion, minutes) and says «CI rojo en main: …» when the newest verdict is red. No `gh`, no notice |
| `ui-check` | Opens your app in a real browser after every implementation — 571 alarms on the calibration project, cut to 9, then promoted to gate rules |

No prompts are quoted without your say-so, nothing leaves your machine, and a report that finds
nothing prints nothing instead of a reassuring card.

## Evals — measured, not vibes

- **Verifier vs self-critique A/B** — [`benchmarks/verifier_ab.js`](../benchmarks/verifier_ab.js) over a
  labeled diff corpus, full confusion matrix (precision, recall, false alarms, misses), with a
  negative control that validates the instruments first. Scaffold published and runnable; the
  ~62% → ~89% figures stay labeled **directional, not yet reproduced at K≥30** until that run
  exists. Reproducing it is the contribution this repo wants most.
- **Jev router eval** — 64 prompts, two passes: tier right 91.0% at p ≥ 0.80; capped downgrades
  right 95.3%.
- **Skill-loop** — blind A/B per round, judge on a different model family, `LEARNINGS.md` written
  inside the skill. One real 4-round run on a content skill.
- **Reviewer A/B** — sonnet vs fable on 15 diffs: both caught 24/24 bugs with 0 false alarms; the
  difference, if any, needs larger real changes.

## Repo layout

```text
claude-plugin/marketplace.json   one marketplace, three plugins
plugins/harness-audit/           the audit skill, its templates, the model line-up tools
plugins/harness-loops/           loop commands, agents, loop-gate, develop-phase, Jev, the Pi router
plugins/harness-guards/          guards, telemetry, the dashboard
docs/                            loops, compatibility, PRDs, what's new
benchmarks/                      the verifier A/B scaffold, corpus, negative control
scripts/validate.js              the repository's own gate — run before releasing
install.sh                       installer for other agents and for Claude Code without plugins
```
