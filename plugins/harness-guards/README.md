# harness-guards — protect and observe

Guards that run on every Claude Code session, and the two ways to see how those sessions actually went.
Everything here reads and writes your machine only. Paths like `scripts/…` are relative to this plugin's
folder.

```
/plugin marketplace add andrami-pro/harness-audit
/plugin install harness-guards@harness-audit
```

## The guards

| Hook | What it blocks |
|---|---|
| `destructive-guard` | `rm -rf` against root/home, `git checkout --force`, `git clean -fdx`, `git reset --hard origin/*`, writes to block devices |
| `secret-scan` | Writing files that contain credential patterns (`sk-…`, `ghp_…`, `AKIA…`, PEM private keys, Slack tokens) |
| `block-no-verify` | `git commit/push --no-verify` — the pre-commit gate cannot be silently bypassed |
| `repeat-tool-guard` | Nothing — it is advisory. After 3, 5 and 8 consecutive byte-identical tool calls (same tool, same canonical arguments) it injects an escalating reminder to re-read the last result and change approach or conclude; it never denies a call, and a human prompt resets the count |

The guards are deliberately conservative (short, high-precision pattern lists — when in doubt they allow). The repeat guard is advisory by design: a polling loop that repeats a call on purpose still gets the nudge, and the model decides. To disable them, uninstall this plugin.

`loop-telemetry` (`SubagentStop`, `Stop`) appends one ndjson line per agent boundary to
`~/.claude/loop-telemetry.ndjson` for the dashboard. It blocks nothing and sends nothing.

## The baseline — `project-gate`, `baseline-check`, `/harness-guards:catch-up`

What every project on the machine gets, whatever its stack:

- `project-gate` (`Stop`) runs the project's own gate, `.claude/verify.sh` or else the `preflight` script, when the
  tree changed since its last green run. On red the agent is sent back, once per reply and three times at most on
  the same tree, and only where the gate has been green before. Each run is a line in `~/.claude/gate-log.ndjson`;
  `node scripts/gate-stats.js` counts what it caught per project.
- `baseline-check` (`SessionStart`) says when a project's stamp (`.claude/harness-baseline`) is older than
  `baseline/VERSION` and offers `/harness-guards:catch-up`, which commits the deny rules of `baseline/deny.json`,
  gets the gate green once, audits the project's prompts and checks CI. It keeps a copy of the baseline in
  `~/.claude/harness-baseline/`, and of `pi/harness-baseline.ts` in `~/.pi/agent/extensions/` when Pi is installed.

The deny rules themselves are yours to register in `~/.claude/settings.json`; no hook edits that file.

## Watch them run — `/dashboard-harness`

`/dashboard-harness` is the observer the loops are watched through. It reads the transcripts Claude Code
already wrote on this machine and reports what they say — not just what they cost. It iterates on
nothing, costs zero tokens, edits nothing, and never leaves your machine.

```bash
/dashboard-harness                       # inside Claude Code — this project, last 30 days
/dashboard-harness --since 7d --open     # …and open the HTML report in a browser
/dashboard-harness --lang es             # the report's own words in es or fr; quotes stay verbatim
bin/loop-stats --project ~/code/my-app --since 30d --html   # or from any shell
```

What it audits, on top of the accounting that was always there:

| Block | What it answers |
|---|---|
| **Cards** | The recommendations. Rule-based, zero tokens; each carries its evidence, the field it came from, and what it does not prove |
| **Session-review lifecycle** | What Loop 6 last proposed, and whether the repo now contains it — a promoted rule is shown with the `AGENTS.md` line that proves it |
| **Session hygiene** | Bare continuations, interrupts, compactions, `/model` switches typed by hand — every proxy labelled as one |
| **Tools & failures** | Which tools ran, which failure kept coming back, and every call you refused with the reason you typed |
| **Guards & hooks** | Which guards actually fired, and which hooks merely ran |
| **Skills & commands** | Which of your installed skills were ever invoked, and which sat on the shelf |

Two properties make this a report rather than a horoscope. **A rule that finds no evidence prints
nothing** — the count of rules that stayed silent is printed instead of a reassuring card. And **no
card edits anything**: same contract `/session-review` has with `AGENTS.md`, for the same reason.

```bash
node scripts/loop-stats.js                        # the same report, from this plugin's folder
node scripts/loop-stats.js --project <path|slug>  # another project — a path works, symlinks and all
node scripts/loop-stats.js --root <dir>           # telemetry root (default: ~/.claude/projects)
node scripts/loop-stats.js --repo <path>          # read loop-runs/, LEARNINGS.md, AGENTS.md elsewhere
node scripts/loop-stats.js --since 7d             # window the report to the last N days
node scripts/loop-stats.js --top 20               # how many recurring prompts to surface (default 3)
node scripts/loop-stats.js --html [out] --open    # CRT report; no path = ~/.cache/harness-audit/
node scripts/loop-stats.js --all                  # every project on this machine, cost and cards
node scripts/loop-stats.js --lang en|es|fr        # report language (default: the shell's LANG)
node scripts/loop-stats.js --json [--brief]       # the aggregate; --brief drops the accounting
```

