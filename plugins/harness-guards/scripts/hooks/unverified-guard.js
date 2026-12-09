#!/usr/bin/env node
// unverified-guard — PreToolUse[Bash] hook. Denies `git commit` and `git push` when the last develop-phase or
// develop-spec run for this repo and branch ended NOT VERIFIED (reviews approved, a preflight check skipped or
// failed). The loop already refuses to commit such a run; this stops the main conversation from doing it by hand,
// which it did 4 times out of 4 in one project because the summary read "approved".
//
// Which run counts: the newest completed `workflows/wf_*.json` under ~/.claude/projects/<repo slug>*/ (a worktree
// files its sessions under `<repo slug>--claude-worktrees-<name>`) that applies to this checkout:
//   develop-phase  — the session ran in this checkout (its project folder is this checkout's slug);
//   develop-spec   — one of its tickets was worked in this checkout (the ticket's workdir).
// commit is denied while that run is newer than HEAD (its unverified work is what would be committed); push is
// denied while an unpushed commit is newer than that run. A later verified run lifts the block.
//
// Deliberate bypass: HARNESS_ALLOW_UNVERIFIED=1 in front of the command (or in the environment).
// No network, no tokens. Anything unexpected (not a repo, unreadable files): allow, silently.
// Test override: HARNESS_PROJECTS_DIR (default ~/.claude/projects).

'use strict';

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PROJECTS = process.env.HARNESS_PROJECTS_DIR || path.join(os.homedir(), '.claude', 'projects');
const GIT_OP = /(?:^|[;&|(]\s*|\n\s*)(?:[A-Za-z_]\w*=\S*\s+)*git\s+((?:-C\s+\S+\s+|-c\s+\S+\s+|--?[\w-]+(?:=\S+)?\s+)*)(commit|push)(?![\w-])/;
const BYPASS = /(?:^|[\s;&|(])HARNESS_ALLOW_UNVERIFIED=1\b/;
const MAX_RUNS = 40;

const slugOf = (p) => p.replace(/[/.]/g, '-');
const git = (cwd, args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 3000 }).trim();

// The newest run records of this repo's project folders, newest file first.
function runFiles(mainRoot) {
  const prefix = slugOf(mainRoot);
  let dirs = [];
  try { dirs = fs.readdirSync(PROJECTS).filter((d) => d === prefix || d.startsWith(`${prefix}--claude-worktrees-`)); } catch { return []; }
  const files = [];
  for (const d of dirs) {
    let sessions = [];
    try { sessions = fs.readdirSync(path.join(PROJECTS, d)); } catch { continue; }
    for (const s of sessions) {
      const wf = path.join(PROJECTS, d, s, 'workflows');
      let names = [];
      try { names = fs.readdirSync(wf); } catch { continue; }
      for (const n of names) {
        if (!/^wf_.*\.json$/.test(n)) continue;
        const file = path.join(wf, n);
        try { files.push({ file, dir: d, mtime: fs.statSync(file).mtimeMs }); } catch { /* gone */ }
      }
    }
  }
  return files.sort((a, b) => b.mtime - a.mtime).slice(0, MAX_RUNS);
}

// { at, unverified, what } when the run applies to this checkout, else null.
function judge(rec, dir, top) {
  const name = String(rec.workflowName || '');
  if (rec.status !== 'completed' || !/develop-(phase|spec)/.test(name)) return null;
  const r = rec.result || {};
  const start = Number(rec.startTime) || Date.parse(rec.timestamp) || 0;
  const at = start + (Number(rec.durationMs) || 0);
  if (/develop-spec/.test(name)) {
    const t = (r.tickets || []).find((x) => x && x.workdir && path.resolve(x.workdir) === top);
    if (!t) return null;
    const unverified = (t.run && t.run.verification === 'not-verified') || /^NO VERIFICADA/.test(String(t.reason || ''));
    return { at, unverified, what: `develop-spec, ticket ${t.id}: ${String(t.reason || '').split('\n')[0].slice(0, 240)}` };
  }
  if (dir !== slugOf(top)) return null;
  // Runs from before loops 1.12.1 carry no verification field: approved with a preflight that did not pass is the same thing.
  const unverified = r.verification === 'not-verified' || (r.verification === undefined && r.approved === true && r.preflightPassed === false);
  const summary = String((r.handoff && r.handoff.summary) || '').split('\n')[0].slice(0, 240);
  return { at, unverified, what: `develop-phase: ${summary}` };
}

function lastRun(mainRoot, top) {
  let best = null;
  for (const { file, dir } of runFiles(mainRoot)) {
    let rec;
    try { rec = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { continue; }
    const j = judge(rec, dir, top);
    if (j && (!best || j.at > best.at)) best = j;
  }
  return best;
}

function deny(reason) {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason },
  }));
}

function main(raw) {
  let p;
  try { p = JSON.parse(raw); } catch { return; }
  const command = p && p.tool_input && p.tool_input.command;
  if (typeof command !== 'string') return;
  const m = GIT_OP.exec(command);
  if (!m || BYPASS.test(command) || process.env.HARNESS_ALLOW_UNVERIFIED === '1') return;
  const dirArg = /-C\s+(\S+)/.exec(m[1]);
  const cwd = path.resolve(p.cwd || process.cwd(), dirArg ? dirArg[1] : '.');
  let top, mainRoot;
  try {
    top = path.resolve(git(cwd, ['rev-parse', '--show-toplevel']));
    mainRoot = path.dirname(git(cwd, ['rev-parse', '--path-format=absolute', '--git-common-dir']));
  } catch { return; }
  const run = lastRun(mainRoot, top);
  if (!run || !run.unverified) return;
  const op = m[2];
  let headAt = 0;
  try { headAt = Number(git(top, ['log', '-1', '--format=%ct'])) * 1000; } catch { /* no commit yet */ }
  if (op === 'commit' && !(run.at > headAt)) return;
  if (op === 'push') {
    let times = '';
    try { times = git(top, ['log', '--format=%ct', '-n', '200', '@{u}..HEAD']); } catch {
      try { times = git(top, ['log', '--format=%ct', '-n', '200', 'HEAD', '--not', '--remotes']); } catch { return; }
    }
    if (!times.split('\n').some((t) => Number(t) * 1000 > run.at)) return;
  }
  const when = new Date(run.at).toISOString().slice(0, 16).replace('T', ' ');
  deny(`harness-guards unverified-guard: git ${op} blocked — the last mission for this checkout (${when} UTC) ended NO VERIFICADA. ${run.what}. `
    + 'Make the preflight pass and run the mission again, or commit on purpose with HARNESS_ALLOW_UNVERIFIED=1 in front of the command.');
}

let raw = '';
process.stdin.on('data', (c) => { raw += c; });
process.stdin.on('end', () => { try { main(raw); } catch { /* never break git */ } process.exit(0); });
