<h1 align="center">harness-audit</h1>

<p align="center"><b>The harness around your coding agents: a reviewer that did not write the code, a gate that decides by exit code, and a weekly panel that shows whether any of it helps.</b></p>

<p align="center">
  <img src="https://img.shields.io/badge/Claude%20Code-3%20plugins-047857" alt="Claude Code, three plugins">
  <img src="https://img.shields.io/badge/Pi-loops%20%2B%20waves-047857" alt="Pi: loops and waves">
  <img src="https://img.shields.io/badge/panel-local%20%C2%B7%20zero%20tokens-14201a" alt="Panel: local, zero tokens">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
</p>

<p align="center"><b>English</b> · <a href="README.fr.md">Français</a> · <a href="README.es.md">Español</a> · <a href="#install">Install</a> · <a href="docs/loops.md">Loops</a> · <a href="WHITEPAPER.md">Whitepaper</a></p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/img/panel.en.dark.png">
    <img src="docs/img/panel.en.light.png" alt="The weekly harness panel: tickets delivered, failures the gate caught, missions green in CI, cost per verified ticket, missions per week, why tickets get blocked, and three things to change this week" width="900">
  </picture>
</p>
<p align="center"><sub>The panel, drawn from example data. Yours is built from the transcripts already on your machine, and never leaves it.</sub></p>

## The problem

You ask your agent for a feature. It builds it, wrong. It apologizes and rebuilds, and now something that worked is broken. Tomorrow's session remembers none of it. That is a feedback problem, not a model problem:

| What your agent gets today | What this harness gives it |
|---|---|
| It reviews its own work | A reviewer from **another model family**, who sees the diff and the rubric, never the implementer's reasoning |
| "Good enough" is a feeling | A rubric where every row is a command: exit 0, or not done |
| Nothing says "stop" | Five rounds at most, then the human decides |
| One feature at a time, babysat | A folder of tickets, worked **in waves**, each ticket in its own git worktree |
| No idea whether it helps | A **weekly panel**: what the gate caught, what each ticket cost, what to change in how you work |

## How one ticket goes through the loop

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/img/loop.en.dark.png">
    <img src="docs/img/loop.en.light.png" alt="develop-phase: scout, analyst, implementer, two reviewers from another model family, preflight, commit; a rejection or a red gate sends the ticket back to the implementer, five rounds at most" width="900">
  </picture>
</p>

A run that the reviewers approve but whose preflight skipped a check ends **NO VERIFICADA** and commits nothing, and `unverified-guard` refuses a hand commit of that work. Every loop, its stop condition and the run that backs it: [docs/loops.md](docs/loops.md).

**A lighter path.** `claude-min` starts Claude Code with a short prompt, four tools and the guards. `--review` adds a reviewer in a fresh context and one round of fixes, `--review-only` runs that reviewer alone on the change in your tree, and `develop-spec-min.js` works a ticket folder in waves with it, without the Workflow runtime: [docs/claude-min.md](docs/claude-min.md).

## The weekly panel

`harness-panel` reads the Claude Code transcripts, the gate log and the CI log on your machine, and writes one page. It counts, costs zero tokens and makes no network request. Once a week `weekly-review` rebuilds it and invites you to open it.

- **Is the harness helping?** Tickets delivered and blocked, failures the gate caught before the turn ended, missions whose commit passed CI, cost per verified ticket, each with its 8-week trend.
- **Where does it get stuck?** Why tickets get blocked (harness plumbing or real review), how parallel your waves are, your weekly quota against the week.
- **What should you change?** Cards with the rule or command to paste: a prompt you keep typing, a skill you keep correcting, a habit that costs you turns. With `"coach": true`, one agent a week writes them from your sessions.

`harness-panel --lang en|es|fr --open`. Details in [plugins/harness-guards/README.md](plugins/harness-guards/README.md).

## Which plugin do I need?

