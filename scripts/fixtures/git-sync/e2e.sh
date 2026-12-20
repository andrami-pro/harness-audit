#!/usr/bin/env bash
# git-sync end to end against a fake remote, in a throwaway HOME. One PASS or FAIL line per case; exit 1 on any FAIL.
# Run by scripts/validate.js; runnable alone: bash scripts/fixtures/git-sync/e2e.sh
set -u
GS="${GS:-$(cd "$(dirname "$0")/../../../plugins/harness-guards/bin" && pwd)/git-sync}"
T=$(mktemp -d); export HOME=$T/home XDG_CONFIG_HOME=$T/home/.config XDG_STATE_HOME=$T/home/.local/state
mkdir -p $HOME/.config/git-sync $T/roots
# A fake gh that calls every GitHub repository public: the visibility rule is tested without the network.
mkdir -p $T/bin; printf '#!/bin/sh\necho false\n' > $T/bin/gh; chmod +x $T/bin/gh; export PATH="$T/bin:$PATH"
# A fake `ssh -G` that resolves the alias github-work to github.com, as ssh does from ~/.ssh/config.
printf '#!/bin/sh\nfor a; do h=$a; done\n[ "$h" = github-work ] && echo "hostname github.com" || echo "hostname $h"\n' > $T/bin/ssh; chmod +x $T/bin/ssh
export GIT_CONFIG_GLOBAL=$T/gitconfig; git config --global user.name Tester; git config --global user.email t@x; git config --global init.defaultBranch main
fail=0; ok() { echo "PASS $1"; }; ko() { echo "FAIL $1"; fail=1; }
git init -q --bare $T/remote.git
git clone -q $T/remote.git $T/roots/app 2>/dev/null; cd $T/roots/app
echo one > a.txt; echo 'node_modules' > .gitignore; git add . && git commit -qm init && git push -q origin main
printf 'root=%s\n' "$T/roots" > $HOME/.config/git-sync/config
H=$(hostname -s 2>/dev/null || uname -n); H=$(printf '%s' "$H" | tr -c 'A-Za-z0-9._-' '-')
REF="refs/heads/backup/$H/main"
rref() { git --git-dir=$T/remote.git rev-parse -q --verify "$1"; }

$GS backup --all --quiet
[ -z "$(rref $REF)" ] && ok "clean + pushed: no backup branch" || ko "clean + pushed: no backup branch"

# pre-push hook that always fails: backups must still go through
printf '#!/bin/sh\nexit 1\n' > .git/hooks/pre-push; chmod +x .git/hooks/pre-push
echo two >> a.txt; echo new > b.txt; echo 'SECRET=1' > .env; echo 'key AK'"IA"'ABCDEFGHIJKLMNOP' > notes.txt
head -c 6000000 /dev/zero > big.bin; mkdir -p node_modules && echo x > node_modules/m.js
echo staged > c.txt; git add c.txt
echo 'private.cfg' > .claude-secret; mkdir -p .claude && echo 'private.cfg' > .claude/secret-files; echo pw > private.cfg
before_status=$(git status --porcelain); before_idx=$(md5sum .git/index | cut -d' ' -f1)
$GS backup --all --quiet
S=$(rref $REF)
[ -n "$S" ] && ok "dirty: backup branch pushed despite failing pre-push hook" || ko "dirty: backup branch pushed"
[ "$(git --git-dir=$T/remote.git rev-parse $S^)" = "$(git rev-parse HEAD)" ] && ok "snapshot is one commit on top of HEAD" || ko "snapshot parent"
files=$(git --git-dir=$T/remote.git ls-tree -r --name-only $S | tr '\n' ' ')
for f in a.txt b.txt c.txt .gitignore .claude/secret-files .claude-secret; do case " $files" in *" $f "*) ok "snapshot has $f";; *) ko "snapshot has $f ($files)";; esac; done
for f in .env notes.txt big.bin node_modules/m.js private.cfg; do case " $files" in *" $f "*) ko "snapshot leaves out $f";; *) ok "snapshot leaves out $f";; esac; done
[ "$(git --git-dir=$T/remote.git show $S:a.txt)" = "$(printf 'one\ntwo')" ] && ok "snapshot has the unstaged edit" || ko "unstaged edit"
[ "$before_status" = "$(git status --porcelain)" ] && ok "working tree status unchanged" || ko "status changed"
[ "$before_idx" = "$(md5sum .git/index | cut -d' ' -f1)" ] && ok "real index unchanged" || ko "index changed"
[ "$(git log --oneline | wc -l)" = 1 ] && ok "no commit on the real branch" || ko "commit added"

