#!/usr/bin/env node
// deploy-detect — says where a project deploys and what `.claude/deploy.sh` should run, for /harness-guards:catch-up.
// It reads files only: no network, no command run, nothing written.
//
//   node deploy-detect.js [dir] [--json]
//
// The contract every project gets: `.claude/deploy.sh` holds the one way it deploys, and CI runs it after the gate,
// on push to main only. Cloudflare, Vercel, Netlify, Fly or a server of yours only changes what is inside the script
// and which secrets CI needs. What it finds:
//   targets         each provider the files point at, with the evidence, the deploy command and the secrets it needs
//   packageScript   a `deploy` script already in package.json (the project's own word on how it deploys wins)
//   deployScript    whether .claude/deploy.sh already exists
//   workflows       workflows that already deploy (a second deploy path is a double deploy)
//   hazards         things that would build or deploy a branch that is not main (backup/*, claude/*)

'use strict';

const fs = require('node:fs');
const path = require('node:path');

const args = process.argv.slice(2);
const json = args.includes('--json');
const dir = path.resolve(args.find((a) => !a.startsWith('--')) || process.cwd());
const has = (f) => fs.existsSync(path.join(dir, f));
const read = (f) => { try { return fs.readFileSync(path.join(dir, f), 'utf8'); } catch { return ''; } };

function packageManager() {
  if (has('pnpm-lock.yaml')) return { name: 'pnpm', exec: 'pnpm exec', run: 'pnpm run', install: 'pnpm install --frozen-lockfile' };
  if (has('bun.lockb') || has('bun.lock')) return { name: 'bun', exec: 'bunx', run: 'bun run', install: 'bun install --frozen-lockfile' };
  if (has('yarn.lock')) return { name: 'yarn', exec: 'yarn', run: 'yarn run', install: 'yarn install --frozen-lockfile' };
  if (has('package.json')) return { name: 'npm', exec: 'npx', run: 'npm run', install: 'npm ci' };
  return null;
}

