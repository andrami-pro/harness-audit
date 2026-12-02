# harness-audit

**The harness around your coding agents — so they can say no to themselves.** Three plugins for Pi
and Claude Code that give your agents a line-up of specialized roles, loops with real stop
conditions, ticket work in parallel waves, and reports on how you actually work. *The model is the
horse; the harness is the saddle.*

---

## The problem, in terms of someone who uses AI every day

You ask your agent for a feature. It builds it. You look — wrong. It apologizes, rebuilds. Wrong
again, and now something that used to work is broken. It fixes that and breaks a third thing. You
lost the afternoon, and tomorrow's session remembers none of it.

None of this is the model's fault. It is a **feedback problem**:

| What your agent gets today | What it needs |
|---|---|
| It reviews its own work | A reviewer that **did not write the code** and never sees the implementer's reasoning |
| "Good enough" is a feeling | A rubric where every criterion is a command: `tsc --noEmit`, `pytest`, exit 0 or you're not done |
| Nothing says "stop" | Stop conditions: max iterations, then escalate to a human |
| Every task is a fresh start | Memory that outlives the session, distilled into rules read *before* acting |
| One model does everything | A **line-up**: a cheap scout reads the repo, a workhorse implements, a frontier reviewer rejects |
| One feature at a time, babysat | Tickets with `Blocked by:` lines, worked as a **graph in parallel waves** |
| No idea if any of it helps | Reports with **suggestions**: what you keep doing by hand, what never got used, what the gate caught |

That is what this repo installs. The model is interchangeable — this harness is the part worth keeping.

## What you get

```
┌─ THE LINE-UP ──  a specialized agent per role, one model per seat,
│                  reviewer from a different model family than the implementer
│                  (scout → analyst → test-first implementer → code + spec reviewer → preflight)
│
├─ THE LOOPS ────  six convergence loops, each with a rubric, an independent
│                  verifier, and a stop condition — including one that improves
│                  your skills with a blind A/B eval, and one that improves
│                  the way YOU drive the agent
│
├─ THE WAVES ────  develop-spec: a folder of tickets is a dependency graph.
│                  Plan once, then up to two tickets in flight, each through the
│                  full loop in its own git worktree; a merge starts its dependents
│
├─ THE REPORTS ──  growth-edge cards from your own transcripts ("this prompt keeps
│                  recurring → make it a skill"), a weekly panel, a coach note,
│                  gate statistics — local files, zero tokens, nothing leaves your machine
│
├─ THE EVALS ────  a verifier-vs-self-critique A/B benchmark (scaffold published,
│                  honest about what's measured and what isn't), a Jev router eval,
│                  skill-loop A/B rounds
│
└─ THE GUARDS ───  four write-time guards + a project gate that sends the agent
                   back on a failing tree, quota watch with economy mode
```