n1=$(wc -l < $HOME/.local/state/git-sync/log); $GS backup --all --quiet
[ "$(rref $REF)" = "$S" ] && ok "unchanged: nothing pushed again" || ko "unchanged repush"
echo three >> a.txt; $GS backup --all --quiet; S2=$(rref $REF)
[ "$S2" != "$S" ] && [ "$(git --git-dir=$T/remote.git rev-parse $S2^)" = "$(git rev-parse HEAD)" ] && ok "new edit: snapshot replaced, still one on top" || ko "replace"

# tracked file that gains a secret: stays at its committed version in the snapshot
echo 'tok gh'"p"'_abcdefghijklmnopqrstuvwxyz0123456789AB' >> a.txt; $GS backup --all --quiet
[ "$(git --git-dir=$T/remote.git show $(rref $REF):a.txt)" = "one" ] && ok "tracked file with a token keeps its committed version" || ko "tracked secret: $(git --git-dir=$T/remote.git show $(rref $REF):a.txt | head -2)"

# commit + push everything: backup branch deleted
rm -f .env notes.txt big.bin private.cfg .git/hooks/pre-push; git checkout -q a.txt; git add -A && git commit -qm work && git push -q origin main
$GS backup --all --quiet
[ -z "$(rref $REF)" ] && ok "all saved: backup branch deleted" || ko "backup branch not deleted"

# unpushed commit only
echo four > d.txt; git add d.txt; git commit -qm local
$GS backup --all --quiet
[ "$(rref $REF)" = "$(git rev-parse HEAD)" ] && ok "unpushed commit: backup = HEAD, no extra commit" || ko "unpushed commit"
git push -q origin main; $GS backup --all --quiet

# a worktree gets its own backup branch
git worktree add -q -b feat $T/roots/app/.claude/worktrees/feat 2>/dev/null; echo wt > $T/roots/app/.claude/worktrees/feat/w.txt
$GS backup --all --quiet
[ -n "$(rref refs/heads/backup/$H/feat)" ] && ok "worktree backed up on its own branch" || ko "worktree"
echo m >> d.txt; $GS backup --all --quiet
case " $(git --git-dir=$T/remote.git ls-tree -r --name-only $(rref $REF) | tr '\n' ' ')" in *".claude/worktrees"*) ko "nested worktree kept out of the main snapshot";; *) ok "nested worktree kept out of the main snapshot";; esac
git checkout -q d.txt; $GS backup --all --quiet

