---
description: "Brings a branch another session left (a cloud session's claude/* branch, or a git-sync backup/* snapshot) into the branch you are on, checked: merged in a separate worktree, gate green, an independent review, and only then into your branch. Offer it when the git-sync session-start notice names a branch; run it only when the operator asks."
argument-hint: "<branch> [--into <branch>]"
---

# /integrate — bring a branch in, checked

Bring the branch named in the arguments (`origin/claude/x`, `claude/x`, or `origin/backup/<host>/<branch>`) into
`--into`, by default the branch this checkout is on. Answer in the operator's language. The operator's own files,
index and branch are never touched until the last step, and only when everything is green.

1. **Look before touching.** `git fetch origin` for the branch. Show what it brings (`git log --oneline <into>..<branch>`)
   and which files it changes (`git diff --stat <into>...<branch>`). Then name the overlap: the files it changes that
   the operator also changed, committed since the merge base (`git diff --name-only $(git merge-base <into>
   <branch>) <into>`) or not committed (`git status --porcelain`). That is where a conflict, or a silent clash that
   merges cleanly, can hide. Uncommitted work is never stashed, committed or reset: the merge happens elsewhere.

2. **Same base?** A branch cut from another base (from `main` while the work lives on a feature branch) brings every
   commit of that base that `<into>` lacks. If `git log <into>..<branch>` holds commits the branch did not make, stop
   and propose taking only its own commits (`git rebase --onto <into> <its base> <branch>`, in the worktree of step 3).

3. **Merge in a worktree.** `git worktree add -b integrate/<name> .claude/worktrees/integrate-<name> <into>`, then
   `git merge --no-ff <branch>` there. Resolve each conflict by reading both sides and what each commit was for; never
   take one side whole to make a conflict go away. When the right answer depends on an intent you cannot read, stop and
   show both sides to the operator.

4. **Gate.** Install the dependencies the worktree needs (the project wrapper's `worktreeSetup`, or the lockfile's
   install) and run the project's gate: `.claude/verify.sh`, else the `preflight` script. Red: stop and report it. Do
   not fix code beyond the conflict resolution unless the operator asks.

5. **Independent review.** From the worktree, `claude-min --review-only --base <into> "<what the branch was for>"`
   when `claude-min` is on the PATH (it ships in harness-guards' `bin/`). Exit 3 (`VERDICT: FIX`): show the report and
   stop. Without claude-min, a reviewer subagent in a fresh context that sees the diff `<into>...HEAD` and the branch's
   purpose, never this session's reasoning.

6. **Land, only when 4 and 5 are green.** In the operator's checkout, `git merge --ff-only integrate/<name>`. If git
   refuses because uncommitted work touches the same files, say which files and leave the integrated branch for the
   operator. Then remove the worktree and the `integrate/<name>` branch. Do not push, and do not delete the remote
   branch, unless the operator asks.

**A `backup/*` branch** is git-sync's snapshot: the operator's real commits plus at most one commit of uncommitted
work on top. To go on from it in another checkout (a cloud session, another computer), create a branch from it and
turn the snapshot back into uncommitted changes: `git switch -c <branch> origin/backup/<host>/<branch>`, then, only if
its last commit's message starts with `git-sync backup`, `git reset --soft HEAD^`.
