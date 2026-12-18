#!/usr/bin/env node
// develop-spec-min.js — the waves loop with `claude-min --review` doing each ticket: one worker, one independent
// reviewer in a fresh context, one round of fixes. Same tickets, same waves and same merges as develop-spec, without
// the Workflow runtime and without the per-ticket seats (scout, analyst, two reviewers, preflight). Plain processes in
// sequence, so a mission on a headless machine has nothing that waits on a background task to be woken up.
//
// Usage (from the checkout the tickets merge into, on the branch they merge into):
//   node develop-spec-min.js --tickets <folder> [--confirmed] [--max-parallel 2] [--worktree-setup "<command>"]
//                            [--gate "<command>"] [--model claude-opus-5-5] [--effort medium] [--base-port 5400]
//                            [--run-dir <path>]
//   --confirmed       run the waves. Without it the tickets are read and the plan printed, nothing else
//   --worktree-setup  run in each new worktree before its ticket starts (`npm ci`, a `cp` of gitignored files)
//   --gate            the check a ticket must pass before it is committed and merged. Default: `bash .claude/verify.sh`
//                     when the repository has it; without either, a ticket lands on the reviewer's work alone
//   --base-port       ticket n of the run gets port base+n for any dev server it starts, so parallel tickets never meet
// Tickets: the format develop-spec reads (develop-spec-pi.js): `NN-slug.md`, `Status:` ready-for-agent | done | …,
// `Blocked by:` None or ids. A ticket lands as two commits on this branch: its merge, then its Status: done.
// A ticket that fails stays in its worktree under .claude/worktrees/ and is marked Status: blocked with the reason.
// claude-min is found through $CLAUDE_MIN, then PATH, then this repository's harness-guards/bin.
// Progress goes to stderr, prefixed [id]; the result goes to stdout as JSON. Exit 0 when every ticket landed, 1 when
// any did not, 2 on a usage error.

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { readTickets, planWaves, parallelismOf, setStatus } = require('./develop-spec-pi.js');

const DONE = 'done';
const READY = 'ready-for-agent';
const log = (line) => process.stderr.write(`${line}\n`);
const q = (v) => `'${String(v).replace(/'/g, "'\\''")}'`;

function parseArgs(argv) {
  const a = { tickets: '', confirmed: false, maxParallel: 2, worktreeSetup: null, gate: null, model: 'claude-opus-5-5', effort: 'medium', basePort: 5400, runDir: null };
  const value = (k, i) => { if (argv[i + 1] === undefined) throw new Error(`${k} needs a value`); return argv[i + 1]; };
  for (let i = 0; i < argv.length; i += 1) {
    const k = argv[i];
    if (k === '--confirmed') a.confirmed = true;
    else if (k === '--tickets') a.tickets = value(k, i++);
    else if (k === '--max-parallel') a.maxParallel = Number(value(k, i++));
    else if (k === '--worktree-setup') a.worktreeSetup = value(k, i++);
    else if (k === '--gate') a.gate = value(k, i++);
    else if (k === '--model') a.model = value(k, i++);
    else if (k === '--effort') a.effort = value(k, i++);
    else if (k === '--base-port') a.basePort = Number(value(k, i++));
    else if (k === '--run-dir') a.runDir = value(k, i++);
    else throw new Error(`unknown argument: ${k}`);
  }
  if (!a.tickets.trim()) throw new Error('--tickets is required');
  if (!Number.isInteger(a.maxParallel) || a.maxParallel < 1) throw new Error('--max-parallel must be a positive integer');
  if (!Number.isInteger(a.basePort) || a.basePort < 1024) throw new Error('--base-port must be a port number above 1023');
  return a;
}

function git(args, cwd) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return { code: r.status, out: (r.stdout || '').trim(), err: (r.stderr || '').trim() };
}