# the reviewer's cases (2026-12-19)
$GS backup --all --quiet; [ $? -eq 0 ] && ok "backup exits 0 when online (the timer's second step runs)" || ko "backup exit code"
echo 'API=1' > .env.example; git add .env.example; git commit -qm example; git push -q origin main
mkdir -p apps/web; echo 'DB_PASSWORD=hunter2' > apps/web/.env.production; echo 'k = "sk_'"live"'_abcdefghijklmnopqrstuvwx"' > pay.txt; echo ok > fine.txt
$GS backup --all --quiet; files=" $(git --git-dir=$T/remote.git ls-tree -r --name-only $(rref $REF) | tr '\n' ' ')"
case "$files" in *" apps/web/.env.production "*) ko "a .env.example at the top does not unprotect .env.production";; *) ok "a .env.example at the top does not unprotect .env.production";; esac
case "$files" in *" pay.txt "*) ko "a Stripe live key stays out";; *) ok "a Stripe live key stays out";; esac
case "$files" in *" fine.txt "*) ok "an ordinary new file still goes in";; *) ko "ordinary file missing";; esac
rm -rf apps pay.txt fine.txt
echo 'AK'"IA"'ABCDEFGHIJKLMNOP' > leak.txt; git add leak.txt; git commit -qm "oops"; git rm -q leak.txt; git commit -qm "remove it"
before=$(rref $REF); $GS backup --all --quiet
[ "$(rref $REF)" != "$(git rev-parse HEAD)" ] && grep -q "NOT BACKED UP.*leak.txt" $HOME/.local/state/git-sync/log && ok "an unpushed commit with a secret in its history is not pushed, and the log says so" || ko "secret in history pushed"
git reset -q --hard origin/main
git branch side; git switch -q side; echo s > side.txt; git add side.txt; git commit -qm side; git switch -q main
$GS backup --all --quiet
[ "$(rref refs/heads/backup/$H/side)" = "$(git rev-parse side)" ] && ok "a branch not checked out with unpushed commits is backed up" || ko "side branch"
git push -q origin side; $GS backup --all --quiet
[ -z "$(rref refs/heads/backup/$H/side)" ] && ok "its backup goes once the branch is pushed" || ko "side backup not deleted"
git worktree add -q -b claude/x $T/roots/app/.claude/worktrees/cx 2>/dev/null; (cd $T/roots/app/.claude/worktrees/cx && echo x > x.txt && git add x.txt && git commit -qm "cloud work kept local")
$GS backup --all --quiet; git worktree remove --force $T/roots/app/.claude/worktrees/cx; $GS backup --all --quiet
[ "$(rref refs/heads/backup/$H/claude/x)" = "$(git rev-parse claude/x)" ] && ok "a claude/* branch kept after its worktree is removed stays backed up" || ko "claude/x backup lost"
git switch -q -c mergy; echo m1 > m1.txt; git add m1.txt; git commit -qm m1; git switch -q -c other main; echo m2 > m2.txt; git add m2.txt; git commit -qm m2
git switch -q mergy; git merge -q --no-ff --no-commit other 2>/dev/null; echo 'tok gh'"p"'_abcdefghijklmnopqrstuvwxyz0123456789AB' > m1.txt; git add m1.txt; git commit -qm "merge, with a key pasted while resolving"
git switch -q main; git branch -q -D other; $GS backup --all --quiet
[ -z "$(rref refs/heads/backup/$H/mergy)" ] && grep -q "NOT BACKED UP.*(mergy).*m1.txt" $HOME/.local/state/git-sync/log && ok "a key added in a merge commit is caught" || ko "merge commit secret: $(rref refs/heads/backup/$H/mergy)"
git branch -q -D mergy; git branch -q -D claude/x; $GS backup --all --quiet
# a merge that brings in a pushed file with a fake key (a test fixture) is not a leak: the backup goes through
git switch -q -c fixt main; mkdir -p fx; echo 'AK'"IA"'ABCDEFGHIJKLMNOP' > fx/fake.txt; git add fx; git commit -qm fixture; git push -q origin fixt; git push -q origin fixt:main; git switch -q main; git pull -q --ff-only origin main 2>/dev/null
git switch -q -c feature2 HEAD~1; echo f2 > f2.txt; git add f2.txt; git commit -qm f2; git merge -q --no-edit main; git switch -q main
$GS backup --all --quiet
[ "$(rref refs/heads/backup/$H/feature2)" = "$(git rev-parse feature2)" ] && ok "a merge that brings in pushed files with fake keys is still backed up" || ko "a merge that brings in pushed files with fake keys is still backed up"
# a commit that is only on our own backup branch does not count as being on origin: its secret is still checked
git switch -q -c onlybackup main; echo 'xo'"xb"'-1234567890-abcdefghij' > sl.txt; git add sl.txt; git commit -qm "slack token"
git push -q --no-verify origin onlybackup:refs/heads/backup/$H/onlybackup; git fetch -q origin; git switch -q main
$GS backup --all --quiet
grep -q "NOT BACKED UP.*(onlybackup).*sl.txt" $HOME/.local/state/git-sync/log && ok "a commit only on a backup branch is still checked" || ko "a commit only on a backup branch is still checked"
git branch -q -D feature2 onlybackup fixt; git push -q origin --delete backup/$H/onlybackup; $GS backup --all --quiet
git worktree remove --force $T/roots/app/.claude/worktrees/feat; git branch -q -D feat; $GS backup --all --quiet
[ -z "$(rref refs/heads/backup/$H/feat)" ] && ok "a removed worktree's backup is deleted" || ko "stale worktree backup kept"
git clone -q $T/remote.git $T/roots/gl 2>/dev/null; cd $T/roots/gl
git remote set-url origin git@gitlab.com:someone/thing.git; git remote set-url --push origin $T/remote.git
git checkout -q -b glwork; echo g > g.txt; $GS backup --all --quiet
[ -z "$(rref refs/heads/backup/$H/glwork)" ] && grep -q "not GitHub" $HOME/.local/state/git-sync/log && ok "a host other than GitHub is skipped" || ko "other host"
printf 'allow_remote=gitlab.com\n' >> $HOME/.config/git-sync/config; $GS backup --all --quiet
[ -n "$(rref refs/heads/backup/$H/glwork)" ] && ok "allow_remote lets it through" || ko "allow_remote"
mkdir -p $HOME/.ssh; printf 'Host github-work\n  HostName github.com\n' > $HOME/.ssh/config
git remote set-url origin git@github-work:andrami-pro/harness-audit.git; git checkout -q -b aliaswork; echo a2 > a2.txt
$GS backup --all --quiet
[ -z "$(rref refs/heads/backup/$H/aliaswork)" ] && grep -q "skip andrami-pro/harness-audit: public" $HOME/.local/state/git-sync/log && ok "an SSH alias of github.com is read as GitHub (and this one is public)" || ko "ssh alias: $(tail -1 $HOME/.local/state/git-sync/log)"
cd $T/roots/app; rm -rf "${T:?}/roots/gl"

