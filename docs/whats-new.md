# What's new

Every change to the harness that an operator can notice, newest first. Each entry says what it does,
not how it is built. Minor internal fixes live in the commits; they make the list only when they
change behavior.

## 2026-12-22 · Claude models are named by alias, so a new version needs no edit (audit 3.2.2, guards 1.12.1, loops 1.13.1)

- **The line-up takes `opus`, `sonnet`, `fable`, `haiku` and `mythos`.** An alias counts as the same family as its
  full ids, so an `opus` implementer with a `claude-opus-5-6` reviewer is refused, and an alias no longer brings the
  unknown-model warning. The dashboard reports drift for an alias only when the role ran on another family.
- **The defaults are aliases.** `develop-spec-min.js` works with `opus` unless `--model` says otherwise, and
  `claude-min --review` falls back to `opus` when the line-up names no reviewer. The line-up the audit skill proposes
  is written with aliases too.
- **Prices for Opus 5.6 and Sonnet 5.6** in `loop-stats`. Sonnet 5 stays at $2 / $10: the announced increase was
  cancelled, so its use since September is no longer overpriced.

## 2026-12-19 · git-sync can leave a repository out, and says when a branch fell behind (guards 1.12.0)

- **`exclude=PATH`** in the git-sync config keeps a repository, and its worktrees, out of every backup. For a
  repository whose host would build each backup branch until a dashboard setting stops it. See [git-sync.md](git-sync.md).
- **A branch that fell behind is announced.** When a pull request merges on GitHub, or a cloud session pushes to the
  real branch, the session-start notice and the desktop notification name the local branch that lacks those commits:
  `origin/main (3 commit(s) your main does not have)`. Nothing is pulled for you. It covers a repository a backup run
  found private and any this computer has pushed to, one left out with `exclude=` included.

## 2026-12-19 · `/review-only` (guards 1.11.0)

- **`/review-only`** runs `claude-min --review-only` from a normal session, Claude Code on the phone included: a
  reviewer in a fresh context checks the change in the working tree and the command reports its verdict without
  fixing anything. In this repository it is also under `.claude/commands/`, so cloud sessions have it without the
  plugin.

## 2026-12-19 · Unsaved work reaches GitHub on its own, and every project deploys from main (guards 1.11.0, baseline 2026.12.19)

- **`git-sync`** backs up the work that is only on your computer (unpushed commits, uncommitted changes, new files) to
  a `backup/<host>/<branch>` branch, at each session end, every 15 minutes and at shutdown (30 s at most). Your branch,
  index and files are never touched; secrets, big files and public repositories stay out. Inert until
  `git-sync install`. See [git-sync.md](git-sync.md).
- **Cloud branches are announced.** At session start the `git-sync` hook names the `claude/*` branches a cloud session
  left, and never merges them. **`/harness-guards:integrate`** brings one in: worktree, gate, `claude-min
  --review-only`, then a fast-forward.
- **Deploy on push to `main`, any host.** catch-up step 5 gives each project a `.claude/deploy.sh`, run by CI after the
  gate on push to `main` only; `deploy-detect.js` finds Cloudflare, Vercel, Netlify, Fly or a server, the secrets, and
  what would build a backup branch. The baseline moves to 2026.12.19, so every project hears of it. See
  [deploy.md](deploy.md).

## 2026-12-18 · claude-min, an independent reviewer and light waves (guards 1.10.0, loops 1.13.0)

- **`claude-min`** starts Claude Code light: a short prompt, four tools, the guards. `--review` adds a reviewer in a
  fresh context and one round of fixes; `--review-only` runs the reviewer alone.
- **`develop-spec-min.js`** works a ticket folder in waves with `claude-min --review`, without the Workflow runtime.
  Merge conflicts are resolved in the ticket's worktree.
- **`secret-file-guard`** blocks any tool call that names a file listed in `~/.claude/secret-files` or the project's
  `.claude/secret-files`.