The HTML report defaults to your cache, not the repository: it quotes your prompts and your denial
reasons verbatim, and a file like that landing in `docs/` is one `git add -A` away from being public.

**Reading the `est.$` column (D17):** it is list price × **measured** tokens for that run — never a
multiplier, never a heuristic. A model absent from the price table renders `n/a` instead of a guess —
an invented price is worse than none in a dashboard whose whole claim is that it doesn't invent numbers.
Claude Sonnet 5 carries a dated introductory rate; a run priced during that window is footnoted
`priced at introductory rate` rather than silently re-priced at today's rate.

## Is it helping? — `harness-panel`

One page, built from files already on your machine, that you can read in a minute and show to someone else. It
counts and never quotes a prompt.

```bash
harness-panel --open                 # last 60 days; the page lands in ~/.cache/harness-audit/panel/
harness-panel --lang es --web-fonts  # Spanish labels; load the page's fonts from Google Fonts
harness-panel --quota-file <json>    # add the weekly quota card from a statusline snapshot
```

It shows what the gate caught, how many waves tickets landed and why the rest were blocked, how parallel your
plans are, how you prompt (bare "go on" turns, corrections, model switches), which skills you use, which harness
commands you never ran, and one proposal for the week. No tokens, no model, and no network unless you pass
`--web-fonts`. It does not compare against a session without the harness.

### The weekly invitation and the coach notes

`weekly-review` (`SessionStart`) rebuilds the panel once a week and invites you to open it, with a link. It calls
no model. `~/.claude/harness-weekly.json` configures it: `lang`, `webFonts`, `quotaFile`, `everyDays`, and
`"enabled": false` to silence it.

`"coach": true` adds the one part that costs tokens: once a week the session runs one background agent (Sonnet,
high effort) on `harness-panel --coach-brief`, about 5k tokens of evidence from your last eight days: the moments
you pushed back, how your sessions open, what you never used. It writes `~/.claude/harness-coach.json`: three to
six observations about how you work, each with the rule to paste. The panel shows them first, marks a rule
`Applied` once its text is in your `CLAUDE.md`, and the next edition says what happened after. The notes may
paraphrase your prompts; `harness-panel --no-coach` builds a page without them.

### The quota warning and economy mode

`quota-watch` (`SessionStart`) is silent until `quotaFile` in `~/.claude/harness-weekly.json` names a snapshot of
your weekly quota: `{ "at", "rate_limits": { "seven_day": { "used_percentage", "resets_at" } } }`, the shape Claude
Code hands a statusline. When usage is more than `quotaAhead` points (default 10) ahead of the share of the week
that has passed, it says so once a day and has the session propose **economy mode**. It switches nothing itself.

Economy mode is a note on disk that ends at the weekly reset. While it is on, each session passes `economy: true`
to the loops (harness-loops 1.10): Claude-tier reviewers on sonnet, the implementer at medium effort.
`node scripts/hooks/quota-watch.js --economy on|off|status` sets it by hand. `"quota": false` silences the hook.

### Did main pass CI? — `ci-watch`

`ci-watch` (`SessionStart`, fresh sessions only) runs `gh run list -R <owner/repo> --branch main`, with the repo
taken from the `origin` remote, so a fork never answers for its upstream. Each completed run goes once into
`~/.claude/ci-log.ndjson` as `{ts, repo, branch, sha, workflow, conclusion, minutes}`. A rerun with another result
gets its own line. The panel's CI figures read that file. When the latest verdict of any workflow on main is red,
the session opens with one line: «CI rojo en main: <workflow> en <sha>, desde <fecha>». After a `git push`
(`PostToolUse`) it notes the sha in `~/.claude/ci-pending.ndjson`, without calling `gh`. No `gh`, `gh` failing or a
remote that is not GitHub: silence.

## Loop 6 · Operator — `/session-review [--since 30d] [--top 20]`

The other loops improve the work. This one improves the person driving it — the loop the other five leave open.
It reads the transcripts Claude Code already writes on your disk, counts what recurs (free — a script, not
a context window), then spends **one** agent pass on the sampled top-N to say what the recurrence *means*.
It returns **growth-edge cards**: the prompt you keep retyping (→ a skill), the correction you keep issuing
(→ an `AGENTS.md` rule), the dispatch you keep doing by hand (→ a dispatch criterion). Its outputs are the
other loops' inputs. It **proposes and never applies** — you promote, same contract the reviewer has with
your `AGENTS.md`. Single pass; re-run it weekly.

**Nothing leaves your machine.** No upload, no account, no proxy — the analysis runs where the transcripts
already are. Your prompts are the rawest artifact you own; a dashboard is not worth trading them for.

*Recorded:* a real 30-day run over 27 sessions / 165 human prompts — 5 cards, each with a verbatim quote
and an event-deduplicated count. Two findings from that run are now rules of the command itself: prompts a
loop writes to its own subagents are **byte-identical** to human keystrokes in the transcript (filter them
by shape, or your top card is the harness admiring its reflection), and counts are **event** counts, not
record counts (the same message sent twice in eight seconds is one correction).