# public GitHub repository: skipped
git clone -q $T/remote.git $T/roots/pub 2>/dev/null; cd $T/roots/pub
git remote set-url origin https://github.com/andrami-pro/harness-audit.git; git remote set-url --push origin $T/remote.git
git checkout -q -b pubwork; echo p > p.txt
$GS backup --all --quiet
[ -z "$(rref refs/heads/backup/$H/pubwork)" ] && grep -q "public repository" $HOME/.local/state/git-sync/log && ok "public repo skipped and logged" || ko "public repo: $(tail -2 $HOME/.local/state/git-sync/log)"
printf 'allow_public=andrami-pro/harness-audit\n' >> $HOME/.config/git-sync/config; $GS backup --all --quiet
[ -n "$(rref refs/heads/backup/$H/pubwork)" ] && ok "allow_public lets it through" || ko "allow_public"
rm -rf $T/roots/pub

# exclude=: a repository under an excluded folder gets no backup branch, a worktree of it neither
git clone -q $T/remote.git $T/roots/client-x 2>/dev/null; cd $T/roots/client-x
git checkout -q -b exwork; echo e > e.txt; git worktree add -q -b exwt $T/roots/client-x/.claude/worktrees/w 2>/dev/null; echo w > .claude/worktrees/w/w.txt
printf 'exclude=%s\n' "$T/roots/client-*" >> $HOME/.config/git-sync/config; $GS backup --all --quiet
[ -z "$(rref refs/heads/backup/$H/exwork)" ] && [ -z "$(rref refs/heads/backup/$H/exwt)" ] && grep -q "client-x: excluded" $HOME/.local/state/git-sync/log && ok "exclude= keeps a repository and its worktrees out" || ko "exclude: $(tail -2 $HOME/.local/state/git-sync/log)"
$GS backup --repo $T/roots/client-x/.claude/worktrees/w --quiet
[ -z "$(rref refs/heads/backup/$H/exwt)" ] && ok "exclude= also holds for a session-end backup from a worktree" || ko "exclude --repo worktree"
sed -i '/^exclude=/d' $HOME/.config/git-sync/config; cd $T/roots/app; rm -rf $T/roots/client-x