- Blind-judged on scrap-ui: 88-89 points against 82 for develop-phase on small tickets and 76 for plain Claude on large
  ones.

## 2026-12-16 · The panel becomes a dashboard, in three languages (guards 1.9.0)

The panel was a list of numbers. It is now a dashboard in the colours of andrami.pro, light or dark with the system.

- **Four figures with their 8-week trend**: tickets delivered, failures the gate caught, approved missions green in CI,
  cost per verified ticket. Under them, missions per week, why tickets get blocked, how parallel the waves are, which
  skills you use, the weekly quota and how you work.
- **What to change this week**: cards with the rule or command to paste. The coach's notes come first; then what can
  be counted with no model: a prompt you typed at least three times in two sessions (`--with-prompts` quotes it), and
  a skill followed by a correction after at least 8% of its uses. Turns written by a client (compaction summaries,
  injected instruction blocks, `claude -p` jobs) are not prompts you typed and are not counted.
- **French**: `--lang fr`, and `"lang": "fr"` in `~/.claude/harness-weekly.json`.
- **The README pictures are this page**, drawn from example data by `node scripts/readme-figures.js`.

## 2026-12-09 · catch-up puts CI on the VPS runner with the same gate (baseline 2026.12.09, guards 1.8.0)

The baseline moves to 2026.12.09, so every project is told it is behind at its next session start.
`/harness-guards:catch-up` now applies what odysseus went through in December:

- **One workflow, at least the same gate.** CI runs the Stop hook's gate, plus the full suite if the gate skips it for
  speed, only on push to `main` and on pull requests.
- **On the VPS runner.** With a runner it uses `runs-on: [self-hosted, vps]` and no `sudo`. Without one, it still
  proposes it (never `ubuntu-latest`) and tells the operator the root command that installs it, never running it.
- **Inherited workflows** from an upstream are listed and proposed as manual or removed, so a push launches at most
  3 workflows.
- **A gate that fails, never warns**, when a tool is missing, and a worktree setup for missions.

## 2026-12-09 · No commit or push after a mission that was not verified (guards 1.7.0)

Since loops 1.12.1 a run whose reviews approved but whose preflight skipped or failed a check says `NO VERIFICADA`
and commits nothing. The main conversation could still commit and push that work by hand, and in elsa-agents it did,
4 times out of 4.

- **`unverified-guard`** (PreToolUse, Bash) denies `git commit` while the last develop-phase or develop-spec run for
  this checkout ended not verified and is newer than `HEAD`, and `git push` while an unpushed commit is newer than that
  run. The message names the skipped check.
- **Which run counts:** a develop-phase run from a session in this checkout, or a develop-spec ticket worked in it
  (also when a project wrapper recorded the waves as develop-phase). A run in another worktree of the same repo does
  not block this one. A later verified run, or a landed ticket, lifts the block; a rejected run changes nothing.
  A retry still in progress (started in the last 12 hours) commits its own work. The
  folder judged is the command's own: `cd <dir> && git commit` and `git -C "<dir>"` count as `<dir>`.
- **On purpose:** `HARNESS_ALLOW_UNVERIFIED=1` in front of the command (or in the environment). It reads only local
  files: no network, no tokens. Pi has no hook layer; its runner already exits 1 on a not-verified run.

## 2026-12-09 · The CI result comes back to the session (guards 1.6.0)

Nothing in the harness read CI after a push: a red `main` went unnoticed until someone opened GitHub.

- **`ci-watch`** (SessionStart) reads `gh run list` for `main` of the repo your `origin` remote names (always with
  `-R`, so a fork never answers for its upstream) and says one line when the latest verdict of any workflow is red:
  «CI rojo en main: <workflow> en <sha>, desde <fecha>». A green workflow on the same push does not hide a red one.
  Green, no `gh`, or `gh` failing: nothing.
- **`~/.claude/ci-log.ndjson`** gets one line per run, `{ts, repo, branch, sha, workflow, conclusion, minutes}`,
  never twice (a rerun that turns a run green adds its own line). The panel reads it, so its CI figures stop saying "no data".
