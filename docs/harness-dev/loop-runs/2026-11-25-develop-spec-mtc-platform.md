# develop-spec on mtc-platform, live — 2026-11-25

The first waves run on a client project from Claude Code (loops 1.7.0): `mtc-platform`, a Nuxt 3 + Neon app, with six
tickets in `tickets/mapa-v2/` that port an approved prototype to the real app. Plan: waves `[01, 05, 06] → [02] →
[03, 04]`, `maxParallel: 2`. The session was opened in the project's **parent folder** (`MTC/`, not a git repo), and
develop-spec was called by name with the project config passed by hand in `args`, not through the project wrapper.

| run | outcome |
|---|---|
| 1 (plan) | Read seat OK. 6 tickets ready, no warnings, plan approved by the human |
| 2 | 0 landed, 3 blocked before any code, 3 waiting. ~400k subagent tokens, ~6 min |
| 3 | All six landed on `main`, 13:33 → 17:00 (01, 06, 02, then 05, 03, 04). One merge conflict resolved by the merge seat (05, same `~~` alias as 01 in `vitest.config.ts`) |

**What held.** The plan was right and the human approved it once, before any code. No seat worked around the
`Read(./.env)` deny rule: the worktree-setup seat stopped and said which rule blocked it. Nothing reported a false pass.

**What it found.**

- **A missing agent type is only found at the implementer seat.** The wrapper config asks for
  `agentTypes: { implementer: 'implementer', reviewer: 'reviewer' }`. The project defines both agents in
  `mtc-platform/.claude/agents/`, but Claude Code only loads `.claude/agents/` from the folder the session starts in
  (plus `~/.claude/agents/`), not from nested projects. Skills, by contrast, are discovered in nested folders. Ticket 01
  ran its scout and analyst, then threw `agent type 'implementer' not found`. The tokens before that throw were wasted.
  - Fix in the plugin: in the Read phase, check every `agentTypes` value against the available agents and block the
    run with one clear line before any worktree exists. Or fall back to `general-purpose` with a rule to read
    `.claude/agents/<role>.md` first.
  - Fix in project wrappers (harness-audit recommendation): use `general-purpose` plus "read `.claude/agents/<role>.md`
    first" in `implementerRules` / `reviewerCriteria`. The role is the same and does not depend on where the session
    opened.

- **The documented `worktreeSetup` pattern (`cp` of gitignored files) collides with secret deny rules.** The project
  denies `Read(./.env)`, as it should. `cp .env` into the worktree was denied for 05 and 06. The project preflight
  (`scripts/preflight.ts`) requires `.env` with `DATABASE_URL`, so it cannot pass in a fresh worktree.
  - Run 3 used `worktreeSetup: 'pnpm install --frozen-lockfile'` and `preflight: 'CI=true pnpm preflight'`, because
    the project preflight already skips the `.env` check under `CI=true`. Typecheck, lint and tests need no secrets.
  - Fix in docs and harness-audit: never suggest copying secrets in `worktreeSetup`. Add a rubric check: "the preflight
    passes in a fresh worktree without secrets". A project preflight could also skip env checks when `.git` is a file,
    which marks a worktree, instead of overloading `CI`.

- **`integrate` means two different things.** In develop-phase, `integrate` is text appended to `nextStep` for the
  human. In develop-spec, `integrate` is the command the merge seat **runs** to merge each ticket. The mtc-platform
  wrapper sets `integrate: 'the human deploys from the main checkout: pnpm build && npx wrangler pages deploy …'`. If
  develop-spec ever received that config through the wrapper, the merge seat would get a deploy instruction instead
  of a `git merge`. It did not happen here, only because the config was passed by hand.
  - Fix: rename one key (for example `mergeCommand` in develop-spec, or `integrateNote` in develop-phase). Or have
    develop-spec refuse an `integrate` without `{branch}` or `git merge`.

- **A run that fails at setup leaves debris for the human.** After run 2 there were three empty worktrees under
  `.claude/worktrees/`, three `spec/mapa-v2-*` branches with no commits, and two tickets committed to `main` as
  `Status: blocked` (`chore(tickets): 05 blocked`, `06 blocked`). The cause was configuration, not the ticket. Cleanup
  was by hand: `git worktree remove`, `git branch -D`, and a commit setting the tickets back to `ready-for-agent`.
  - Fix: when a ticket fails before any implementer change (setup, missing agent type), remove its empty worktree and
    branch, and leave or restore `Status: ready-for-agent` instead of committing `blocked`. Keep `blocked` for failures
    that carry work.

- **Opening the session in a parent folder is a smell harness-audit could flag.** The parent folder was not a git repo
  and held loose CSV/XLSX files with personal data, which every seat could read. Besides the agent-loading issue,
  harness-audit could warn when the session root is not the repository root, and recommend opening sessions inside
  the repo.

- **A resume marked finished tickets `blocked`.** In run 3, 05 first stopped (`chore(tickets): 05 blocked`, 13:42)
  and was resumed. At 16:42–16:46 the resume committed `01 blocked`, `05 blocked`, `06 blocked`, although all three were
  already merged and marked `done`. It was fixed by hand one minute later (`d0f9457`, "un resume los marcó blocked por
  error"). Fixed in harness-loops 1.11.2 (2026-11-29): a resume replays the read seat, which still said ready, so
  the merged tickets started again, found nothing to commit and were marked blocked.
  - Fix: on resume, a ticket whose file says `Status: done`, or whose branch is already merged into the base, is never
    touched again. Add a negative control that resumes a run with a done ticket in it.

**Wall time.** Plan: 13 s. Run 2: about 6 minutes to fail. Run 3: about 3 h 30 min from the first merge to the last,
including the stop and resume of 05.

The fixes from runs 1–2 shipped in harness-loops 1.7.1 and 1.8.0 (config check before the plan, tidy for tickets that
never started, red preflight back to the implementer, one conflict resolution).
