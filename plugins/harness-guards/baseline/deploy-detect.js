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
      native: 'Workers Builds (dashboard → Settings → Builds): set the production branch to main and turn off non-production branch builds, or disconnect it when CI deploys',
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
    const onBlock = (text.match(/^on:[\s\S]*?(?=^\S)/m) || [text])[0];
    if (/\bpush\b/.test(onBlock) && !/branches(-ignore)?\s*:/.test(onBlock)) {
      hazards.push(`${rel} runs on every push: a backup/* or claude/* push starts it (limit push to branches: [main])`);
    }
  }
  if (vercel.length && !/backup\/\*\*/.test(read('vercel.json'))) {
    hazards.push('vercel.json does not stop previews of backup/** and claude/**: add "git": { "deploymentEnabled": { "backup/**": false, "claude/**": false } }');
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
