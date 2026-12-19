# Harness baseline — what each version brings

Each project keeps the version it has applied in `.claude/harness-baseline`. When a session opens, the
`baseline-check` hook of the harness-guards plugin compares it with `VERSION` and, when the project is behind, says so
and offers `/harness-guards:catch-up`. To improve every project: change the command (or `deny.json`), add an entry
here and raise `VERSION`.

The source of these files is `plugins/harness-guards/baseline/` in the harness-audit repository. The plugin keeps a
copy under `~/.claude/harness-baseline/`; an edit made in the copy is overwritten at the next session start.

## User-level changes (no version bump: no project has anything to do)

- 2026-11-26: the baseline ships in the harness-guards plugin. The two hooks are Node scripts the plugin registers
  (`baseline-check`, `project-gate`), and `/arnes-al-dia` is now `/harness-guards:catch-up`. The hand-installed
  `~/.claude/hooks/*.sh` and their entries in `~/.claude/settings.json` can be removed.
- 2026-11-25: the gate writes each run to `~/.claude/gate-log.ndjson`; `scripts/gate-stats.js` counts, per project,
  how many regressions it caught.

## 2026.12.19

Every project deploys the same way, whatever the host, and only from `main`:

- **`.claude/deploy.sh` is the one way a project deploys**, as `.claude/verify.sh` is its one gate. catch-up step 5
  runs `deploy-detect.js` (Cloudflare, Vercel, Netlify, Fly, Docker on a server, or the `deploy` script of
  `package.json`) and proposes the script.
- **CI runs it after the gate, on push to `main` only**, in the same workflow as step 4, on the VPS runner (a target
  server with its own runner deploys itself: no SSH key in GitHub). A red gate never deploys.
- **One deploy path.** A native integration (Vercel Git, Workers Builds, Netlify) and a CI deploy job are a double
  deploy: the operator keeps one. A native one must not build `backup/*` or `claude/*` branches.
- **No workflow runs on every push**: a `git-sync` backup push must start nothing. Secrets are named to the operator,
  who adds them with `gh secret set`; catch-up never reads or writes a value, and never deploys to try.

## 2026.12.09

What elsa-agents (odysseus) went through in December, made the rule for every project:

- **CI is one workflow that runs at least the same gate as the Stop hook**, on push to `main` and on pull requests
  only. It may add the full suite the gate leaves out for speed, never a separate list that skips what the gate checks.
- **On the VPS runner when the repository has one** (`runs-on: [self-hosted, vps]`, no `sudo` in the workflow: it
  checks the system tools and fails with the install command, which the operator runs). Without one, catch-up still
  proposes the VPS runner, never `ubuntu-latest`, and tells the operator to install it as root
  (`~/.claude/skills/lanzar-vps/install-runner.sh <repo>`); it never does it itself. The free Actions quota is
  shared by every repository of the account, and one repository used it up in November.
- **Inherited workflows** from an upstream are listed with a one-line reason each and proposed as manual
  (`workflow_dispatch`) or removed: a push launches at most 3 workflows.
- **The gate fails, never warns, when a tool is missing**, and missions get a worktree setup that installs the
  dependencies (`worktreeSetup` in develop-spec). Four approved missions had ended "NOT VERIFIED (2 skipped)"
  because pytest was not in the worktree.
- `gh` always gets `owner/repo` from the `origin` remote: in a fork, `gh` without `-R` answers for the upstream.

## 2026.11.13

- Deny rules committed in `.claude/settings.json` (the list is `deny.json`), so they travel to cloud sessions.
- A green verification gate (`.claude/verify.sh` or the `preflight` script) that the Stop hook can run.
- A prompt audit of the project's config (CLAUDE.md, AGENTS.md, agents, skills, commands) against the current model.
- CI that runs the same gate on every PR (reported when missing).
- Pi gets the same through the extension `~/.pi/agent/extensions/harness-baseline.ts` (secrets and force-push
  blocked, the baseline notice, verification when a turn ends) and the same command as a prompt template.
