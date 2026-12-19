---
description: An independent review of the change already in the working tree, by a reviewer in a fresh context (claude-min --review-only). It runs the project's check, verifies each criterion and breaks the code in a temporary copy to see whether the tests notice. Reports only; fixes nothing.
argument-hint: "[--base <ref>] [what the change was for]"
allowed-tools: Bash(node:*), Bash(git status:*), Bash(git diff:*), Bash(git log:*), Bash(git merge-base:*)
---

# /review-only — a second opinion on the change, from a reviewer that did not write it

Arguments: `$ARGUMENTS`

1. **The purpose.** If the arguments hold a description of what the change was for, use it. If they don't, write
   one or two sentences from this conversation (the task, the ticket or spec it points to). If the conversation
   says nothing about it, run `git status` and `git diff --stat` and describe what the change sets out to do. Never
   ask the reviewer to "review everything": it checks against the purpose.
   If the change is already committed, pass `--base <ref>` (the arguments may give it; else the branch's merge-base
   with the default branch, `git merge-base HEAD origin/main`).

2. **Find claude-min**, the first that exists:
   `${CLAUDE_PLUGIN_ROOT}/bin/claude-min`, `plugins/harness-guards/bin/claude-min` at the repository root, or
   `claude-min` on the PATH. If none exists, say so in one line and stop: do not review the change yourself.

3. **Run it** in the background (a review that runs the tests several times can pass the 10-minute limit of a
   foreground call), and wait for it to finish:

   ```bash
   node <claude-min> --review-only [--base <ref>] "<the purpose>"
   ```

   Exit 0 means `VERDICT: CLEAN`, 3 means `VERDICT: FIX`, anything else means the review did not run: show the
   error. If it is stopped before it ends, say the review did not finish; never fill in a verdict yourself.

4. **Report.** Give the verdict first, then the reviewer's findings as it wrote them (file:line, what is wrong, how it
   knows), most serious first. Do not change any file, do not commit, and do not start fixing: this command only
   reviews. After a `VERDICT: FIX`, end with one line asking whether to fix the points that hold up.