// Whether a workflow's push trigger runs on any branch, read by indentation (no YAML library in a baseline script).
// Returns a reason, or null. `on: push`, `on: [push, …]`, a `push:` with no `branches:` of its own, and a branches
// filter of `**` or `*` all run everywhere; a push with only `tags:` runs on no branch.
function pushRunsOnEveryBranch(text) {
  const lines = text.replace(/\r/g, '').split('\n').map((l) => l.replace(/\s+#.*$/, ''));
  const onIdx = lines.findIndex((l) => /^(on|"on"|'on'|true):/.test(l));
  if (onIdx < 0) return null;
  const inline = lines[onIdx].replace(/^[^:]+:\s*/, '');
  if (inline) return /\bpush\b/.test(inline) ? 'runs on every push' : null;
  const block = [];
  for (let i = onIdx + 1; i < lines.length && (lines[i] === '' || /^\s/.test(lines[i])); i++) block.push(lines[i]);
  if (block.some((l) => /^\s+-\s*['"]?push['"]?\s*$/.test(l))) return 'runs on every push';
  const p = block.findIndex((l) => /^\s+push:/.test(l));
  if (p < 0) return null;
  const indent = block[p].match(/^\s*/)[0].length;
  const sub = [];
  for (let i = p + 1; i < block.length && (block[i].trim() === '' || block[i].match(/^\s*/)[0].length > indent); i++) sub.push(block[i]);
  const body = sub.join('\n');
  const branches = body.match(/^\s+branches:[ \t]*(.*)$/m);
  if (branches) {
    const rest = body.slice(body.indexOf(branches[0]) + branches[0].length).split('\n').slice(1);
    const items = [];
    for (const l of rest) { if (/^\s+-/.test(l)) items.push(l.replace(/^\s+-\s*/, '')); else if (l.trim()) break; }
    const values = (branches[1] ? branches[1].replace(/[[\]]/g, '').split(',') : items)
      .map((v) => v.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
    return values.some((v) => v === '**' || v === '*') ? 'runs on every branch (branches: **)' : null;
  }
  if (/^\s+branches-ignore:/m.test(body)) {
    return /backup\/\*\*/.test(body) && /claude\/\*\*/.test(body) ? null : 'ignores some branches but not backup/** and claude/**';
  }
  if (/^\s+tags(-ignore)?:/m.test(body)) return null;
  return 'runs on every push';
}

function detect() {
  const pm = packageManager();
  const x = pm ? pm.exec : 'npx';
  const targets = [];
  const wrangler = ['wrangler.toml', 'wrangler.json', 'wrangler.jsonc'].find(has);
  if (wrangler) {
    const pages = /pages_build_output_dir/.test(read(wrangler));
    targets.push({
      provider: pages ? 'cloudflare-pages' : 'cloudflare-workers',
      evidence: [wrangler],
      command: pages ? `${x} wrangler pages deploy` : `${x} wrangler deploy`,
      secrets: ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID'],
      native: pages ? 'Pages Git integration: set preview deployments to none, or disconnect it when CI deploys' : 'Workers Builds (dashboard → Settings → Builds): set the production branch to main and turn off non-production branch builds, or disconnect it when CI deploys',
    });
  }
  const vercel = ['vercel.json', '.vercel/project.json'].filter(has);
  if (vercel.length) {
    targets.push({
      provider: 'vercel',
      evidence: vercel,
      command: `${x} vercel pull --yes --environment=production --token "$VERCEL_TOKEN" && ${x} vercel build --prod --token "$VERCEL_TOKEN" && ${x} vercel deploy --prebuilt --prod --token "$VERCEL_TOKEN"`,
      secrets: ['VERCEL_TOKEN', 'VERCEL_ORG_ID', 'VERCEL_PROJECT_ID'],
      native: 'the Vercel Git integration deploys main by itself; then CI must not deploy too, and vercel.json must stop previews of backup/** and claude/**',
    });
  }
  if (has('netlify.toml')) {
    targets.push({ provider: 'netlify', evidence: ['netlify.toml'], command: `${x} netlify deploy --prod`, secrets: ['NETLIFY_AUTH_TOKEN', 'NETLIFY_SITE_ID'], native: 'Netlify builds from Git by itself; same rule as Vercel' });
  }
  if (has('fly.toml')) {
    targets.push({ provider: 'fly', evidence: ['fly.toml'], command: 'flyctl deploy --remote-only', secrets: ['FLY_API_TOKEN'], native: null });
  }
  const compose = ['compose.yaml', 'compose.yml', 'docker-compose.yml', 'docker-compose.yaml'].filter(has);
  if (compose.length) {
    targets.push({
      provider: 'server-docker',
      evidence: [...compose, ...(has('Dockerfile') ? ['Dockerfile'] : [])],
      command: 'docker compose up -d --build --remove-orphans',
      secrets: [],
      native: null,
      note: 'on the server itself, through a self-hosted runner there labelled after it (no SSH key in GitHub); from another machine: ssh "$DEPLOY_HOST" with DEPLOY_SSH_KEY',
    });
  } else if (has('Dockerfile') && !targets.length) {
    targets.push({ provider: 'server-docker', evidence: ['Dockerfile'], command: null, secrets: [], native: null, note: 'a Dockerfile and no compose file: ask how the image is run on the server' });
  }

  let packageScript = null;
  try { packageScript = JSON.parse(read('package.json') || '{}').scripts?.deploy || null; } catch { /* not JSON */ }

  const wfDir = path.join(dir, '.github', 'workflows');
  const workflows = [];
  const hazards = [];
  for (const f of (fs.existsSync(wfDir) ? fs.readdirSync(wfDir) : []).filter((n) => /\.ya?ml$/.test(n))) {
    const text = read(path.join('.github', 'workflows', f));
    const rel = `.github/workflows/${f}`;
    if (/wrangler|vercel|netlify|flyctl|\bdeploy\b/i.test(text.replace(/^\s*#.*$/gm, ''))) workflows.push(rel);
    const why = pushRunsOnEveryBranch(text);
    if (why) hazards.push(`${rel} ${why}: a backup/* or claude/* push starts it (limit push to branches: [main])`);
  }
  // deploymentEnabled: false turns off Git builds of every branch (CI deploys instead): stricter than the per-branch form.
  const enabled = (() => { try { return JSON.parse(read('vercel.json') || '{}').git?.deploymentEnabled ?? {}; } catch { return {}; } })();
  if (vercel.length && enabled !== false && !(enabled['backup/**'] === false && enabled['claude/**'] === false)) {
    hazards.push('vercel.json does not stop previews of backup/** and claude/**: add "git": { "deploymentEnabled": { "backup/**": false, "claude/**": false } }');
  }
  // A dashboard integration cannot be seen from the files: name the setting once per host that has one.
  if (targets.some((t) => t.provider === 'cloudflare-workers')) {
    hazards.push('if Cloudflare Workers Builds is connected to this repository, it builds every branch: set the production branch to main and turn off non-production branch builds');
  }
  if (targets.some((t) => t.provider === 'cloudflare-pages')) {
    hazards.push('if this Pages project builds from Git, it deploys a preview of every branch: set preview deployments to none');
  }
  if (targets.some((t) => t.provider === 'netlify')) {
    hazards.push('if Netlify builds from Git, it builds branch deploys: limit them to main');
  }
  return { dir, packageManager: pm && pm.name, targets, packageScript, deployScript: has('.claude/deploy.sh'), workflows, hazards };
}

const r = detect();
if (json) {
  process.stdout.write(`${JSON.stringify(r, null, 2)}\n`);
} else {
  const out = [`deploy-detect · ${r.dir}`];
  if (!r.targets.length) out.push('no deploy target found in the files: ask the operator where this project runs');
  for (const t of r.targets) {
    out.push(`- ${t.provider} (${t.evidence.join(', ')}): ${t.command || 'command unknown'}`);
    if (t.secrets.length) out.push(`  CI secrets: ${t.secrets.join(', ')}`);
    if (t.native) out.push(`  native route: ${t.native}`);
    if (t.note) out.push(`  ${t.note}`);
  }
  if (r.packageScript) out.push(`package.json deploy script: ${r.packageScript}`);
  out.push(`.claude/deploy.sh: ${r.deployScript ? 'present' : 'missing'}`);
  if (r.workflows.length) out.push(`workflows that already deploy: ${r.workflows.join(', ')}`);
  for (const h of r.hazards) out.push(`! ${h}`);
  process.stdout.write(`${out.join('\n')}\n`);
}