- **After a `git push`** (PostToolUse) the sha is noted in `~/.claude/ci-pending.ndjson` for the next session; that
  hook makes no network call.

## 2026-12-09 · Approved but not verified says NO VERIFICADA, never "approved" (loops 1.12.1)

A develop-phase run whose reviews approved but whose preflight skipped a check already made no commit and ended
`continue`, yet its summary read "Code and spec reviews approved … preflight NOT VERIFIED (2 skipped)". The main
conversation read "approved" and committed and pushed it anyway, 4 times out of 4 in elsa-agents.

- **`verification` in the result.** `verified` on a clean pass, `not-verified` when the reviews approved but the
  preflight skipped or failed or ui-check did not pass, `null` when the reviews did not approve. The evidence carries
  the same line. `approved` and `handoff.status` (`continue`) keep their meaning.
- **The summary opens with `NO VERIFICADA —`** and names the skipped checks (or the failed check, or the ui-check
  state). The word "approved" is not in it.
- **Waves.** A not-verified ticket was already blocked and never merged; its reason and its blocked line now open with
  the same `NO VERIFICADA —` summary. Same on Pi (`develop-phase-pi.js`, `develop-spec-pi.js`).

## 2026-12-08 · The panel shows what each ticket cost and whether its commit passed CI (guards 1.5.0)

The check-up of 2026-12-06 found the panel blind to missions. They run in worktrees, which Claude Code files under
another folder, so the panel said "no workflow runs". It also had no price for Opus 5.5, Fable 5.2 or Sonnet 5.5 and
showed `n/a`. The A/B between the full harness and plain Opus needs one number above all: what a delivered ticket
costs.

- **Prices for the current models.** `loop-stats` prices Opus 5.5, Fable 5.2, Fable 5.1, Sonnet 5.5 and Haiku 5.5,
  each with its own cache-read rate. The 5.x models read cache at 0.025x to 0.05x of input, not 0.1x.
- **Worktrees count.** `loop-stats --project` and `--all` read `<project>--claude-worktrees-*` as part of the project.
- **Three new blocks on the panel.** *Missions*: tickets a loop worked, approved, approved with every check run, and
  green in CI. *Cost per ticket*: spend per approved, verified and CI-green ticket, the share that went into second
  and later rounds, and the split by project. *CI by repository*: days with main red and minutes, from
  `~/.claude/ci-log.ndjson`. `--ci-billing` adds this month's Actions minutes from `gh`.
- **The headline figure** is the share of approved missions whose commit passed CI. It shows "no data" until ci-watch
  (ticket 03) starts writing the CI log. It never guesses.

A waves run lists every ticket in its folder, including those finished in earlier runs. A ticket counts only in the
run where a seat worked on it, so it is never counted twice.

## 2026-12-01 · A ticket can ask for its own reviewer, and every seat takes an effort (loops 1.12.0)

Kandelio went into economy mode mid-sprint (reviewer on sonnet, implementer at medium effort) while six of its
tickets build the multi-tenant isolation, RLS and OAuth that guard lawyers' data. A run had one line-up for every
ticket, so the choice was paying for a strong reviewer everywhere or accepting a weaker one on the tickets where a
miss leaks client data.

- **`Models:` in a ticket.** A line such as `Models: reviewer=opus` in a ticket file overrides the run's line-up for
  that ticket only (seats: scout, analyst, implementer, reviewer, spec, preflight, commit). The rest of the run keeps
  its own models.
- **`efforts` in the config.** `{ scout: 'high', analyst: 'high', implementer: 'medium', reviewer: 'xhigh', … }` sets
  each seat's reasoning effort. It is merged over `economy`'s implementer=medium; without it nothing changes.

Made from the Kandelio session of 2026-12-01 (see `docs/harness-dev/from-projects/2026-12-01-kandelio-ticket-models.md`).

