#!/usr/bin/env node
// secret-file-guard — PreToolUse hook for Bash, Read, Edit, Write, Grep and Glob.
// Denies any tool call that names a file listed as secret, so an agent cannot read it with `cat`, `node -e`, a Read
// call or a glob that happens to match it. The project's own code may still read the file at run time (a dev server
// started with the file's path in an env var is denied too, because the path is in the command).
//
// The list is the union of two plain-text files, one entry per line, `#` starts a comment:
//   ~/.claude/secret-files            machine-wide (files outside any repo, e.g. a token next to a backend checkout)
//   <repo>/.claude/secret-files       per project, committed with it
// An entry is a file name (`origin_secret`), a path whose last part is compared (`../gcp/work/origin_secret`), or a
// glob on the file name (`*.pem`, `service-account*.json`).
//
// Limits: it reads the command text, so a name built at run time (`cat orig""in_secret`, base64, a script file that
// opens it) gets through. It stops the agent from naming the file; it is not a sandbox.

'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const globRe = (g) => new RegExp(`^${g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]')}$`);
const hasGlob = (s) => /[*?[]/.test(s);

function readList(file) {
  try {
    return fs.readFileSync(file, 'utf8').split('\n').map((l) => l.replace(/#.*/, '').trim()).filter(Boolean)
      .map((l) => path.basename(l));
  } catch {
    return [];
  }
}

function entries(cwd) {
  const top = spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd, encoding: 'utf8' });
  const root = top.status === 0 ? top.stdout.trim() : cwd;
  const home = process.env.HARNESS_SECRET_FILES_HOME || path.join(os.homedir(), '.claude', 'secret-files');
  return [...new Set([...readList(home), ...readList(path.join(root, '.claude', 'secret-files'))])];
}

// A glob in the command counts only with 3 or more literal characters: `cat *` is not aimed at a secret.
// Words of a command or path: split on whitespace, quotes, shell operators and `=`, then each word's last path part.
const words = (text) => text.split(/[\s'"`=;|&()<>,]+/).filter(Boolean).map((w) => w.replace(/\/+$/, '').split('/').pop());

function hit(text, list) {
  const ws = words(text);
  for (const e of list) {
    if (hasGlob(e)) {
      if (ws.some((w) => globRe(e).test(w))) return e;
    } else if (text.includes(e)) {
      return e;
    } else if (ws.some((w) => hasGlob(w) && w.replace(/[*?[\]]/g, '').length >= 3 && globRe(w).test(e))) {
      return e;
    }
  }
  return null;
}

function main(raw) {
  let p;
  try { p = JSON.parse(raw); } catch { return; }
  const i = p?.tool_input ?? {};
  const text = [i.command, i.file_path, i.path, i.pattern, i.glob].filter((v) => typeof v === 'string').join(' ');
  if (!text) return;
  const list = entries(p.cwd || process.cwd());
  if (!list.length) return;
  const e = hit(text, list);
  if (!e) return;
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: `harness-guards secret-file-guard: blocked, the call names a file listed as secret (${e}). `
        + 'Work without it: a test or a dev run can point the variable at a missing file. If you need it, ask the user.',
    },
  }));
}

if (require.main === module) {
  let raw = '';
  process.stdin.on('data', (c) => { raw += c; });
  process.stdin.on('end', () => { main(raw); process.exit(0); });
}

module.exports = { hit, words };