function findClaudeMin() {
  if (process.env.CLAUDE_MIN) return process.env.CLAUDE_MIN;
  const which = spawnSync('sh', ['-c', 'command -v claude-min'], { encoding: 'utf8' });
  if (which.status === 0 && which.stdout.trim()) return which.stdout.trim();
  // In this repository harness-guards sits next to harness-loops; in the plugin cache, under <marketplace>/<plugin>/<version>.
  const sibling = path.resolve(__dirname, '..', '..', 'harness-guards', 'bin', 'claude-min');
  if (fs.existsSync(sibling)) return sibling;
  const guards = path.resolve(__dirname, '..', '..', '..', 'harness-guards');
  const versions = fs.existsSync(guards) ? fs.readdirSync(guards).filter((v) => fs.existsSync(path.join(guards, v, 'bin', 'claude-min'))) : [];
  versions.sort((x, y) => x.localeCompare(y, undefined, { numeric: true }));
  return versions.length ? path.join(guards, versions.pop(), 'bin', 'claude-min') : null;
}

const print = (o) => { process.stdout.write(`${JSON.stringify(o, null, 2)}\n`); return o.handoff?.status === 'complete' ? 0 : 1; };

async function main() {
  let a;
  try { a = parseArgs(process.argv.slice(2)); } catch (e) { log(`develop-spec-min: ${e.message}`); return 2; }

  const top = git(['rev-parse', '--show-toplevel'], process.cwd());
  if (top.code !== 0) { log('develop-spec-min: not inside a git repository'); return 2; }
  const root = top.out;
  const ticketsDir = path.resolve(process.cwd(), a.tickets);
  const TICKETS = path.relative(root, ticketsDir);
  const { error, tickets } = readTickets(ticketsDir);
  if (error) { log(`develop-spec-min: ${error}`); return 2; }
  const byId = Object.fromEntries(tickets.map((t) => [t.id, t]));
  const plan = planWaves(tickets);
  const shape = parallelismOf(tickets, plan.waves, a.maxParallel);
  const branch = git(['branch', '--show-current'], root).out;
  const blocked = (summary, blocker) => print({ plan, shape, handoff: { status: 'blocked', summary, blocker } });

  if (!a.confirmed) {
    return print({ plan, shape, branch, handoff: { status: 'plan', summary: `${shape.summary}. Run again with --confirmed to start.` } });
  }
  const claudeMin = findClaudeMin();
  if (!claudeMin) return blocked('claude-min not found', 'Install harness-guards, put its bin/claude-min on PATH or set CLAUDE_MIN');
  if (!branch) return blocked('The checkout is not on a branch', 'Check out the branch the tickets merge into');
  const dirty = git(['status', '--porcelain', '--untracked-files=no'], root).out.split('\n').filter(Boolean);
  if (dirty.length) return blocked('The checkout has uncommitted changes', `Commit or stash them first: every ticket merges into this checkout (${dirty.slice(0, 5).join(' · ')})`);
  const untracked = git(['ls-files', '--others', '--exclude-standard', '--', ticketsDir], root).out.split('\n').filter(Boolean);
  if (untracked.length) return blocked('Ticket files are not committed', `Commit them first: each worktree is branched from HEAD (${untracked.join(', ')})`);
  if (!plan.waves.length) return blocked('No ticket is ready to start', [...plan.warnings, ...plan.notReady].join(' · ') || 'no ticket is ready-for-agent');

  const runDir = path.resolve(a.runDir || path.join(root, '.claude', 'spec-min-runs', new Date().toISOString().replace(/[:.]/g, '-')));
  fs.mkdirSync(runDir, { recursive: true });
  const exclude = path.resolve(root, git(['rev-parse', '--git-common-dir'], root).out, 'info', 'exclude');
  const ex = fs.existsSync(exclude) ? fs.readFileSync(exclude, 'utf8') : '';
  const add = ['.claude/worktrees/', '.claude/spec-min-runs/'].filter((l) => !ex.split('\n').includes(l));
  if (add.length) fs.appendFileSync(exclude, `${ex && !ex.endsWith('\n') ? '\n' : ''}${add.join('\n')}\n`);
  const gateFor = (wd) => a.gate || (fs.existsSync(path.join(wd, '.claude', 'verify.sh')) ? 'bash .claude/verify.sh' : null);

  // Every write to this checkout goes through one queue: two tickets that finish together never merge at once.
  let queue = Promise.resolve();
  const serial = (fn) => { const p = queue.then(fn); queue = p.catch(() => {}); return p; };
  const ticketPath = (t) => path.join(ticketsDir, t.file);
  const commitStatus = (t, status, comment) => {
    setStatus(ticketPath(t), status, comment);
    git(['add', '--', ticketPath(t)], root);
    const c = git(['commit', '-m', `chore(tickets): ${t.id} ${status}`], root);
    return c.code === 0 ? git(['rev-parse', '--short', 'HEAD'], root).out : null;
  };
  const slug = (t) => `${path.basename(ticketsDir)}-${t.id}`.replace(/[^A-Za-z0-9._-]+/g, '-');
  let started = 0;

  const ticketTask = (t, port) => `Implement ticket ${t.id} — ${t.title}. The ticket is ${TICKETS}/${t.file}: read it whole, `
    + 'and every rule or file it points to. Its acceptance criteria are the spec; do only what it asks. When it is done, '
    + `tick its boxes and add a short closing note of what you checked. If you start a dev server, use port ${port} and `
    + 'stop it when you finish. Do not commit, push or deploy: the loop commits and merges the ticket after you.';
  const runMin = (workdir, mode, task, name, id) => new Promise((resolve) => {
    const args = [...mode, '-p', '--model', a.model, '--effort', a.effort, '--permission-mode', 'auto', '--output-format', 'json', task];
    const out = fs.openSync(path.join(runDir, `${name}.json`), 'w');
    const child = spawn(claudeMin, args, { cwd: workdir, env: process.env, stdio: ['ignore', out, 'pipe'] });
    let buf = '';
    child.stderr.on('data', (c) => {
      buf += c;
      const lines = buf.split('\n');
      buf = lines.pop() || '';
      for (const l of lines) if (l.trim()) log(`[${id}] ${l}`);
    });
    child.on('error', (e) => resolve({ code: null, res: null, error: e.message }));
    child.on('close', (code) => {
      fs.closeSync(out);
      let res = null;
      try { res = JSON.parse(fs.readFileSync(path.join(runDir, `${name}.json`), 'utf8')); } catch { /* no result */ }
      resolve({ code, res });
    });
  });

  const gateRed = (wd) => {
    const gate = gateFor(wd);
    if (!gate) return null;
    const g = spawnSync('sh', ['-c', gate], { cwd: wd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    return g.status === 0 ? null : `gate \`${gate}\` is red (exit ${g.status}): ${`${g.stdout || ''}${g.stderr || ''}`.trim().split('\n').pop()}`;
  };

  // Called inside the queue: the checkout is never touched by two tickets at once.
  const tryLand = (t, br, workdir) => {
    if (git(['branch', '--show-current'], root).out !== branch) return { merged: false, conflicts: [], why: `committed on ${br}, not merged: the checkout is no longer on ${branch}` };
    const m = spawnSync('sh', ['-c', `git merge --no-ff ${q(br)} -m ${q(`merge: ${t.id} — ${t.title}`)}`], { cwd: root, encoding: 'utf8' });
    if (m.status !== 0) {
      const conflicts = git(['diff', '--name-only', '--diff-filter=U'], root).out.split('\n').filter(Boolean);
      git(['merge', '--abort'], root);
      return { merged: false, conflicts, why: `committed on ${br}, not merged: ${conflicts.length ? `conflict in ${conflicts.join(', ')} — merge it by hand` : `${m.stderr || m.stdout}`.trim().split('\n').pop()}` };
    }
    const hash = commitStatus(t, DONE, `merged by develop-spec-min from ${br}`);
    const rm = git(['worktree', 'remove', '--force', workdir], root);
    if (rm.code === 0) git(['branch', '-D', br], root);
    return { merged: true, conflicts: [], hash };
  };

  const resolveConflict = async (t, workdir, port) => {
    const m = git(['merge', '--no-ff', '--no-commit', branch], workdir);
    const files = git(['diff', '--name-only', '--diff-filter=U'], workdir).out.split('\n').filter(Boolean);
    if (m.code === 0 && !files.length) {
      const c = git(['commit', '--no-edit'], workdir);
      return c.code === 0 ? { ok: true, cost: 0 } : { ok: false, cost: 0, why: `merge commit failed: ${c.err.split('\n').pop()}` };
    }
    if (!files.length) { git(['merge', '--abort'], workdir); return { ok: false, cost: 0, why: `could not bring ${branch} in: ${m.err.split('\n').pop()}` }; }
    const task = `This worktree holds ticket ${t.id} (${TICKETS}/${t.file}). The branch ${branch} gained other tickets' work `
      + `since, and merging it in left conflict markers in: ${files.join(', ')}. Resolve every conflict so both sides' `
      + 'behaviour stays: read each side, and the tickets involved when it is unclear. Keep the change to the conflicted '
      + "lines and what they need to work together. Then run the project's check until it is green. If you start a dev "
      + `server, use port ${port} and stop it. Do not commit, abort the merge or switch branches: the loop commits the merge.`;
    const { res } = await runMin(workdir, [], task, `resolve-${t.id}`, t.id);
    const cost = res?.total_cost_usd ?? 0;
    const left = files.filter((f) => /^(<{7}|>{7}) /m.test(fs.existsSync(path.join(workdir, f)) ? fs.readFileSync(path.join(workdir, f), 'utf8') : ''));
    if (left.length) { git(['merge', '--abort'], workdir); return { ok: false, cost, why: `conflict markers left in ${left.join(', ')}` }; }
    const red = gateRed(workdir);
    if (red) { git(['merge', '--abort'], workdir); return { ok: false, cost, why: `${red} after resolving the conflict` }; }
    git(['add', '-A'], workdir);
    const c = git(['commit', '--no-edit'], workdir);
    return c.code === 0 ? { ok: true, cost } : { ok: false, cost, why: `merge commit failed: ${c.err.split('\n').pop()}` };
  };

  const runTicket = async (t) => {
    const br = `spec-min/${slug(t)}`;
    const workdir = path.join(root, '.claude', 'worktrees', slug(t));
    const port = a.basePort + (started += 1);
    const fail = async (why) => {
      await serial(() => commitStatus(t, 'blocked', `develop-spec-min: ${why.slice(0, 300)} — worktree kept at ${workdir}`));
      log(`[${t.id}] blocked: ${why}`);
      return { id: t.id, status: 'blocked', reason: why, workdir };
    };
    // A ticket whose branch already holds its work (a run stopped at the merge, then the ticket set back to
    // ready-for-agent) goes straight to landing: the work is not done twice.
    const ahead = git(['rev-list', '--count', `HEAD..${br}`], root);
    const kept = ahead.code === 0 && Number(ahead.out) > 0 && fs.existsSync(workdir)
      && !git(['status', '--porcelain'], workdir).out;
    let cost = 0;
    let review = 'kept';
    let steps = null;
    if (kept) {
      log(`[${t.id}] its branch ${br} already holds the work: landing it`);
    } else {
      const wt = await serial(() => git(['worktree', 'add', '-b', br, workdir, 'HEAD'], root));
      if (wt.code !== 0) return fail(`could not create the worktree: ${wt.err.split('\n').pop()}`);
      log(`[${t.id}] started in ${workdir} (port ${port})`);
      if (a.worktreeSetup) {
        const s = spawnSync('sh', ['-c', a.worktreeSetup], { cwd: workdir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
        if (s.status !== 0) return fail(`worktree setup failed (exit ${s.status}): ${`${s.stderr || ''}${s.stdout || ''}`.trim().split('\n').pop()}`);
      }
      const { code, res, error: err } = await runMin(workdir, ['--review'], ticketTask(t, port), `ticket-${t.id}`, t.id);
      if (!res) return fail(err || `claude-min exited ${code} with no result`);
      review = /VERDICT:\s*FIX/.test(res.review || '') ? 'fix' : /VERDICT:\s*CLEAN/.test(res.review || '') ? 'clean' : 'none';
      cost = res.total_cost_usd ?? 0;
      steps = res.steps;
      const red = gateRed(workdir);
      if (red) return { ...(await fail(`${red} after the work`)), cost, review };
      git(['add', '-A'], workdir);
      if (!git(['diff', '--cached', '--name-only'], workdir).out) return { ...(await fail('the work changed no file')), cost, review };
      const c = git(['commit', '-m', `feat(${path.basename(ticketsDir)}): ${t.id} — ${t.title}`], workdir);
      if (c.code !== 0) return { ...(await fail(`commit failed: ${c.err.split('\n').pop()}`)), cost, review };
    }
    let land = await serial(() => tryLand(t, br, workdir));
    if (!land.merged && land.conflicts.length) {
      // Another ticket landed first and touched the same lines: bring this branch up to date in its own worktree, let
      // one claude-min run (no reviewer) join both sides, check the gate, commit the merge, and try once more.
      log(`[${t.id}] conflict in ${land.conflicts.join(', ')}: resolving in its worktree`);
      const r = await resolveConflict(t, workdir, port);
      cost += r.cost;
      if (r.ok) land = await serial(() => tryLand(t, br, workdir));
      else land = { merged: false, conflicts: land.conflicts, why: `committed on ${br}, not merged: ${r.why}` };
    }
    if (!land.merged) return { ...(await fail(land.why)), cost, review };
    log(`[${t.id}] landed ${land.hash} (review ${review}, $${cost.toFixed(2)})`);
    return { id: t.id, status: DONE, hash: land.hash, cost, review, steps };
  };

  // The frontier is every ready ticket whose blockers are all done; when a slot frees, it is recomputed. A blocked
  // ticket keeps its dependents waiting and the rest of the graph goes on.
  const state = Object.fromEntries(tickets.map((t) => [t.id, t.status]));
  const results = {};
  const running = new Map();
  for (;;) {
    for (const t of tickets) {
      if (running.size >= a.maxParallel) break;
      if (state[t.id] !== READY || running.has(t.id)) continue;
      if (!t.blockedBy.every((b) => state[b] === DONE)) continue;
      if (t.migration && [...running.keys()].some((id) => byId[id].migration)) continue;
      state[t.id] = 'running';
      running.set(t.id, runTicket(t).then((r) => { results[t.id] = r; state[t.id] = r.status; running.delete(t.id); }));
    }
    if (!running.size) break;
    await Promise.race(running.values());
  }

  const landed = tickets.filter((t) => state[t.id] === DONE && results[t.id]);
  const stuck = tickets.filter((t) => state[t.id] === 'blocked');
  const waiting = tickets.filter((t) => state[t.id] === READY);
  const cost = Object.values(results).reduce((s, r) => s + (r.cost || 0), 0);
  const allDone = !stuck.length && !waiting.length;
  return print({
    plan, shape, runDir, branch, cost_usd: Number(cost.toFixed(2)),
    tickets: tickets.map((t) => ({ id: t.id, title: t.title, status: state[t.id], ...(results[t.id] ? { hash: results[t.id].hash ?? null, review: results[t.id].review ?? null, cost_usd: results[t.id].cost ?? null, reason: results[t.id].reason ?? null, workdir: results[t.id].workdir ?? null } : {}) })),
    handoff: allDone
      ? { status: 'complete', summary: `${landed.length} ticket(s) landed on ${branch}`, evidence: landed.map((t) => `${t.id} merged ${results[t.id].hash}`) }
      : { status: 'blocked', summary: `${landed.length} landed, ${stuck.length} blocked, ${waiting.length} waiting`, evidence: landed.map((t) => `${t.id} merged ${results[t.id].hash}`), blocker: stuck.map((t) => `${t.id}: ${results[t.id]?.reason}`).join(' · ') || 'tickets left waiting on a blocked one' },
  });
}

if (require.main === module) {
  main().then((code) => process.exit(code), (e) => { log(`develop-spec-min: ${e.stack || e}`); process.exit(1); });
}

module.exports = { parseArgs, findClaudeMin };