# incoming: a cloud branch with a commit no local branch has
git clone -q $T/remote.git $T/cloud 2>/dev/null; cd $T/cloud; git checkout -q -b claude/night-work; echo c > cloud.txt; git add . && git commit -qm "feat: cloud work" && git push -q origin claude/night-work
out=$($GS incoming --all)
case "$out" in *"origin/claude/night-work (1 commit(s)): feat: cloud work"*) ok "incoming names the cloud branch";; *) ko "incoming: $out";; esac
out=$($GS incoming --repo $T/roots/app --hook)
case "$out" in *"/harness-guards:integrate"*) ok "hook output points to integrate";; *) ko "hook: $out";; esac
cd $T/roots/app; git merge -q origin/claude/night-work 2>/dev/null
[ -z "$($GS incoming --all)" ] && ok "merged branch no longer announced" || ko "still announced"

# incoming: a local branch whose own branch on origin moved on (a pull request merged there)
git --git-dir=$T/remote.git branch -q -D claude/night-work
printf '#!/bin/sh\nprintf "%%s | %%s\\n" "$1" "$2" >> %s/notified\n' "$T" > $T/bin/notify-send; chmod +x $T/bin/notify-send
git clone -q $T/remote.git $T/roots/behind 2>/dev/null; cd $T/roots/behind
git branch -q solo; git branch -q --track featx origin/main
[ -z "$($GS incoming --all)" ] && ok "up to date with origin: nothing announced" || ko "up to date: $($GS incoming --all)"
cd $T/cloud; git fetch -q origin; git checkout -q -B main origin/main; echo m > merged.txt; git add . && git commit -qm "fix: merged on origin" && git push -q origin main
cd $T/roots/behind; LINE='behind: origin/main (1 commit(s) your main does not have): fix: merged on origin'
$GS incoming --all | grep -q '^behind:' && ko "a repository never pushed to from here was announced: $($GS incoming --all)" || ok "behind, but never pushed to from here and not known as private: left alone"
printf 'private %s\n' "$(date +%s)" > .git/git-sync-visibility
$GS incoming --all | grep -qxF "$LINE" && ok "a private repository is watched" || ko "private: $($GS incoming --all)"
rm .git/git-sync-visibility .git/git-sync-watch
git checkout -q -b gone; git push -q -u origin gone 2>/dev/null; git push -q origin :gone 2>/dev/null; git push -q origin solo:refs/heads/mine 2>/dev/null; git checkout -q main
printf 'exclude=%s\n' "$T/roots/behind" >> $HOME/.config/git-sync/config
cd $T/cloud; git checkout -q -b claude/again; echo a > again.txt; git add . && git commit -qm "feat: more cloud work" && git push -q origin claude/again; cd $T/roots/behind
out=$($GS incoming --all)
printf '%s\n' "$out" | grep -qxF "$LINE" && ok "a repository pushed to from here is watched, excluded from backups or not" || ko "behind: $out"
printf '%s\n' "$out" | grep -q '^behind: origin/claude/again (' && ok "a cloud branch is still named in the same run, next to a branch whose upstream is gone" || ko "claude next to behind: $out"
printf '%s\n' "$out" | grep -qE 'solo|gone|featx' && ko "a branch with no upstream, an upstream of another name, or one deleted on origin was announced: $out" || ok "no upstream, an upstream of another name, or one deleted on origin: not announced"
sed -i '/^exclude=/d' $HOME/.config/git-sync/config
rm -rf .git/logs/refs/remotes
$GS incoming --all | grep -qxF "$LINE" && ok "still watched once the push reflog is gone" || ko "reflog gone: $($GS incoming --all)"
# an announcement file from before 1.12.0 holds bare commits: one silences its claude/* branch, never a branch that is behind
git --git-dir=$T/remote.git rev-parse claude/again main > $HOME/.local/state/git-sync/announced
: > $T/notified; $GS incoming --all --notify; $GS incoming --all --notify
[ "$(grep -cF 'git-sync · behind | origin/main (1 commit(s) your main does not have): fix: merged on origin' $T/notified)" = 1 ] && ok "--notify sends the line once per new commit on origin" || ko "notify: $(cat $T/notified)"
grep -q 'claude/again' $T/notified && ko "a claude/* branch announced by an earlier version was announced again: $(cat $T/notified)" || ok "a bare commit from an earlier version still silences its claude/* branch, and only that"
# a commit older than 30 days on origin is not news
git checkout -q -b old; git push -q -u origin old 2>/dev/null; git checkout -q main
(cd $T/cloud; git fetch -q origin; git checkout -q -B old origin/old; echo o > old.txt; git add .; GIT_AUTHOR_DATE='2020-01-01T00:00:00' GIT_COMMITTER_DATE='2020-01-01T00:00:00' git commit -qm "chore: old news"; git push -q origin old)
$GS incoming --all | grep -q 'origin/old' && ko "a commit older than 30 days was announced: $($GS incoming --all)" || ok "behind by a commit older than 30 days: not announced"
# the session-start hook is cut off at 20 seconds: a slow origin costs it 5 seconds, not 15
mkdir -p $T/slow; printf '#!/bin/sh\ncase " $* " in *" ls-remote "*) sleep 8;; esac\nexec %s "$@"\n' "$(command -v git)" > $T/slow/git; chmod +x $T/slow/git
t0=$(date +%s); out=$(PATH="$T/slow:$PATH" $GS incoming --repo $T/roots/behind --hook); t1=$(date +%s)
[ -z "$out" ] && [ $((t1 - t0)) -lt 8 ] && ok "hook: an origin that does not answer in 5 seconds is given up on" || ko "slow origin: $((t1 - t0)) s, out: $out"
out=$($GS incoming --repo $T/roots/behind --hook)
case "$out" in *"your main does not have"*"git pull --ff-only"*) ok "hook output points to a fast-forward pull";; *) ko "behind hook: $out";; esac
[ "$(git rev-parse main)" != "$(git --git-dir=$T/remote.git rev-parse main)" ] && ok "incoming never moves the local branch" || ko "incoming moved main"
git pull -q --ff-only 2>/dev/null
$GS incoming --all | grep -q '^behind: origin/main' && ko "still behind: $($GS incoming --all)" || ok "pulled branch no longer announced"
rm -f .git/FETCH_HEAD; $GS incoming --all >/dev/null
[ ! -e .git/FETCH_HEAD ] && ok "nothing new on origin: one ls-remote, no fetch" || ko "a repository with nothing new was fetched"
cd $T/roots/app; rm -rf $T/roots/behind; git --git-dir=$T/remote.git branch -q -D claude/again

# not installed: silent no-op
rm $HOME/.config/git-sync/config; out=$($GS backup --all; $GS incoming --all --hook); [ -z "$out" ] && ok "no config: silent no-op" || ko "no config: $out"
# install without systemd user manager: config + binary, cron hint
out=$($GS install $T/roots 2>&1); [ -f $HOME/.config/git-sync/config ] && [ -x $HOME/.local/bin/git-sync ] && ok "install writes config and binary" || ko "install: $out"

rm -rf $T; exit $fail