| Plugin | Job |
|---|---|
| `harness-audit` | Audit a repo against four pillars, write an **executable rubric** (every row a command) and a stack-tailored plan; the model line-up tools |
| `harness-loops` | The six loops, the critic and scorer agents, `develop-phase` for one feature, `develop-spec` for a folder of tickets, the Pi mission router |
| `harness-guards` | Guards on every session, the project gate, CI watch, telemetry, `harness-panel`, `/session-review`, `/review-only` |

## The six loops

| Your situation | Loop | Command | Stops when |
|---|---|---|---|
| "Every commit verified, no babysitting" | 1 · Stateless | smoke tests + `wip-green` | tests green |
| "My skills should improve weekly, with proof" | 2 · Learning | `/skill-loop <skill>` | A/B gain ≤ +1 for 2 rounds (max 4) |
| "Four specialist reviewers on this draft/PR" | 3 · Multi-agent review | `/orchestrate <paths>` | no new blocker/major (max 3) |
| "Deep audit of the whole app" | 4 · Verification | `/review-loop` · `develop-phase` per feature | score ≥ 90 ∧ 0 blockers (max 5) |
| "Improve the *process* that builds the product" | 5 · Workflow improvement | `/iterate <task>` | score ≥ 90 ∧ optimizer out of ideas (max 5) |
| "Improve how *I* drive the agent" | 6 · Operator | `/session-review` | single pass; re-run weekly |

Each row is backed by at least one recorded run. Waves, reports, evals and where it runs today: [docs/overview.md](docs/overview.md).

## Install

### Claude Code plugins

```
/plugin marketplace add andrami-pro/harness-audit
/plugin install harness-audit@harness-audit     # diagnose
/plugin install harness-loops@harness-audit     # build
/plugin install harness-guards@harness-audit    # protect and observe
```

`harness-guards` installs six guards that run on every session:

| Hook | What it blocks |
|---|---|
| `destructive-guard` | `rm -rf` against root/home, `git checkout --force`, `git clean -fdx`, `git reset --hard origin/*`, writes to block devices |
| `secret-scan` | Writing files that contain credential patterns (`sk-…`, `ghp_…`, `AKIA…`, PEM private keys, Slack tokens) |
| `secret-file-guard` | Any tool call that names a file listed as secret in `~/.claude/secret-files` or the project's `.claude/secret-files` |
| `block-no-verify` | `git commit/push --no-verify` — the pre-commit gate cannot be silently bypassed |
| `unverified-guard` | `git commit` and `git push` after the last develop-phase or develop-spec run for this checkout ended NO VERIFICADA; `HARNESS_ALLOW_UNVERIFIED=1` in front of the command commits on purpose |
| `repeat-tool-guard` | Nothing — it is advisory. After 3, 5 and 8 consecutive identical tool calls it reminds the model to re-read the last result and change approach; a human prompt resets the count |

Ten more hooks (seven with `harness-guards`, three with `harness-loops`). Only `project-gate` can hold a turn; the rest block nothing:

| Hook | Event | What it does |
|---|---|---|
| `loop-telemetry` | `SubagentStop`, `Stop` | Appends one ndjson line per agent boundary for `/dashboard-harness`. Local file, never sent anywhere |
| `weekly-review` | `SessionStart` | Once a week, rebuilds the local `harness-panel` page and invites you to open it. Calls no model unless you set `"coach": true` in `~/.claude/harness-weekly.json`; `"enabled": false` silences it |
| `quota-watch` | `SessionStart` | **Silent unless you name a quota snapshot** (`quotaFile` in `~/.claude/harness-weekly.json`). Says when the weekly quota runs ahead of the week and has the session propose economy mode; switches nothing itself |
| `project-gate` | `Stop` | Runs the project's own gate (`.claude/verify.sh`, else the `preflight` script) when the tree changed. On red the agent is sent back, once per reply, only where the gate has been green before. No gate, nothing runs |
| `baseline-check` | `SessionStart` | Says when the project's harness baseline is behind and offers `/harness-guards:catch-up`. Keeps a copy of the baseline in `~/.claude/harness-baseline/` (and the Pi extension, when Pi is installed) |
| `ci-watch` | `SessionStart`, `PostToolUse` | Reads `gh run list` for `main` of the repo `origin` names and says one line when it is red; logs each run to `~/.claude/ci-log.ndjson`. After a `git push` it notes the sha, without calling `gh`. No `gh`, no notice |
| `git-sync` | `SessionStart`, `SessionEnd` | **Inert until `git-sync install`.** Then your unsaved work goes to a `backup/<host>/<branch>` branch on GitHub at each session end, every 15 minutes and at shutdown, without touching your branch; secrets and public repos stay out. At session start it names the `claude/*` branches a cloud session left; `/harness-guards:integrate` brings one in: [docs/git-sync.md](docs/git-sync.md) |
| `prompt-router` | `UserPromptSubmit` | **Off unless a TypeSafe key is present.** Suggests which installed skill and which subagent tier fit the prompt, in one advisory line. Sends the first 1500 chars of the prompt — see [§Jev](plugins/harness-loops/README.md#jev--the-optional-system-one-classifier) |
| `jev-nudge` | `SessionStart` | While no key is present, says once a day that Jev is off and names `bin/jev-setup`. Silent with a key |
| `sync-workflows` | `SessionStart` | Keeps a copy of the global `develop-phase` loop in `~/.claude/harness/`, and in `.claude/harness/` (git-ignored) of each project that has a wrapper. Writes nothing else; says one line when a project's develop-phase is a fork or an older wrapper |

`/harness-guards:catch-up` also sets up the deploy: `.claude/deploy.sh`, run by CI after the gate on push to `main` only, whether the project lives on Cloudflare, Vercel, Netlify, Fly or a server of yours: [docs/deploy.md](docs/deploy.md).

### Pi: all loops, waves and mission routing

```bash
pi install npm:pi-subagents
./install.sh --target pi           # loop prompts and critics into this project's .pi/
./install.sh --target pi --lineup  # same, plus each agent's model pinned from your line-up
cp plugins/harness-loops/pi/jev-router.ts ~/.pi/agent/extensions/
```

The mission router proposes a path and a model for each task; nothing switches until you approve.

### Other agents (skills only)

```bash
./install.sh --target claude | claude-user | cursor | kilo | antigravity
./install.sh --target opencode | kilo-loops   # the loops, ported
```

What each port loses is listed in [docs/compatibility.md](docs/compatibility.md). Guards and panel are Claude Code only.

## What is measured, and what is not

- **Reviewer A/B:** sonnet and fable as reviewers caught 24 of 24 bugs on 15 labelled diffs, with no false alarm. The diffs are short; a difference may only show on large changes.
- **Verifier against self-critique:** the scaffold is published ([benchmarks/](benchmarks/README.md)); the often-cited 62% → 89% stays directional until a run at K ≥ 30 exists.
- **claude-min against the full loop:** on six tickets of one project, a blind judge gave `claude-min --review` 88-89, against 82 for develop-phase on small tickets and 76 for plain Claude on large ones. About $2.90 per small ticket and $5.50 per large one, where plain Claude cost $3.00. Six tickets is a signal, not a benchmark.
- **The panel** says what the harness did and how you worked. It does not compare against a session without the harness.

## Read more

[docs/whats-new.md](docs/whats-new.md) · [docs/loops.md](docs/loops.md) · [docs/claude-min.md](docs/claude-min.md) · [docs/overview.md](docs/overview.md) · [docs/lineup-advisor.md](docs/lineup-advisor.md) · [WHITEPAPER.md](WHITEPAPER.md) · articles in [Spanish](https://andrami.pro/blog/auditoria-de-arnes-ia) and [French](https://andrami.pro/fr/blog/audit-harnais-ia)

Issues and PRs welcome, above all an independent run of the verifier benchmark. The README pictures are rebuilt with `node scripts/readme-figures.js`.
By **Andrés Ramírez · andrami**, https://andrami.pro · [MIT License](LICENSE).