**Where it runs today:** in production on real projects through the OpenCode Go subscription
(implementer `kimi-k2.7-code`, reviewer `mimo-v2.6-pro`, architect `grok-4.7` — per-seat models,
reviewer never the implementer's family) and on Pi with `deepseek-v4-pro` / `deepseek-flash`.
A deterministic daily advisor (rankings × price × data policy, **zero LLM calls**) keeps every
seat current and only ever *suggests* — nothing switches without you saying so.

## The six loops

Every loop is the same shape — goal, fixed rubric, a verifier that did not write the artifact,
memory that survives in a file — pointed at a different subject. Each row below is backed by at
least one real recorded run.

| Your situation | Loop | Command | Stops when |
|---|---|---|---|
| "Every commit verified, no babysitting" | 1 · Stateless | smoke tests + `wip-green` | tests green |
| "My skills should improve weekly, with proof" | 2 · Learning | `/skill-loop <skill>` | A/B gain ≤ +1 for 2 rounds (max 4) |
| "Four specialist reviewers on this draft/PR" | 3 · Multi-agent review | `/orchestrate <paths>` | no new blocker/major (max 3) |
| "Deep audit of the whole app" | 4 · Verification | `/review-loop` · `develop-phase` per feature | score ≥ 90 ∧ 0 blockers (max 5) |
| "Improve the *process* that builds the product" | 5 · Workflow improvement | `/iterate <task>` | score ≥ 90 ∧ optimizer out of ideas (max 5) |
| "Improve how *I* drive the agent" | 6 · Operator | `/session-review` | single pass; re-run weekly |

Loop 6 is the one people miss: it reads the transcripts already on your disk, counts what recurs
(a script, not a context window), and returns **growth-edge cards with suggestions** — the prompt
you keep retyping (make it a skill), the correction you keep issuing (make it an `AGENTS.md` rule),
the dispatch you keep doing by hand (make it a criterion). It proposes and never applies: you
promote. Real run: 27 sessions, 165 prompts, 5 cards.

Details and recorded runs: [docs/loops.md](docs/loops.md).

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
| `ui-check` | Opens your app in a real browser after every implementation — 571 alarms on the calibration project, cut to 9, then promoted to gate rules |

No prompts are quoted without your say-so, nothing leaves your machine, and a report that finds
nothing prints nothing instead of a reassuring card.

## Evals — measured, not vibes

- **Verifier vs self-critique A/B** — [`benchmarks/verifier_ab.js`](benchmarks/verifier_ab.js) over a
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

## Install

### Pi — the cockpit (all loops, waves, and mission routing)

```bash
pi install npm:pi-subagents
./install.sh --target pi           # loop prompts and critics into this project's .pi/
./install.sh --target pi --lineup  # same, plus each agent's model pinned from your line-up
cp plugins/harness-loops/pi/jev-router.ts ~/.pi/agent/extensions/
```

Type the task normally — the confirmed mission router proposes which path fits (chat, loop,
ticket-wave plan, design seat) and which line-up model it would use. **Nothing switches silently:**
you approve or decline every route, and one-shot model changes restore themselves. The daily
advisor keeps the candidates fresh; its suggestions apply only through `/line-up advise`.

### Claude Code plugins

```
/plugin marketplace add andrami-pro/harness-audit
/plugin install harness-audit@harness-audit     # diagnose
/plugin install harness-loops@harness-audit     # build
/plugin install harness-guards@harness-audit    # protect and observe
```

`harness-guards` adds four guards on every session: destructive commands, secrets in written
files, `--no-verify` bypasses, and a nudge when the model repeats the same tool call 3, 5, 8
times. Plus the `project-gate` that runs your repo's own gate on every Stop and sends the agent
back on a failing tree — and logs each run so `gate-stats` can tell you what it caught.

| Plugin | Job |
|---|---|
| `harness-audit` | Audit against four pillars, **executable rubric** (every row a command), stack-tailored plan, the model line-up tools |
| `harness-loops` | The six loops, the critic/scorer agents, the global `develop-phase` loop, `develop-spec` waves, Jev, the Pi mission router |
| `harness-guards` | Write-time guards, the project gate, telemetry, `/dashboard-harness`, `harness-panel`, `/session-review` |

### Other agents (skills only)

```bash
./install.sh --target claude-skill | cursor | kilo | antigravity | opencode
```

Loops also port to OpenCode and Kilo Code, with the honest losses listed in
[docs/compatibility.md](docs/compatibility.md). The guards and dashboard are Claude Code only.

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

## Read more

- [docs/whats-new.md](docs/whats-new.md) — every recent change, operator-facing, newest first
- [docs/loops.md](docs/loops.md) — every loop in detail, the runs that back them
- [docs/lineup-advisor.md](docs/lineup-advisor.md) — how the daily model report is computed
- [WHITEPAPER.md](WHITEPAPER.md) — the full rationale: why reviewers must be independent, why
  rubrics beat reports, the failure conditions we're honest about
- [plugins/harness-audit/README.md](plugins/harness-audit/README.md) · [plugins/harness-loops/README.md](plugins/harness-loops/README.md) · [plugins/harness-guards/README.md](plugins/harness-guards/README.md)
- Articles: [ES](https://andrami.pro/blog/auditoria-de-arnes-ia) · [FR](https://andrami.pro/fr/blog/audit-harnais-ia)

## Contributing

Issues and PRs welcome — new stack recipes, sharper rubric checks, more anti-patterns, and above
all an independent reproduction of the verifier benchmark.
By **Andrés Ramírez · andrami** — https://andrami.pro · [MIT License](LICENSE).