## 2026-11-29 · The wrapper template no longer turns a project's lint red (audit 3.2.1, loops 1.11.3)

The skill folder is copied whole into a project for Pi, Cursor and Antigravity (`.pi/skills/`, `.cursor/skills/`,
`.agents/skills/`), and it carried the develop-phase wrapper template as a `.js` full of `__PLACEHOLDERS__`. A project
whose linter reads those folders went red for a file it never wrote (Kandelio's eslint, which blocked a commit). The
template is `develop-phase-wrapper.js.tpl` now, and reinstalling the skill removes the old `.js` copy.

## 2026-11-29 · A resumed waves run leaves landed tickets alone (loops 1.11.2)

Resuming a `develop-spec` run used to start again a ticket that had already merged: nothing to change, no commit, and
it was committed as `blocked` over its own `done` (three tickets on mtc-platform, fixed by hand). Now a ticket whose
file says `done` is not reopened, its dependents go on, the brief lists it under "Already landed before this run",
and the seat that marks a ticket `blocked` never overwrites a `done`. Pi was not affected: it reads the ticket files
on disk at every start.

## 2026-11-26 · The baseline ships in the plugin (guards 1.4.0)

The gate that stops a turn on a failing tree, the "this project is behind" notice and the command that brings a
project up to date were hand-installed files outside any plugin. They are part of `harness-guards` now and update
with it.

- **`project-gate`** (Stop) and **`baseline-check`** (SessionStart) replace `~/.claude/hooks/verify-on-stop.sh` and
  `baseline-check.sh`. Same behaviour, same log, same "has it ever been green here" memory.
- **`/harness-guards:catch-up`** replaces `/arnes-al-dia`.
- **Nothing runs twice.** While the old hooks are still registered in `~/.claude/settings.json`, the plugin's stay
  silent and the session says, once a day, that they can be removed.
- **Pi**: the extension is copied to `~/.pi/agent/extensions/` by the same hook, and runs the same two scripts.
- `baseline/install.sh` is gone: there is nothing left to copy by hand.

## 2026-11-26 · ui-check on path-routed apps (loops 1.11.1)

A screen that does not open is tried once more in a fresh tab, whatever the reason. 1.11.0 retried only a navigation
that never started; a Vite + React Router app showed the other half: pages that load and never render, 4 of 18,
different ones each run. All 18 pass now. On Astro 7, `astro dev` goes to the background when it detects an agent:
write `ASTRO_DEV_BACKGROUND=1 astro dev --ignore-lock --port {port}` in `serve`.

## 2026-11-26 · The loop fixes of this week, on Pi (loops 1.11.0)

`develop-phase-pi.js` and `develop-spec-pi.js` now behave like the Claude loops where it cost tickets:

- **A dead implementer is retried once**, and **a failed preflight goes back to the implementer** with its output.
- **One preflight before any ticket**, in the first fresh worktree. Red, or with an undeclared skip, the run stops
  and every ticket is still `ready-for-agent`. `--no-baseline-preflight` turns it off.
- **A ticket that never started leaves nothing behind**: no worktree, no branch, no `blocked` commit.
- **One attempt at a merge conflict.** A seat resolves it in the ticket's worktree; code checks the markers, runs
  the preflight and commits. The brief names the ticket: no review saw that resolution.
- **The plan says how parallel it is**, and one seat says which `Blocked by:` look avoidable
  (`--no-dependency-review` skips it).
- **An `--integrate` that is not a merge command is refused** before the plan.
- **Not verified live**: proven with stub seats only, not yet in a real Pi run. Economy mode stays Claude-only.

**ui-check on a multi-page app.** A page that stops loading is tried once more in a fresh tab. Found turning
ui-check on in a Nuxt project: 6 of 18 screens came back NOT VERIFIED, and all 18 pass now. A dev server that is
already running in the same folder needs `NUXT_IGNORE_LOCK=1` in `serve`.

## 2026-11-26 · A warning when the quota runs ahead of the week, and economy mode (guards 1.3.0, loops 1.10.0)

- **The warning.** Name a snapshot of your weekly quota and `quota-watch` compares what you used with how much of
  the week has passed. More than 10 points ahead, it says so at session start and the session proposes economy
  mode. It never switches anything itself.
- **Economy mode.** Until the week resets, the loops run their reviewers on sonnet and the implementer at medium
  effort. It ends by itself. On a 15-diff corpus sonnet and fable caught the same bugs as reviewers, which is why
  the reviewer is the seat that moves.

## 2026-11-26 · The panel invites you, and a coach writes on it (harness-guards 1.2.0)

**The first dashboard shipped in 2.7 and was not opened once in two months.** Nothing ever said it was there.

- **A weekly invitation.** Once a week, at session start, the panel is rebuilt and you get one line with a link.
  No model, no network. `"enabled": false` in `~/.claude/harness-weekly.json` silences it.
- **Coach notes, off by default.** With `"coach": true`, one background agent a week reads the moments you pushed
  back and writes three to six observations about how you work, each with the rule to paste. Counting cannot do
  this part; it costs one Sonnet agent on about 5k tokens of evidence.
- **It remembers.** A rule whose text is in your `CLAUDE.md` is marked Applied, and the next edition reports what
  happened to the thing it was about.

## 2026-11-26 · One page that answers "is it helping?" (harness-guards 1.1.0)

**The dashboard counted everything and was hard to read.** `harness-panel` is one page for one question: what the
gate caught, how many waves tickets landed and why the others were blocked, how parallel the plans are, how you
prompt, what you use and what you never ran, and one proposal for the week. It counts and never quotes a prompt,
costs no tokens, and makes no network request unless you ask for web fonts. `--quota-file` adds your weekly quota
against the days left.

## 2026-11-26 · The plan says how parallel it is, and questions its dependencies (harness-loops 1.9.0)

**Two waves in three held a single ticket.** In the first 26 plans, 50 of 78 waves had one ticket and 86 of 116
tickets waited on another. develop-spec only schedules what each ticket's `Blocked by:` declares, and no plan said
how serial the result was.

- **The shape, before you approve.** Tickets per wave, the longest chain, and whether migrations or `maxParallel`
  are what keep it serial.
- **A dependency review on the plan run.** One seat reads the tickets and marks each `Blocked by:` needed or
  avoidable, with the seam to write in both tickets, and the plan shows the waves you would get without the
  avoidable ones. It never changes the real waves: you edit the tickets, or not.

## 2026-11-26 · Waves stop losing tickets to plumbing (harness-loops 1.8.0)

**Of 36 tickets blocked in six weeks of waves runs, about 30 were not blocked by their code.** Counted from the
results of 41 develop-spec runs on four projects: 11 on a preflight that was red or skipped checks in the worktree,
8 on setup, 6 on an implementer seat that died, 5 on a merge conflict. The reviewers stopped 8.

- **A red preflight goes back to the implementer.** After the reviews approve, a preflight that fails returns its
  output to the implementer, and the fix is reviewed again, inside `maxIter`. It used to end the ticket.
- **One preflight before any ticket.** develop-spec runs it once in the first fresh worktree. Red, or skipping a
  check you did not declare, stops the run before an implementer is paid for.
- **A dead implementer is retried once**, told to look at what the first attempt left.
- **One attempt at a merge conflict**, in the ticket's worktree, proved by the preflight. The brief says which
  tickets landed that way: no ticket review saw the resolution.
- **A ticket that never started leaves nothing behind.** No empty worktree, no branch, no `blocked` commit.
- **On Pi since loops 1.11.0** (see above).

**Sonnet or Fable as the reviewer: a tie on this corpus.** 15 labelled diffs (7 new: four subtle bugs, three safe
changes that look unsafe), each reviewed three times by each model with the same prompt. Both caught 24 of 24 bugs
with 0 false alarms in 21. The diffs are short and synthetic; a difference may only show on large real changes.

## 2026-11-26 · The harness starts counting what it catches; waves refuse a config that cannot work

**Nothing said whether the harness helps.** The Stop gate sent the agent back on a failing tree and kept no record.

- **The gate keeps a log.** Each run of a project's gate is one line on your machine: project, green or red, attempt,
  seconds. `node baseline/gate-stats.js` counts, per project, the turns the gate stopped on a failing tree and how
  many were fixed before the turn ended. Nothing leaves the machine.
- **The user-level baseline lives in this repository** (`baseline/`): the `/arnes-al-dia` command, the deny list, the
  SessionStart and Stop hooks, the Pi extension. `baseline/install.sh` copies them to `~/.claude` and `~/.pi`.
- **develop-spec checks the config before the plan** (harness-loops 1.7.1). An agent type the session cannot run, or
  an `integrate` that is a note and not a merge command, stops the run before any worktree exists. A
  `worktreeSetup` that copies `.env` is a warning. In a live run the first of these cost about 400k tokens.

## 2026-11-17 · 3.2 — the loop opens the interface in a real browser

**Unit tests never draw the screen, so a broken layout stayed green.** In Tama OS every test passed while the
project room's conversation was squeezed to 64 px and 12 buttons answered nothing (`PRD-006`).

- **ui-check.** One command opens the app in Chromium and checks rules that hold for any web app: nothing scrolls
  sideways, a conversation keeps room in its panel, text is not cut or printed over other text, controls stay in the
  window and do not hide each other, phone tap targets, accessibility (axe-core), console and network errors. With
  `interactions` on, it presses every button and reports the ones that answer nothing, change the screen without
  saying so, shove the layout, or show an error as loose red text. Destructive labels are never pressed.
- **In develop-phase, after every implementation** (`uiCheck: true` in the wrapper). A rule set to `block` sends the
  change back before any reviewer token; a `warn` rule reaches the code reviewer as evidence. A run that could not
  open the app is NOT VERIFIED, never a pass.
- **On Pi too.** `develop-phase-pi.js --ui-check` runs it in code after every implementation, with the same rules,
  and `develop-spec-pi.js` passes the flag to every ticket.
- **Every rule starts as a warning.** They were calibrated on one project (571 alarms → 9). Promote a rule once it
  stays quiet on yours.
- **Measured, then decided:** Bombadil saw none of these bugs with its defaults, and Jev, asked about screenshots,
  scored the squeezed room like a healthy screen. Both stay out of the per-change gate.
## 2026-11-12 · The advisor stops recommending models you do not pay for that way

The daily line-up report had stopped being usable: almost every suggestion was an OpenRouter or
Anthropic model, priced per token, when the harness runs on the OpenCode Go quota.

- **A paid-for quota is not billed twice.** `providers.opencode-go` is marked
  `billing: "subscription"` in `lineup-aliases.json`: the advisor no longer charges its per-token price
  in the score, so the Go models compete on quality instead of losing to whichever outsider is
  superficially cheaper. `prefer: 1.0` gives the Go side a one-standard-deviation margin, which is
  enough for roughly nine seats in ten while still letting a clearly better outsider win and say so.
- **The report says who it prefers and why**, from the same alias table, so the rule cannot drift from
  the ranking it explains. A suggestion from outside the quota is marked `fuera de la cuota`.
- **`--only opencode-go`** (or a comma list) writes a report closed to those providers, with no foreign
  candidates and no OpenRouter free-tier table, for when the operator wants the list without noise.
- **`critic` is no longer empty.** Its profile ranked only on the AA coding index, which the retired AA
  endpoint returns empty, so the seat had no candidate at all; it now falls back to LMArena coding.
- **`model-lineup.js advise` actually runs.** It loaded the advisor with `require`, which skipped the
  `require.main` guard, so the CLI printed nothing and exited 0 — silence that read as success. The
  extension path was unaffected.

## 2026-10-28 · 3.1 — confirmed mission routing (Pi) and a daily design line-up

**The operator no longer routes missions by hand on Pi.** Three changes, one design rule:
*everything is proposed, nothing is decided for you* (`PRD-005`).

- **Confirmed mission routing.** Type the task normally; the router classifies it (question,
  bounded development, complex development, design — in the same Jev call that already suggests
  skills and tiers, no extra API call) and shows the proposed path and line-up model before
  anything switches. Approve → the loop or model runs for that mission only, and one-shot chat
  routes restore your session model at the end. Decline → nothing happens, the prompt stays an
  ordinary chat. Escape, low confidence, no TUI, an explicit model ("con kimi-k3.1-pro"), a slash
  command, a short follow-up, or a loop seat all keep the routing off automatically.
- **develop-spec keeps its two human checkpoints.** With a ticket folder the router proposes the
  plan first; executing it needs one short confirmation and then the plan's own `--confirmed`
  dialog. Without tickets, complex work goes to the architect seat to produce the PRD/tickets —
  no waves run is invented.
- **The design seat has a daily candidate list.** `creativo` joined the line-up roles and the
  advisor ranks it from LMArena WebDev plus intelligence/coding evidence, under the same
  privacy (nothing that retains prompts sees code) and free-quota rules as every other seat.
- **The advisor is daily, not weekly**, and deterministic: rankings × price × data policy,
  computed in code with **zero LLM calls** and no background model probes. Its report is a
  suggestion only: nothing is applied except through `/line-up advise`.
- **Consent is enforced by tests, not by promise.** 20 mission fixtures in the repo's own gate
  prove every route, every bypass, model restore, and that a confirmed dispatch never re-runs
  the task in the main chat. Outcome: the wrong-provider incidents of late October 2027 can't
  recur by auto-routing.

Operated on Pi via `/mission` (status, off/on this session) and `/jev` (classifier status).
Later a wrong Anthropic credit state also blocks that provider from routing proposals until reset.

## 2026-10-27 · Credit-incident hardening (writer-route)

After a silent model switch spent Anthropic credit on a non-writing task: the writer-route
extension now **asks before switching models**, uses a strict detector (imperative + deliverable,
no loose infinitives), and blocks a provider whose last run died on a credit error until
`/writer-route reset`. Same rule as above: propose, never decide.

## 2026-10-14 · 3.0 — three plugins, one global loop, waves

- `harness-audit` split into **three plugins** in one marketplace: audit, loops, guards
  (independent semver, changesets).
- `develop-phase` is **one global script** called through a per-project wrapper; a fix lands
  once and reaches every project.
- **Spec axis + test-first + seams**: approval needs code review against the rubric *and* spec
  review against the task/PRD, side by side; the implementer works red before green.
- **develop-spec**: a folder of tickets (`Status:`, `Blocked by:`) worked in waves — two
  tickets at a time, each in its own git worktree, merged on approval, frontier recomputed
  per merge, migration-conflict rule enforced, final code+spec review of everything landed.
- **Pi port**: both loops run as plain Node scripts (`develop-phase-pi.js`, `develop-spec-pi.js`)
  with a tmux live view; every seat pinned to a non-Claude model from the line-up.

## 2026-10-10 · D25 — the line-up becomes a product

- One `model-lineup.json` resolves every harness's seat→model assignment at run time;
  **family independence** (reviewer ≠ implementer; judge/critic spec neither) enforced as a
  hard gate; **catalog + probe checks** ("listed" vs "actually answers").
- **`lineup-advise`**: rankings (Artificial Analysis, LMArena, SWE-bench, OpenRouter) × price ×
  data policy, per seat profile; suggestions never auto-apply — `/line-up advise` reads and
  applies, `/line-up probe` pings every model.

## Reading order for new operators

1. Root README → which plugin do you need.
2. `docs/loops.md` → what each loop does, the runs that back the table.
3. `plugins/harness-guards/README.md#watch-them-run--dashboard-harness` → what got run before you invite anyone in.
