#!/usr/bin/env node
// git-sync — SessionStart and SessionEnd hook for bin/git-sync. Silent and inert until `git-sync install` has written
// ~/.config/git-sync/config: installing the plugin backs nothing up by itself.
//
// SessionStart (startup): says, in one line per branch, which origin/claude/* branches carry commits no local branch
// has (the work a cloud session left) and which local branches are behind their own branch on origin. It never merges
// or pulls. It also refreshes ~/.local/bin/git-sync, the copy the systemd
// units run, when the plugin's own copy changed.
// SessionEnd: starts `git-sync backup --repo <cwd>` in the background and returns at once, so closing a session never
// waits on the network.
// Test overrides: XDG_CONFIG_HOME (where the config lives, as for bin/git-sync), GIT_SYNC_BIN (the installed copy).

'use strict';

const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const HOME = os.homedir();
const CONFIG = path.join(process.env.XDG_CONFIG_HOME || path.join(HOME, '.config'), 'git-sync', 'config');
const INSTALLED = process.env.GIT_SYNC_BIN || path.join(HOME, '.local', 'bin', 'git-sync');
const OURS = path.join(__dirname, '..', '..', 'bin', 'git-sync');

let input = '';
process.stdin.on('data', (c) => { input += c; });
process.stdin.on('end', () => {
  try { main(JSON.parse(input || '{}')); } catch { /* a hook never fails a session */ }
  process.exit(0);
});

function main(p) {
  if (!fs.existsSync(CONFIG) || !fs.existsSync(OURS)) return;
  const cwd = p.cwd || process.cwd();
  if (p.hook_event_name === 'SessionEnd') {
    const child = spawn('bash', [OURS, 'backup', '--repo', cwd, '--quiet'], { detached: true, stdio: 'ignore' });
    child.unref();
    return;
  }
  if (p.hook_event_name !== 'SessionStart' || (p.source && p.source !== 'startup')) return;
  refreshInstalledCopy();
  let out = '';
  try {
    out = execFileSync('bash', [OURS, 'incoming', '--repo', cwd, '--hook'], { encoding: 'utf8', timeout: 20000, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch { return; }
  if (!out) return;
  process.stdout.write(JSON.stringify({ systemMessage: out.split('\n').slice(0, -1).join('\n'), hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: out } }));
}

function refreshInstalledCopy() {
  try {
    if (!fs.existsSync(INSTALLED)) return;
    const mine = fs.readFileSync(OURS);
    if (mine.equals(fs.readFileSync(INSTALLED))) return;
    // A new file renamed over the old one: a run that is executing the old copy keeps reading the old bytes.
    const tmp = `${INSTALLED}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, mine, { mode: 0o755 });
    fs.renameSync(tmp, INSTALLED);
  } catch { /* the next session tries again */ }
}
