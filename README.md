# harness-audit

**The harness around your coding agents — so they can say no to themselves.** Three plugins for Pi
and Claude Code that give your agents a line-up of specialized roles, loops with real stop
conditions, ticket work in parallel waves, and reports on how you actually work. *The model is the
horse; the harness is the saddle.*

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
├─ THE LOOPS ────  six convergence loops, each with a rubric, an independent
│                  verifier, and a stop condition — including one that improves
│                  your skills with a blind A/B eval, and one that improves
│                  the way YOU drive the agent
├─ THE WAVES ────  develop-spec: a folder of tickets is a dependency graph.
│                  Plan once, then up to two tickets in flight, each through the
│                  full loop in its own git worktree; a merge starts its dependents
├─ THE REPORTS ──  growth-edge cards from your own transcripts ("this prompt keeps
│                  recurring → make it a skill"), a weekly panel, a coach note,
│                  gate statistics — local files, zero tokens, nothing leaves your machine
├─ THE EVALS ────  a verifier-vs-self-critique A/B benchmark (scaffold published,
│                  honest about what's measured and what isn't), a Jev router eval,
│                  skill-loop A/B rounds
└─ THE GUARDS ───  four write-time guards + a project gate that sends the agent
                   back on a failing tree, quota watch with economy mode
```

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

Loop 6 proposes and never applies. Details and recorded runs: [docs/loops.md](docs/loops.md). Ticket waves
(`develop-spec`), the reports, the evals and where it runs today: [docs/overview.md](docs/overview.md).

## Which plugin do I need?

| Plugin | Job |
|---|---|
| `harness-audit` | Audit against four pillars, **executable rubric** (every row a command), stack-tailored plan, the model line-up tools |
| `harness-loops` | The six loops, the critic/scorer agents, the global `develop-phase` loop, `develop-spec` waves, Jev, the Pi mission router |
| `harness-guards` | Write-time guards, the project gate, telemetry, `/dashboard-harness`, `harness-panel`, `/session-review` |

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

`harness-guards` installs four guards that run on every session:

| Hook | What it blocks |
|---|---|
| `destructive-guard` | `rm -rf` against root/home, `git checkout --force`, `git clean -fdx`, `git reset --hard origin/*`, writes to block devices |
| `secret-scan` | Writing files that contain credential patterns (`sk-…`, `ghp_…`, `AKIA…`, PEM private keys, Slack tokens) |
| `block-no-verify` | `git commit/push --no-verify` — the pre-commit gate cannot be silently bypassed |
| `unverified-guard` | `git commit` and `git push` after the last develop-phase or develop-spec run for this checkout ended NO VERIFICADA; `HARNESS_ALLOW_UNVERIFIED=1` in front of the command commits on purpose |
| `repeat-tool-guard` | Nothing — it is advisory. After 3, 5 and 8 consecutive identical tool calls it reminds the model to re-read the last result and change approach; a human prompt resets the count |

Nine more hooks (six with `harness-guards`, three with `harness-loops`). Only `project-gate` can hold a turn; the rest block nothing:

| Hook | Event | What it does |
|---|---|---|
| `loop-telemetry` | `SubagentStop`, `Stop` | Appends one ndjson line per agent boundary for `/dashboard-harness`. Local file, never sent anywhere |
| `weekly-review` | `SessionStart` | Once a week, rebuilds the local `harness-panel` page and invites you to open it. Calls no model unless you set `"coach": true` in `~/.claude/harness-weekly.json`; `"enabled": false` silences it |
| `quota-watch` | `SessionStart` | **Silent unless you name a quota snapshot** (`quotaFile` in `~/.claude/harness-weekly.json`). Says when the weekly quota runs ahead of the week and has the session propose economy mode; switches nothing itself |
| `project-gate` | `Stop` | Runs the project's own gate (`.claude/verify.sh`, else the `preflight` script) when the tree changed. On red the agent is sent back, once per reply, only where the gate has been green before. No gate, nothing runs |
| `baseline-check` | `SessionStart` | Says when the project's harness baseline is behind and offers `/harness-guards:catch-up`. Keeps a copy of the baseline in `~/.claude/harness-baseline/` (and the Pi extension, when Pi is installed) |
| `ci-watch` | `SessionStart`, `PostToolUse` | Reads `gh run list` for `main` of the repo `origin` names and says one line when it is red; logs each run to `~/.claude/ci-log.ndjson`. After a `git push` it notes the sha, without calling `gh`. No `gh`, no notice |
| `prompt-router` | `UserPromptSubmit` | **Off unless a TypeSafe key is present.** Suggests which installed skill and which subagent tier fit the prompt, in one advisory line. Sends the first 1500 chars of the prompt — see [§Jev](plugins/harness-loops/README.md#jev--the-optional-system-one-classifier) |
| `jev-nudge` | `SessionStart` | While no key is present, says once a day that Jev is off and names `bin/jev-setup`. Silent with a key |
| `sync-workflows` | `SessionStart` | Keeps a copy of the global `develop-phase` loop in `~/.claude/harness/`, and in `.claude/harness/` (git-ignored) of each project that has a wrapper. Writes nothing else; says one line when a project's develop-phase is a fork or an older wrapper |

### Other agents (skills only)

```bash
./install.sh --target claude-skill | cursor | kilo | antigravity | opencode
```

Loops also port to OpenCode and Kilo Code, with the honest losses listed in
[docs/compatibility.md](docs/compatibility.md). The guards and dashboard are Claude Code only.

## Read more

- [docs/overview.md](docs/overview.md) — waves, reports, evals, where it runs today, repo layout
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