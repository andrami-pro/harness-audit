#!/usr/bin/env node
// ci-watch — SessionStart hook: brings GitHub's verdict on main back into the session. It reads `owner/repo` from
// the `origin` remote (never from `gh repo set-default`: in a fork, gh without -R answers for the upstream), runs
// `gh run list -R owner/repo --branch main`, appends each completed run once to ~/.claude/ci-log.ndjson, and says
// one line when the latest verdict of any workflow on main is red. PostToolUse(Bash): after a `git push`, it notes
// HEAD in ~/.claude/ci-pending.ndjson for the next session start; that path never calls gh.
//
// Only a fresh session (source startup) checks; resume, compact and clear do not.
// No `gh`, no GitHub origin, not a git repo, gh failing or slow: silence, exit 0. It never blocks a session.
// Test overrides: HARNESS_CI_LOG, HARNESS_CI_PENDING, HARNESS_GH (the gh binary).

'use strict';

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const HOME = os.homedir();
const LOG = process.env.HARNESS_CI_LOG || path.join(HOME, '.claude', 'ci-log.ndjson');
const PENDING = process.env.HARNESS_CI_PENDING || path.join(HOME, '.claude', 'ci-pending.ndjson');
const GH = process.env.HARNESS_GH || 'gh';
// A cancelled, skipped or neutral run says nothing about main's health; the newest run that does is the verdict.
const NO_VERDICT = new Set(['cancelled', 'skipped', 'neutral']);

// owner/repo from a GitHub remote URL (ssh, scp-like or https), or null for anything else.
function parseOrigin(url) {
  const m = /^(?:git@github\.com:|ssh:\/\/git@github\.com\/|https:\/\/(?:[^@/]+@)?github\.com\/)([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(String(url || '').trim());
  return m ? `${m[1]}/${m[2]}` : null;
}

const readNdjson = (f) => {
  let text = '';
  try { text = fs.readFileSync(f, 'utf8'); } catch { return []; }
  return text.split('\n').flatMap((l) => { try { return l.trim() ? [JSON.parse(l)] : []; } catch { return []; } });
};

// One record per completed run, keyed repo+sha+workflow+conclusion, oldest first: a rerun that turns a failure green
// adds its own row, which the panel (latest row per sha) then reads as green. ts is when the run started, so the log
// reads as a timeline of main however late a session got to see it. Shape is a contract with harness-panel.
function appendLog(repo, runs) {
  const key = (r) => `${r.repo}\t${r.sha}\t${r.workflow}\t${r.conclusion}`;
  const seen = new Set(readNdjson(LOG).map(key));
  const fresh = [];
  for (const run of [...runs].reverse()) {
    if (run.status !== 'completed') continue;
    const rec = {
      ts: run.createdAt, repo, branch: 'main', sha: run.headSha, workflow: run.workflowName, conclusion: run.conclusion,
      minutes: Math.round((Date.parse(run.updatedAt) - Date.parse(run.createdAt)) / 6000) / 10,
    };
    if (!Number.isFinite(rec.minutes)) rec.minutes = null;
    if (seen.has(key(rec))) continue;
    seen.add(key(rec));
    fresh.push(JSON.stringify(rec));
  }
  if (!fresh.length) return;
  fs.mkdirSync(path.dirname(LOG), { recursive: true });
  fs.appendFileSync(LOG, `${fresh.join('\n')}\n`);
}

const sh = (cmd, args, timeout) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout }).trim();

function session(p) {
  const cwd = p.cwd || process.cwd();
  let repo;
  try { repo = parseOrigin(sh('git', ['-C', cwd, 'remote', 'get-url', 'origin'], 3000)); } catch { return; }
  if (!repo) return;
  let runs;
  try {
    runs = JSON.parse(sh(GH, ['run', 'list', '-R', repo, '--branch', 'main', '--limit', '20',
      '--json', 'headSha,workflowName,conclusion,status,createdAt,updatedAt'], 6000));
  } catch { return; }
  if (!Array.isArray(runs)) return;
  runs.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  try { appendLog(repo, runs); settlePending(repo, runs); } catch { /* the notice matters more than the log */ }
  // The verdict is per workflow: a green CodeQL on the same push must not hide a red CI. Main is red when the latest
  // verdict of any workflow is; the newest such run is named, and «desde» is where that workflow's own streak began.
  const verdicts = runs.filter((r) => r.status === 'completed' && !NO_VERDICT.has(r.conclusion));
  const latest = new Map();
  for (const r of verdicts) if (!latest.has(r.workflowName)) latest.set(r.workflowName, r);
  const red = [...latest.values()].find((r) => r.conclusion !== 'success');
  if (!red) return;
  let first = red;
  for (const r of verdicts.filter((v) => v.workflowName === red.workflowName)) { if (r.conclusion === 'success') break; first = r; }
  const line = `CI rojo en main: ${red.workflowName} en ${String(red.headSha).slice(0, 7)}, desde ${String(first.createdAt).slice(0, 10)}`;
  process.stdout.write(JSON.stringify({ systemMessage: line, hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: line } }));
}

// A pushed sha whose run now has a result is no longer pending. One never seen on main (a branch push) ages out.
function settlePending(repo, runs) {
  const done = new Set(runs.filter((r) => r.status === 'completed').map((r) => r.headSha));
  const all = readNdjson(PENDING);
  const old = Date.now() - 14 * 86400000;
  const keep = all.filter((x) => !(x.repo === repo && done.has(x.sha)) && Date.parse(x.ts) >= old);
  if (keep.length === all.length) return;
  fs.writeFileSync(PENDING, keep.map((x) => `${JSON.stringify(x)}\n`).join(''));
}

// PostToolUse(Bash): after a `git push`, note HEAD so the next session start looks for its run. Local only: no gh.
const PUSH = /(?:^|[;&|(]\s*)git\s+(?:-C\s+\S+\s+|-c\s+\S+\s+|--?[\w-]+(?:=\S+)?\s+)*push\b/;
function pushed(p) {
  const m = p.tool_name === 'Bash' && PUSH.exec(String((p.tool_input && p.tool_input.command) || ''));
  if (!m) return;
  // `git -C <dir> push` pushes <dir>'s repo, not the session folder's.
  const dirArg = /\s-C\s+(\S+)/.exec(m[0]);
  const cwd = dirArg ? path.resolve(p.cwd || process.cwd(), dirArg[1]) : (p.cwd || process.cwd());
  const repo = parseOrigin(sh('git', ['-C', cwd, 'remote', 'get-url', 'origin'], 3000));
  if (!repo) return;
  const sha = sh('git', ['-C', cwd, 'rev-parse', 'HEAD'], 3000);
  if (readNdjson(PENDING).some((x) => x.repo === repo && x.sha === sha)) return;
  fs.mkdirSync(path.dirname(PENDING), { recursive: true });
  fs.appendFileSync(PENDING, `${JSON.stringify({ ts: new Date().toISOString(), repo, sha })}\n`);
}

function hook(raw) {
  let p;
  try { p = JSON.parse(raw); } catch { return; }
  if (!p) return;
  if (p.hook_event_name === 'SessionStart' && (!p.source || p.source === 'startup')) session(p);
  else if (p.hook_event_name === 'PostToolUse') pushed(p);
}

module.exports = { parseOrigin };

if (require.main === module) {
  let raw = '';
  process.stdin.on('data', (c) => { raw += c; });
  process.stdin.on('end', () => { try { hook(raw); } catch { /* never fail a session */ } process.exit(0); });
}
