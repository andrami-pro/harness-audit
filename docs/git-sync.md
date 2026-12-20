# git-sync — unsaved work reaches GitHub on its own

Work that only exists on your computer is invisible to a cloud session and lost with the disk. `git-sync` puts it on
GitHub without asking you to commit or push, and without touching what you are doing.

```bash
plugins/harness-guards/bin/git-sync install ~/code            # one or more folders that hold your repositories
git-sync status                                                # what the next run would back up, and the last log lines
git-sync uninstall
```

## What happens, and when

| Moment | What runs |
|---|---|
| A Claude Code session ends | `git-sync backup` for that repository, in the background (the `git-sync` hook, `SessionEnd`) |
| Every 15 minutes (`--interval`) | `git-sync backup --all`, then `git-sync incoming --all --notify` (a systemd user timer) |
| Shutdown or logout | `git-sync backup --all --shutdown`, 30 seconds at most (`--stop-timeout`), then the machine goes on shutting down |
| A Claude Code session starts | `git-sync incoming` for that repository: one line per `claude/*` branch with commits no local branch has, and per local branch that is behind its own branch on `origin` |

The timer covers Pi and any other agent: it looks at git folders, not at who wrote the changes.

## What a backup is

For each repository under the roots, the work not yet on the remote goes to **`backup/<host>/<branch>`** on `origin`:
each worktree's unpushed commits, staged and unstaged changes and new files, and the unpushed commits of local branches
no worktree has checked out.

- **Your branch, index and files are never touched.** The snapshot is built in a temporary index. When there are
  uncommitted changes it is one commit on top of your real `HEAD`; when there are only unpushed commits it is `HEAD`.
- **At most one snapshot per branch.** Each run overwrites the backup branch; a run that finds nothing new pushes
  nothing. A backup branch with nothing left to save is deleted: the branch was pushed, the worktree was removed, the
  local branch was deleted.
- **Left out:** secret-looking names (`.env`, `*.pem`, `*.key`, `id_rsa*`, `credentials.json`, `.npmrc`, `*.tfstate`,
  `*.tfvars`, …), the entries of `~/.claude/secret-files` and `.claude/secret-files`, files over `max_file_mb` (5),
  files whose text matches a credential pattern (`sk-…`, `ghp_…`, `AKIA…`, private keys, Slack tokens; a tracked file
  keeps its committed version in the snapshot), `.gitignore`d files, and nested repositories (worktrees under
  `.claude/worktrees/` get their own backup branch). The log names what was left out.
- **Unpushed commits get the same rules**, commit by commit: a secret added and removed later is still in the history.
  A branch whose unpushed commits hold one is not backed up at all, and the log says `NOT BACKED UP` with the commit
  and the file. Take it out of the history; the next run backs the branch up.
- **Public repositories are skipped**: a backup branch there is public. `allow_public=owner/repo` in
  `~/.config/git-sync/config` lets one through. Visibility comes from `gh`, else from the GitHub API without a token,
  cached a day; when neither answers, the repository is skipped. An SSH alias (`git@github-work:owner/repo`) is
  resolved through ssh's config. A host that is neither GitHub nor a local path is skipped unless
  `allow_remote=<host>` names it, since its visibility is unknown.
- **`exclude=PATH`** in `~/.config/git-sync/config` keeps a repository out of every backup, its worktrees included:
  the repository's folder or one above it, globs allowed (`exclude=~/code/client-*`). Use it for a repository whose
  host builds every pushed branch until someone changes a dashboard setting.
- **Pre-push hooks are skipped** (`--no-verify`) for backup pushes only: they never land on a real branch, and a test
  suite every fifteen minutes or at shutdown would defeat the point. Your own pushes keep every hook.
- Skipped while a rebase or merge is in progress; the next run catches up. Git LFS files are not uploaded, and
  `git stash` entries are not backed up.

## Before the first backup: workflows and previews

A backup push is a push. `git-sync install` lists what it would set off:

- a workflow whose `push` trigger has no `branches:` filter runs on every backup (limit it to `branches: [main]`, which
  `/harness-guards:catch-up` already asks for);
- a Vercel project builds a preview of every branch: add
  `"git": { "deploymentEnabled": { "backup/**": false, "claude/**": false } }` to `vercel.json`. Cloudflare Workers
  Builds and Netlify have the same setting in their dashboard. See [deploy.md](deploy.md).

## Shutdown, in detail

`git-sync.service` is a systemd user unit that does nothing when it starts and runs the backup when it stops. At
shutdown or logout systemd stops it before the network goes down, waits for it at most `--stop-timeout` seconds, and
goes on. Without a network each push fails fast and the run stops at the first failure; the files are still on disk
and the next run after boot uploads them. Suspending (closing the lid) is not a shutdown: the timer covers it.

The units run without your terminal. `git-sync install` runs one backup the same way and shows the log: if a push
fails for lack of credentials, use an HTTPS remote with `gh auth setup-git`, or an SSH key the session can use
without a prompt.

## Going on from a backup somewhere else

In a cloud session or on another computer:

```bash
git fetch origin 'refs/heads/backup/*:refs/remotes/origin/backup/*'
git switch -c my-branch origin/backup/<host>/my-branch
git reset --soft HEAD^     # only if the last commit says "git-sync backup": your uncommitted work, uncommitted again
```

## Bringing a cloud session's branch in

At session start the hook says, for example, `origin/claude/loving-thompson (1 commit(s)): feat(blog): …`. It never
merges. `/harness-guards:integrate origin/claude/loving-thompson` does it in order: shows the overlap with your own
changes, checks the branch was cut from the right base, merges in a separate worktree, runs the gate, has
`claude-min --review-only` review it, and only then fast-forwards your branch. Your uncommitted work is never stashed
or reset.

The same notice covers a local branch whose own branch on `origin` moved on, after a pull request merged there or a
cloud session pushed to the real branch: `origin/main (3 commit(s) your main does not have): …`. Nothing is pulled
for you; `git pull --ff-only` in that checkout brings it up to date. Only the branch of the same name counts (a
feature branch cut from `origin/main` is behind it by design), and a commit older than 30 days is not news, as for a
`claude/*` branch. It covers a repository a backup run found private and one this computer has pushed to, from then
on: a clone of someone else's project is behind most days. `exclude=` stops backups only; an excluded repository
keeps the `claude/*` notice, and gets this one once this computer has pushed to it.

## Limits

- A power cut loses at most the last interval. A shutdown without network uploads at the next boot.
- Linux with systemd. Elsewhere `install` writes the config and says to run `git-sync backup --all --quiet` from cron;
  the session-end backup works anyway.
- Needs `git` 2.26 or later and `flock` (util-linux). `notify-send` is used when present.
