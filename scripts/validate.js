#!/usr/bin/env node
// validate.js — the package's own preflight gate.
// A methodology that preaches executable rubrics must be able to say no to itself.
// Run: node scripts/validate.js   (exit 0 = releasable, non-zero = fix first)

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const results = [];
// Three states, not two. A check that could not run is not a check that passed: counting it green is
// how a gate reports "all clear" over ground nobody looked at. `skip(reason)` renders ⊘ and is excluded
// from the pass count, so the summary can never claim coverage it does not have.
class Skipped extends Error {}
const skip = (reason) => { throw new Skipped(reason); };
// VALIDATE_ONLY=<text> runs only the checks whose name contains it: one check in seconds while working on it.
// The full run is still what says the repository is green.
const ONLY = process.env.VALIDATE_ONLY;
const check = (name, fn) => {
  if (ONLY && !name.includes(ONLY)) return;
  try {
    const detail = fn();
    results.push({ name, state: 'pass', detail: detail || '' });
  } catch (e) {
    if (e instanceof Skipped) results.push({ name, state: 'skip', detail: e.message });
    else results.push({ name, state: 'fail', detail: e.message.split('\n')[0] });
  }
};
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const mustExist = (rel) => { if (!fs.existsSync(path.join(ROOT, rel))) throw new Error(`${rel} missing`); };
const globMd = (dir) => {
  const abs = path.join(ROOT, dir);
  if (!fs.existsSync(abs)) return [];
  return fs.readdirSync(abs).filter((f) => f.endsWith('.md')).map((f) => path.join(dir, f)).sort();
};
const walk = (dir) => {
  const abs = path.join(ROOT, dir);
  if (!fs.existsSync(abs)) return [];
  return fs.readdirSync(abs, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]))
    .sort();
};
// Three plugins in one marketplace (PRD-004 D1). Each installs alone, so each check reads the plugin that
// ships the file; the helpers below read the shipped set across all three.
const PLUGINS = ['harness-audit', 'harness-loops', 'harness-guards'];
const LOOPS = 'plugins/harness-loops';
// Where each disclosure lives since the READMEs were split (PRD-004 step 5): the root README is for a newcomer,
// each plugin README for its own job, docs/ for the detail no README has room for.
const READMES = ['README.md', ...PLUGINS.map((p) => `plugins/${p}/README.md`)];
const AUDIT_README = 'plugins/harness-audit/README.md';
const LOOPS_README = 'plugins/harness-loops/README.md';
const COMPAT_DOC = 'docs/compatibility.md';
const commandsMd = () => PLUGINS.flatMap((p) => globMd(`plugins/${p}/commands`)).sort();
const agentsMd = () => PLUGINS.flatMap((p) => globMd(`plugins/${p}/agents`)).sort();
const commandPath = (name) => commandsMd().find((f) => path.basename(f) === `${name}.md`) || `commands/${name}.md`;
// Hook script paths are relative to the plugin that installs them (${CLAUDE_PLUGIN_ROOT}).
const hookManifests = () => PLUGINS
  .map((p) => `plugins/${p}/hooks/hooks.json`)
  .filter((rel) => fs.existsSync(path.join(ROOT, rel)))
  .map((rel) => ({ rel, dir: path.dirname(path.dirname(rel)), hooks: JSON.parse(read(rel)).hooks || {} }));
const slugOfPath = (p) => p.replace(/[/.]/g, '-');
const hasFrontmatterField = (rel, field) => {
  const s = read(rel);
  if (!/^---\n/.test(s)) throw new Error(`${rel} missing frontmatter`);
  const fm = s.split('---')[1] ?? '';
  // `\s` spans the newline: `field:\s*\S+` reads the NEXT key's name as this field's value.
  if (!new RegExp(`^${field}:[ \\t]*\\S`, 'm').test(fm)) throw new Error(`${rel} frontmatter missing ${field}`);
};

check('every plugin.json valid + required fields', () => {
  return PLUGINS.map((name) => {
    const p = JSON.parse(read(`plugins/${name}/.claude-plugin/plugin.json`));
    for (const f of ['name', 'description', 'version']) if (!p[f]) throw new Error(`plugins/${name}: missing field: ${f}`);
    if (p.name !== name) throw new Error(`plugins/${name}/.claude-plugin/plugin.json names itself '${p.name}'`);
    return `${p.name}@${p.version}`;
  }).join(' · ');
});

check('marketplace.json valid + lists the three plugins, each at its own folder', () => {
  const m = JSON.parse(read('.claude-plugin/marketplace.json'));
  if (!m.name) throw new Error('missing field: name');
  const listed = (m.plugins || []).map((p) => `${p.name}=${p.source}`).sort();
  const expected = PLUGINS.map((p) => `${p}=./plugins/${p}`).sort();
  if (listed.join() !== expected.join()) throw new Error(`plugins[] is ${listed.join(', ')}; expected ${expected.join(', ')}`);
  return listed.join(' · ');
});

// What each plugin ships, pinned. The union is what the single plugin shipped at 2.9.0 — one skill, six
// commands, seven agents, seven hook scripts — plus sync-workflows (PRD-004 step 2), so the split moved
// files and dropped none.
const SPLIT = {
  'harness-audit': { skills: ['harness-audit'], commands: [], agents: [], hooks: [] },
  'harness-loops': {
    skills: [],
    commands: ['iterate', 'orchestrate', 'review-loop', 'skill-loop'],
    agents: ['correctness-critic', 'domain-critic', 'process-optimizer', 'safety-critic', 'scorer', 'skill-improver', 'style-critic'],
    hooks: ['jev-nudge', 'prompt-router', 'sync-workflows'],
  },
  'harness-guards': {
    skills: [],
    commands: ['catch-up', 'dashboard-harness', 'integrate', 'review-only', 'session-review'],
    agents: [],
    hooks: ['baseline-check', 'block-no-verify', 'ci-watch', 'destructive-guard', 'git-sync', 'loop-telemetry', 'project-gate', 'quota-watch', 'repeat-tool-guard', 'secret-file-guard', 'secret-scan', 'unverified-guard', 'weekly-review'],
  },
};
// A module two plugins need ships in each of them, byte for byte; the first plugin listed holds the
// copy you edit.
const SHARED = {
  'scripts/model-lineup.js': ['harness-audit', 'harness-loops', 'harness-guards'],
  'scripts/skill-inventory.js': ['harness-guards', 'harness-loops'],
};
// model-lineup.js loads these only for its `advise` and `ui` subcommands, which only harness-audit's
// bin/lineup and bin/lineup-advise call. The copies in the other plugins never reach them.
const LAZY_REQUIRES = { 'model-lineup.js': new Set(['lineup-advise.js', 'lineup-ui.js']) };

const listDir = (abs) => { try { return fs.readdirSync(abs, { withFileTypes: true }); } catch { return []; } };
const walkAbs = (abs) => listDir(abs)
  .flatMap((e) => (e.isDirectory() ? walkAbs(path.join(abs, e.name)) : [path.join(abs, e.name)]));

function componentsOf(dir) {
  const names = (sub, keep) => listDir(path.join(dir, sub)).filter(keep).map((e) => e.name.replace(/\.md$/, '')).sort();
  const manifest = path.join(dir, 'hooks', 'hooks.json');
  const hookText = fs.existsSync(manifest) ? fs.readFileSync(manifest, 'utf8') : '';
  return {
    skills: names('skills', (e) => e.isDirectory() && fs.existsSync(path.join(dir, 'skills', e.name, 'SKILL.md'))),
    commands: names('commands', (e) => e.name.endsWith('.md')),
    agents: names('agents', (e) => e.name.endsWith('.md')),
    hooks: [...new Set((hookText.match(/scripts\/hooks\/[\w-]+\.js/g) || []).map((s) => path.basename(s, '.js')))].sort(),
  };
}

const componentDiff = (dir, expected) => Object.keys(expected)
  .filter((k) => componentsOf(dir)[k].join() !== expected[k].join())
  .map((k) => `${k} = [${componentsOf(dir)[k].join(', ')}], expected [${expected[k].join(', ')}]`);

// Installed, ${CLAUDE_PLUGIN_ROOT} is the plugin's own cache folder, and a sibling plugin's files are
// not in it. So every path a plugin names — in its manifests and prose, its require() calls, its bin
// wrappers — has to resolve inside its own folder.
function selfContainmentProblems(dir) {
  const problems = [];
  const files = walkAbs(dir);
  const relOf = (f) => path.relative(dir, f);
  for (const f of files.filter((x) => /\.(md|json)$/.test(x))) {
    for (const m of fs.readFileSync(f, 'utf8').matchAll(/\$\{CLAUDE_PLUGIN_ROOT(?::-[^}]*)?\}\/([\w./-]*\w)/g)) {
      if (!fs.existsSync(path.join(dir, m[1]))) problems.push(`${relOf(f)} names \${CLAUDE_PLUGIN_ROOT}/${m[1]}, which this plugin does not ship`);
    }
  }
  for (const f of files.filter((x) => x.endsWith('.js'))) {
    const t = fs.readFileSync(f, 'utf8');
    const lazy = LAZY_REQUIRES[path.basename(f)] || new Set();
    const targets = [
      ...[...t.matchAll(/require\(\s*'(\.{1,2}\/[^']+)'\s*\)/g)].map((m) => m[1]),
      ...[...t.matchAll(/join\(__dirname((?:\s*,\s*'[^']*')+)\s*\)/g)]
        .map((m) => path.join(...m[1].split(',').map((s) => s.trim().replace(/^'|'$/g, '')).filter(Boolean))),
    ];
    for (const rel of targets) {
      const abs = path.resolve(path.dirname(f), rel);
      if ([abs, `${abs}.js`, `${abs}.json`].some((p) => fs.existsSync(p)) || lazy.has(path.basename(rel))) continue;
      problems.push(`${relOf(f)} loads ${rel}, which this plugin does not ship`);
    }
    try { execFileSync('node', ['--check', f], { stdio: 'pipe' }); } catch { problems.push(`${relOf(f)} does not parse`); }
  }
  for (const e of listDir(path.join(dir, 'bin'))) {
    const f = path.join(dir, 'bin', e.name);
    for (const m of fs.readFileSync(f, 'utf8').matchAll(/\/\.\.\/scripts" && pwd\)\/([\w.-]+)/g)) {
      if (!fs.existsSync(path.join(dir, 'scripts', m[1]))) problems.push(`${relOf(f)} runs scripts/${m[1]}, which this plugin does not ship`);
    }
  }
  return problems;
}

// Every hook command, run exactly as hooks.json spells it, with ${CLAUDE_PLUGIN_ROOT} set to the plugin
// folder and HOME set to a scratch dir (the telemetry hook writes under HOME, Jev reads its key there).
const HOOK_PAYLOADS = {
  PreToolUse: 'pre-tool-use-bash-desc-1.json',
  PostToolUse: 'post-tool-use-git-push.json',
  UserPromptSubmit: 'user-prompt-submit.json',
  SessionStart: 'session-start.json',
  Stop: 'stop.json',
  SessionEnd: 'session-end.json',
  SubagentStop: 'subagent-stop.json',
};
function hookRunProblems(dir) {
  const manifest = path.join(dir, 'hooks', 'hooks.json');
  if (!fs.existsSync(manifest)) return [];
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-hookrun-'));
  const env = { PATH: process.env.PATH, HOME: scratch, TMPDIR: scratch, CLAUDE_PLUGIN_ROOT: dir };
  const problems = [];
  for (const [event, entries] of Object.entries(JSON.parse(fs.readFileSync(manifest, 'utf8')).hooks || {})) {
    const fixture = HOOK_PAYLOADS[event];
    if (!fixture) { problems.push(`no payload fixture for ${event} — add one to HOOK_PAYLOADS`); continue; }
    const input = fs.readFileSync(path.join(ROOT, 'scripts/fixtures/hooks', fixture), 'utf8');
    for (const h of entries.flatMap((e) => e.hooks || [])) {
      try {
        execFileSync('sh', ['-c', h.command], { input, env, cwd: scratch, stdio: 'pipe', timeout: 15000 });
      } catch (e) {
        problems.push(`${event} \`${h.command}\` exited ${e.status}: ${String(e.stderr || '').trim().split('\n')[0]}`);
      }
    }
  }
  fs.rmSync(scratch, { recursive: true, force: true });
  return problems;
}

function isolationReport(name, dir) {
  const problems = [
    ...componentDiff(dir, SPLIT[name]),
    ...selfContainmentProblems(dir),
    ...hookRunProblems(dir),
  ];
  if (problems.length) throw new Error(`${name} alone: ${problems.join(' · ')}`);
  const c = componentsOf(dir);
  return `${name}: ${c.skills.length}s/${c.commands.length}c/${c.agents.length}a/${c.hooks.length}h`;
}

// PRD-004 step 1: the split changes where files live, not what ships. Each plugin is copied ALONE into
// an empty directory — the shape of its install cache — and must still resolve every path it names
// and run every hook it installs.
//
// Negative controls (2026-10-10, each applied on a committed tree, observed, reverted — all exit 1):
//   plugins/harness-loops/scripts/skill-inventory.js deleted ......................................
//     "harness-loops alone: scripts/hooks/prompt-router.js loads ../skill-inventory.js, which this
//      plugin does not ship"
//   prompt-router.js pointed back at '../loop-stats.js' (the pre-split import) .....................
//     "harness-loops alone: scripts/hooks/prompt-router.js loads ../loop-stats.js, which this plugin
//      does not ship"
//   agents/scorer.md moved from harness-loops to harness-guards ....................................
//     "harness-loops alone: agents = [correctness-critic, …, style-critic], expected [… scorer, …]"
//   secret-scan.js renamed to secret-scan2.js in harness-guards' hooks.json only ...................
//     "harness-guards alone: hooks = [… secret-scan2], expected [… secret-scan] · PreToolUse … exited"
check('each plugin is self-contained: copied alone, every path it names resolves inside it and every hook runs', () => {
  const union = { skills: [], commands: [], agents: [], hooks: [] };
  const lines = PLUGINS.map((name) => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `harness-alone-${name}-`));
    const dir = path.join(tmp, name);
    fs.cpSync(path.join(ROOT, 'plugins', name), dir, { recursive: true });
    try {
      for (const k of Object.keys(union)) union[k].push(...componentsOf(dir)[k]);
      return isolationReport(name, dir);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
  const totals = Object.entries(union).map(([k, v]) => `${v.length} ${k}`).join(', ');
  if (totals !== '1 skills, 9 commands, 7 agents, 16 hooks') throw new Error(`the three plugins ship ${totals}; expected 1 skills, 9 commands, 7 agents, 16 hooks (2.9.0's 6 commands and 7 hooks, sync-workflows, weekly-review, quota-watch, the baseline: catch-up, baseline-check, project-gate, ci-watch and unverified-guard, secret-file-guard, git-sync with integrate, and /review-only)`);
  return `${lines.join(' · ')} — union ${totals}`;
});

// Negative control (2026-10-10, reverted): one line appended to harness-guards' model-lineup.js — exit 1,
// "plugins/harness-guards/scripts/model-lineup.js drifted from plugins/harness-audit/scripts/model-lineup.js".
check('a module two plugins need ships byte-identical in each of them', () => {
  for (const [rel, [owner, ...copies]] of Object.entries(SHARED)) {
    const canonical = read(`plugins/${owner}/${rel}`);
    for (const p of copies) {
      if (read(`plugins/${p}/${rel}`) !== canonical) {
        throw new Error(`plugins/${p}/${rel} drifted from plugins/${owner}/${rel} — edit the ${owner} copy, then cp it over`);
      }
    }
  }
  return Object.entries(SHARED).map(([rel, ps]) => `${path.basename(rel)} ×${ps.length}`).join(' · ');
});

// A skill folder is copied whole into projects (.pi/skills/, .cursor/skills/, .agents/skills/ by install.sh), where
// the project's own linter and typecheck read it. A template with __PLACEHOLDERS__ under a code extension turned
// Kandelio's eslint red (2026-11-29). Templates ship as .tpl.
// Negative control (2026-11-29): the template renamed back to develop-phase-wrapper.js → exit 1 with
// "…/develop-phase-wrapper.js carries placeholders under a code extension".
check('skill folders copied into projects hold no template a project linter would read as code', () => {
  const bad = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const f = path.join(d, e.name);
    if (e.isDirectory()) walk(f);
    else if (/\.(c|m)?(j|t)sx?$/.test(e.name) && /__[A-Z][A-Z_]+__/.test(fs.readFileSync(f, 'utf8'))) bad.push(path.relative(ROOT, f));
  } };
  for (const plugin of fs.readdirSync(path.join(ROOT, 'plugins'))) {
    const skills = path.join(ROOT, 'plugins', plugin, 'skills');
    if (fs.existsSync(skills)) walk(skills);
  }
  if (bad.length) throw new Error(`${bad.join(', ')} carries placeholders under a code extension: name it .tpl, or a project linter goes red on the copy`);
  if (!/rm -f "\$DEST\/develop-phase-wrapper\.js"/.test(fs.readFileSync(path.join(ROOT, 'install.sh'), 'utf8'))) throw new Error('install.sh no longer removes the old develop-phase-wrapper.js from a reinstalled skill copy');
  return 'no placeholder template under a code extension · old copy removed on reinstall';
});

// The same claim through the real installer: `claude plugin install` into a throwaway
// CLAUDE_CONFIG_DIR, one plugin at a time, then the isolation report over the copy it installed.
// It never touches ~/.claude. Without the CLI it is unrun, never green.
check('each plugin installs ALONE through `claude plugin install` and its installed copy is self-contained', () => {
  try { execFileSync('claude', ['--version'], { stdio: 'pipe', timeout: 30000 }); }
  catch { skip('no `claude` CLI on PATH — the copied-alone check above still ran'); }
  return PLUGINS.map((name) => {
    const cfg = fs.mkdtempSync(path.join(os.tmpdir(), `harness-install-${name}-`));
    const run = (args) => execFileSync('claude', args, {
      env: { ...process.env, CLAUDE_CONFIG_DIR: cfg }, stdio: 'pipe', encoding: 'utf8', timeout: 120000,
    });
    try {
      run(['plugin', 'marketplace', 'add', ROOT]);
      run(['plugin', 'install', `${name}@harness-audit`]);
      // Claude Code ships plugins of its own (id ending in @builtin, seen 2026-11-29); they are present in any config dir.
      const installed = JSON.parse(run(['plugin', 'list', '--json'])).filter((p) => !String(p.id).endsWith('@builtin'));
      if (installed.length !== 1 || installed[0].id !== `${name}@harness-audit`) {
        throw new Error(`installing ${name} left [${installed.map((p) => p.id).join(', ')}] installed`);
      }
      return isolationReport(name, installed[0].installPath);
    } finally {
      fs.rmSync(cfg, { recursive: true, force: true });
    }
  }).join(' · ');
});

check('SKILL.md exists with name + description frontmatter', () => {
  hasFrontmatterField('plugins/harness-audit/skills/harness-audit/SKILL.md', 'name');
  hasFrontmatterField('plugins/harness-audit/skills/harness-audit/SKILL.md', 'description');
});

check('companion templates present', () => {
  mustExist('plugins/harness-audit/skills/harness-audit/rubric-template.md');
  mustExist('plugins/harness-audit/skills/harness-audit/verifier-protocol.md');
  mustExist('WHITEPAPER.md');
  mustExist('README.md');
  mustExist('LICENSE');
});

check('verifier-protocol has the negative-control self-test', () => {
  if (!/negative control|negative-control/i.test(read('plugins/harness-audit/skills/harness-audit/verifier-protocol.md'))) {
    throw new Error('missing negative-control section (v2 requirement)');
  }
});

check('no stale model lineup (Haiku must not be the preflight tier)', () => {
  const files = ['plugins/harness-audit/skills/harness-audit/SKILL.md', 'WHITEPAPER.md', ...READMES, 'docs/loops.md', COMPAT_DOC, ...commandsMd(), ...agentsMd()];
  for (const rel of files) {
    const hits = read(rel).split('\n')
      .map((l, i) => ({ l, n: i + 1 }))
      .filter(({ l }) => /haiku/i.test(l) && /preflight/i.test(l));
    if (hits.length) throw new Error(`${rel}:${hits[0].n} still pairs Haiku with preflight`);
  }
  return `${files.length} files scanned`;
});

check('benchmark figures are hedged, not asserted', () => {
  const files = ['plugins/harness-audit/skills/harness-audit/SKILL.md', 'WHITEPAPER.md', ...commandsMd(), ...agentsMd()];
  for (const rel of files) {
    const t = read(rel);
    if (/89\s*%/.test(t) && !/directional|illustrative|not (yet )?(independently )?reproduced/i.test(t)) {
      throw new Error(`${rel} cites 89% without a directional/unreproduced hedge`);
    }
  }
  return `${files.length} files scanned`;
});

check('every commands/*.md has a frontmatter description', () => {
  const files = commandsMd();
  if (!files.length) throw new Error('commands/ is empty — the plugin ships no loop');
  for (const rel of files) hasFrontmatterField(rel, 'description');
  return `${files.length} command(s) checked`;
});

check('every agents/*.md has a frontmatter description', () => {
  const files = agentsMd();
  if (!files.length) throw new Error('agents/ is empty — the plugin ships no critics');
  for (const rel of files) hasFrontmatterField(rel, 'description');
  return `${files.length} agent(s) checked`;
});

// Claude Code parses frontmatter leniently, so an unquoted scalar carrying `: ` inside it — every
// `Cost: medium` in a description — works here and breaks everywhere else: GitHub renders a YAML error
// instead of the file, and Pi's strict loader drops the command without a word. Three loops shipped
// invisible on Pi for exactly this. The lenient host is the one that lets it through, so the gate has
// to be stricter than the host it runs on.
//
// Negative control (2026-07-13, reverted): quotes stripped from commands/orchestrate.md's description
// — exit 1, "commands/orchestrate.md: 'description' is an unquoted YAML scalar containing ': '".
check('every frontmatter survives a STRICT YAML parser (GitHub, Pi), not just a lenient one', () => {
  const files = [...commandsMd(), ...agentsMd()];
  if (!files.length) throw new Error('nothing scanned — the gate would pass vacuously');
  for (const rel of files) {
    const m = /^---\n([\s\S]*?)\n---/.exec(read(rel));
    if (!m) throw new Error(`${rel}: no frontmatter block`);
    for (const line of m[1].split('\n')) {
      const kv = /^([\w-]+):\s*(.*)$/.exec(line);
      if (!kv) continue;
      const value = kv[2];
      if (value && !/^["'[{]/.test(value) && /:\s/.test(value)) {
        throw new Error(`${rel}: '${kv[1]}' is an unquoted YAML scalar containing ': ' — GitHub errors, Pi drops it silently`);
      }
    }
  }
  return `${files.length} frontmatter block(s) strict-YAML safe`;
});

// Pins the command count the README's catalog promises: 5 loops that have a command (skill-loop,
// orchestrate, review-loop, iterate, session-review — Loop 1 is a pattern, not a command, by design)
// plus 1 observer (dashboard, which iterates on nothing and costs no tokens). A 7th command shipped
// without updating the README catalog would drift silently; so would a command that lost its
// argument-hint, which is the piece `/command` autocomplete and the SlashCommand tool both read.
//
// The cap is the anti-proliferation gate, and it is a gate precisely because raising it is not free:
// a new file has to argue for itself in a PRD before it argues for itself here. F10 raised it from 4
// to 5 for session-review; PRD-003 §4 raises it from 5 to 6 for dashboard, on the grounds that the
// observer is not a loop and that folding it into session-review would put a free report behind a
// model pass that is deliberately run once a fortnight.
// The baseline that used to be hand-installed shell scripts (baseline/, until 2026-11-26): the Stop gate and the
// "this project is behind" notice, run here against a throwaway HOME and repository.
// Negative controls (2026-11-26, each applied alone, observed, reverted — all exit 1):
//   a never-green gate also blocks ........ "a gate that has never been green in the repository blocked the turn" (got [2,"blocked"])
//   an unchanged tree runs again .......... "the gate ran again on a tree that did not change since its green run" (got [0,1])
//   stop_hook_active ignored .............. "the gate blocked twice in one reply (stop_hook_active)" (got [2,"blocked"])
//   the 3-failure brake removed ........... "three failures on the same tree did not let the agent stop" (got [2,2,"blocked"])
//   the old registration ignored .......... "with the old hand-installed hooks still registered, the plugin gate ran too …" (got [2,1,true,"",2])
//   versions compared as text ............. "2026.2.30 was read as newer than the current version …" (got false)
//   no copy to ~/.claude/harness-baseline . "a project with no stamp was not told it is behind, or the baseline was not copied …" (got [true,true,false])
//   the once-a-day mark ignored ........... same message as the old registration (the second notice is not empty)
check('project-gate blocks a regression once per reply and only where the gate was green; baseline-check says when a project is behind and yields to the old hooks', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'baseline-'));
  const home = path.join(tmp, 'home');
  const repo = path.join(tmp, 'proj');
  const H = (name) => path.join(ROOT, 'plugins/harness-guards/scripts/hooks', name);
  const env = { ...process.env, HOME: home, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
  delete env.HARNESS_GATE_LOG; delete env.HARNESS_VERIFY_STATE; delete env.HARNESS_WEEKLY_FILE; delete env.CLAUDE_PROJECT_DIR;
  const run = (hook, input, args = []) => {
    const r = require('node:child_process').spawnSync('node', [H(hook), ...args], { input: JSON.stringify(input), encoding: 'utf8', env, cwd: tmp });
    return { code: r.status, out: r.stdout, err: r.stderr };
  };
  const log = () => { try { return fs.readFileSync(path.join(home, '.claude/gate-log.ndjson'), 'utf8').trim().split('\n').map((l) => JSON.parse(l).result); } catch { return []; } };
  try {
    fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
    fs.mkdirSync(path.join(repo, '.claude'), { recursive: true });
    fs.writeFileSync(path.join(repo, '.claude/verify.sh'), '#!/bin/sh\necho checking; test ! -f broken\n', { mode: 0o755 });
    execFileSync('sh', ['-c', 'git init -q && git add -A && git commit -qm init'], { cwd: repo, env });
    const gate = (extra = {}, args = []) => run('project-gate.js', { cwd: repo, ...extra }, args);
    const touch = (f) => fs.writeFileSync(path.join(repo, f), String(Math.random()));
    const got = {};
    touch('broken');
    got.neverGreen = [gate().code, log().slice(-1)[0]];
    fs.rmSync(path.join(repo, 'broken'));
    got.green = [gate().code, log().slice(-1)[0]];
    const before = log().length;
    got.unchanged = [gate().code, log().length - before];
    touch('broken');
    const red = gate();
    got.blocked = [red.code, log().slice(-1)[0], /checking/.test(red.err), /verification failed/.test(red.err)];
    got.sameReply = [gate({ stop_hook_active: true }).code, log().slice(-1)[0]];
    got.thirdTime = [gate().code, gate().code, log().slice(-1)[0]];
    const bare = path.join(tmp, 'bare');
    fs.mkdirSync(bare);
    execFileSync('sh', ['-c', 'git init -q'], { cwd: bare, env });
    got.noGate = [run('project-gate.js', { cwd: bare }).code, run('project-gate.js', { cwd: tmp }).code];

    const start = (args = []) => run('baseline-check.js', { hook_event_name: 'SessionStart', cwd: repo }, args);
    const version = read('plugins/harness-guards/baseline/VERSION').trim();
    const first = start();
    got.behind = [first.out.includes(`the current one is ${version}`), first.out.includes('/harness-guards:catch-up'),
      ['VERSION', 'CHANGELOG.md', 'deny.json', 'hooks/project-gate.js', 'hooks/baseline-check.js'].every((f) => fs.existsSync(path.join(home, '.claude/harness-baseline', f)))];
    fs.writeFileSync(path.join(repo, '.claude/harness-baseline'), `${version}\n`);
    got.current = start().out;
    fs.writeFileSync(path.join(repo, '.claude/harness-baseline'), '9999.1.1\n');
    got.ahead = start().out;
    fs.writeFileSync(path.join(repo, '.claude/harness-baseline'), '2026.2.30\n');
    got.older = start().out.includes('baseline 2026.2.30');
    got.otherEvent = run('baseline-check.js', { hook_event_name: 'Stop', cwd: repo }).out;
    // The hand-installed hooks still registered: the plugin's stay silent (the gate would run twice), and say so once a day.
    fs.writeFileSync(path.join(home, '.claude/settings.json'), JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: '/h/.claude/hooks/verify-on-stop.sh' }] }] } }));
    touch('again');
    const n = log().length;
    got.legacy = [gate().code, log().length - n, /still registered by hand/.test(start().out), start().out, gate({}, ['--standalone']).code];
    const want = {
      neverGreen: [[0, 'red-unenforced'], 'a gate that has never been green in the repository blocked the turn'],
      green: [[0, 'green'], 'a green run was not logged'],
      unchanged: [[0, 0], 'the gate ran again on a tree that did not change since its green run'],
      blocked: [[2, 'blocked', true, true], 'a regression after a green run did not send the agent back with the gate output'],
      sameReply: [[0, 'still-red'], 'the gate blocked twice in one reply (stop_hook_active)'],
      thirdTime: [[2, 0, 'gave-up'], 'three failures on the same tree did not let the agent stop'],
      noGate: [[0, 0], 'a repository with no gate, or a folder that is not a repository, was not left alone'],
      behind: [[true, true, true], 'a project with no stamp was not told it is behind, or the baseline was not copied to ~/.claude/harness-baseline'],
      current: ['', 'a project on the current baseline was told something'],
      ahead: ['', 'a project ahead of the baseline was told it is behind'],
      older: [true, '2026.2.30 was read as newer than the current version: the parts are numbers, not text'],
      otherEvent: ['', 'baseline-check answered an event that is not SessionStart'],
      legacy: [[0, 0, true, '', 2], 'with the old hand-installed hooks still registered, the plugin gate ran too (twice per turn), the notice was missing or repeated the same day, or --standalone did not run the gate'],
    };
    for (const [k, [v, why]] of Object.entries(want)) {
      if (JSON.stringify(got[k]) !== JSON.stringify(v)) throw new Error(`${why} (got ${JSON.stringify(got[k])})`);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  return 'never green → reported, not enforced · green logged · unchanged tree skipped · regression → exit 2 with output · once per reply · gives up at 3 · behind / current / ahead · old hooks registered → silent';
});

//
// Negative controls (2026-07-12, both reverted): argument-hint stripped from commands/iterate.md —
// exit 1, "commands/iterate.md frontmatter missing argument-hint"; an extra command copied in —
// exit 1, "commands/*.md = 7, expected exactly 6" (2026-09-06, reverted).
// 2026-12-19 raises it from 7 to 9 for integrate and /review-only: git-sync announces the branches a cloud session left, and bringing
// one in is the step where a merge goes wrong silently (a branch cut from a stale base, a clean merge of two edits
// that contradict each other). A command fixes the order: worktree, gate, independent review, then fast-forward.
check('exactly 9 commands — 5 loops, 1 observer, the baseline catch-up, integrate and /review-only — each with description + argument-hint', () => {
  const files = commandsMd();
  if (files.length !== 9) throw new Error(`commands/*.md = ${files.length}, expected exactly 9`);
  for (const rel of files) {
    hasFrontmatterField(rel, 'description');
    hasFrontmatterField(rel, 'argument-hint');
  }
  return `${files.length} command(s), all with argument-hint`;
});

// Ticket verificacion-ci-panel/04: catch-up's CI step carries what odysseus learned in December. CI is one workflow
// running the same gate as the Stop hook, only on push to main and on PRs, on the VPS runner when the repo has one
// (installed by the operator as root, never by the agent), inherited workflows proposed as manual, a gate that fails
// instead of warning, and a worktree setup for missions. The baseline VERSION moves so every project hears of it, and
// the CHANGELOG says what the version brings.
//
// Negative controls (2026-12-09, each applied, observed, reverted — all exit 1):
//   the runner rule removed from step 4 ......... "catch-up's CI step does not say: runs-on: [self-hosted, vps] when the repo has a runner"
//   VERSION left at 2026.11.13 .................. "the baseline VERSION is 2026.11.13, older than 2026.12.09: projects would not hear of the CI rules"
//   "at least" dropped from the gate bullet ..... "catch-up's CI step does not say: one workflow runs at least the same gate as the Stop hook"
//   VERSION 2026.12.20 with no new entry ........ passes: a later bump keeps the 2026.12.09 rules
check('catch-up CI step: one workflow with the same gate, VPS runner, inherited workflows manual, no skipped checks; the baseline says so', () => {
  const text = read(commandPath('catch-up'));
  const step = (text.split(/^4\. /m)[1] || '').split(/^5\. /m)[0];
  const rules = [
    [/at least the same gate as the Stop hook/, 'one workflow runs at least the same gate as the Stop hook'],
    [/never a separate list that\s+skips what the gate checks/, 'CI may add the full suite but never skips what the gate checks'],
    [/never `ubuntu-latest`/, 'without a runner it still proposes the VPS runner, never ubuntu-latest'],
    [/Hand those root commands to the operator; never run them yourself/, 'root commands for system tools go to the operator'],
    [/push to `main` and on pull requests only/, 'CI runs on push to main and on pull requests only'],
    [/actions\/runners --jq \.total_count/, 'how to tell whether the repo has its own runner'],
    [/runs-on: \[self-hosted, vps\]/, 'runs-on: [self-hosted, vps] when the repo has a runner'],
    [/no `sudo`/, 'no sudo in the workflow'],
    [/install-runner\.sh <repo>`\); never do it yourself/, 'the operator installs the runner as root; the agent never does'],
    [/`workflow_dispatch`/, 'inherited workflows proposed as manual (workflow_dispatch) or removed'],
    [/at most 3 workflows/, 'a push launches at most 3 workflows'],
    [/fails, never warns/, 'the gate fails, never warns, when a tool is missing'],
    [/worktreeSetup/, 'missions get a worktree setup that installs the dependencies'],
    [/`origin` remote/, 'owner/repo comes from the origin remote, not gh\'s default'],
    [/do not push it/, 'the workflow is proposed, not pushed'],
  ];
  for (const [re, what] of rules) if (!re.test(step)) throw new Error(`catch-up's CI step does not say: ${what}`);
  // The version that brought this is 2026.12.09; a later bump keeps it (YYYY.MM.DD compares as a string).
  const version = read('plugins/harness-guards/baseline/VERSION').trim();
  const log = read('plugins/harness-guards/baseline/CHANGELOG.md');
  const entry = (log.split(/^## 2026\.12\.09$/m)[1] || '').split(/^## /m)[0];
  if (version < '2026.12.09') throw new Error(`the baseline VERSION is ${version}, older than 2026.12.09: projects would not hear of the CI rules`);
  if (!/self-hosted, vps/.test(entry) || !/fails, never warns/.test(entry) || !/workflow_dispatch/.test(entry)) {
    throw new Error('the baseline CHANGELOG has no 2026.12.09 entry that says what it brings for CI (VPS runner, inherited workflows, a gate that fails)');
  }
  return `${rules.length} rules in step 4 · baseline ${version} with its CHANGELOG entry`;
});

// The catalog table is the honesty-gated deliverable of F7 (DoD-3): a loop only gets a row once it has a
// real recorded run. If the header survives but a body row is silently dropped by a later edit, this
// check would still pass — that's an editorial risk, not a structural one, and out of scope for a command
// this cheap. What this check guards is the coarser, more common failure: the whole table gone missing.
//
// Negative control (2026-07-12, reverted): dropped the "Stops when" column from the header row —
// exit 1, "README missing the five-loops catalog table header".
// A README is read by someone deciding whether to install; past 150 lines it stops being read (PRD-004 §8).
// The detail lives in docs/, linked. Every relative link in a README or in docs/ has to land on a file.
//
// Negative controls (2026-10-10, each applied, observed, reverted — all exit 1):
//   80 lines of filler appended to plugins/harness-loops/README.md .................................
//     "plugins/harness-loops/README.md is 210 lines — the limit is 150"
//   the link to docs/compatibility.md pointed at docs/compat.md ......................................
//     "README.md links to docs/compat.md, which does not exist"
check('every README is at most 150 lines, the root says which plugin to install, and no relative link is broken', () => {
  for (const rel of READMES) {
    const n = read(rel).split('\n').length;
    if (n > 150) throw new Error(`${rel} is ${n} lines — the limit is 150`);
  }
  if (!/## Which plugin do I need\?/.test(read('README.md'))) throw new Error('the root README lost its "Which plugin do I need?" table');
  const docs = [...READMES, 'docs/loops.md', COMPAT_DOC, 'docs/lineup-advisor.md'];
  let links = 0;
  for (const rel of docs) {
    for (const m of read(rel).matchAll(/\]\(([^)#\s]+)(#[^)]*)?\)/g)) {
      if (/^[a-z]+:/i.test(m[1])) continue;
      links++;
      const target = path.normalize(path.join(path.dirname(rel), m[1]));
      if (!fs.existsSync(path.join(ROOT, target))) throw new Error(`${rel} links to ${target}, which does not exist`);
    }
  }
  return `${READMES.map((r) => `${path.basename(path.dirname(r)) === '.' ? 'root' : path.basename(path.dirname(r))} ${read(r).split('\n').length}`).join(' · ')} lines · ${links} relative links resolve`;
});

check('README documents the loop catalog (table header present)', () => {
  const t = read(LOOPS_README);
  if (!/\|\s*Your situation\s*\|\s*Loop\s*\|\s*Command\s*\|\s*Cost\s*\|\s*Stops when\s*\|/.test(t)) {
    throw new Error('README missing the five-loops catalog table header');
  }
});

// Graphify is a first-class prerequisite (D21): critics and the scorer query the graph instead of
// grepping cold. If the Prerequisites section loses the install one-liner, a new user hits an
// undocumented dependency the moment a loop runs a critic.
//
// Negative control (2026-07-12, reverted): replaced the section body with generic toolchain prose —
// exit 1, "Prerequisites section does not mention Graphify".
check('README documents Graphify as a prerequisite', () => {
  const t = read(LOOPS_README);
  if (!/### Prerequisites/.test(t)) throw new Error('README missing a Prerequisites section');
  const section = t.split('### Prerequisites')[1].split(/\n### /)[0];
  if (!/graphify/i.test(section)) throw new Error('Prerequisites section does not mention Graphify');
  if (!/uv tool install graphifyy|pipx install graphifyy|pip install graphifyy/.test(section)) {
    throw new Error('Prerequisites section missing the graphifyy install one-liner');
  }
});

// The terms this gate hunts are, by definition, the ones that must never appear in a public file —
// so they cannot live in this file either. Writing your clients' names into the door that guards them
// publishes them. They load from `private-terms.json`, which is gitignored; `private-terms.example.json`
// ships the shape and nothing else. A fork inherits the gate, never the terms.
//
// Matching is substring, not word: the leak that shipped inside a benchmark fixture was glued to its
// neighbour (`<name>_agent`), where a word boundary finds nothing. A term listed under `fenced` is the
// exception — one that hides inside innocent hyphenation and must not fire on it.
function loadPrivateTerms() {
  const file = path.join(ROOT, 'private-terms.json');
  if (!fs.existsSync(file)) return null;
  const cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return [
    ...(cfg.substring || []).map((t) => new RegExp(esc(t), 'i')),
    ...(cfg.fenced || []).map((t) => new RegExp(`(?<![a-z])${esc(t)}(?![a-z])`, 'i')),
  ];
}

// Negative control — a term from private-terms.json planted in the telemetry fixture: exit 1,
// sess-0001.jsonl:2 (2026-07-12). Re-verified 2026-07-13 after the terms moved out of this file.
check('no private contract leaks in commands/, agents/, benchmarks/, scripts/, docs/, skills/', () => {
  const leaks = loadPrivateTerms();
  // No terms file is not a pass. A gate that reports green because it was given nothing to look for is
  // the exact failure this repo keeps finding: absence of evidence read as evidence of absence.
  if (!leaks) skip('no private-terms.json — nothing was scanned (copy private-terms.example.json to enable)');
  if (!leaks.length) throw new Error('private-terms.json has no terms — the gate would pass vacuously');
  const files = [...walk('plugins'), ...walk('benchmarks'), ...walk('scripts'), ...walk('docs')];
  if (!files.length) throw new Error('nothing scanned — the gate would pass vacuously');
  for (const rel of files) {
    read(rel).split('\n').forEach((line, i) => {
      for (const re of leaks) {
        if (re.test(line)) throw new Error(`${rel}:${i + 1} leaks a private term (pattern withheld — see private-terms.json)`);
      }
    });
  }
  return `${files.length} files scanned against ${leaks.length} private term(s)`;
});

check('every hooks.json valid + every referenced script exists in its own plugin and parses', () => {
  const rels = hookManifests().flatMap(({ dir, hooks }) => (JSON.stringify(hooks).match(/scripts\/hooks\/[\w-]+\.js/g) || [])
    .map((s) => path.join(dir, s)));
  if (rels.length < 3) throw new Error(`expected ≥3 hook scripts referenced, found ${rels.length}`);
  for (const rel of new Set(rels)) {
    mustExist(rel);
    execFileSync('node', ['--check', path.join(ROOT, rel)], { stdio: 'pipe' });
  }
  return `${new Set(rels).size} scripts across ${hookManifests().length} manifests`;
});

// hooks.json is the only place a guard is installed and the README table is the only place a user
// learns what runs on every one of their tool calls. A guard added to one and not the other is a
// hook nobody consented to. So every PreToolUse script is bound to a table row, and the headline
// count in the install section is bound to the set — "three hooks" over a file that installs four is
// the README lying by one, which is still lying.
//
// Negative controls (2026-08-25, each applied, observed, reverted — all exit 1):
//   the repeat-tool-guard row struck from the README table ........................................
//     "README never discloses the PreToolUse guard 'repeat-tool-guard' — it runs on every tool call
//      and the install section does not say so"
//   "four guards that run on every session" reverted to "three" ....................................
//     "README's install sentence does not count four guards — hooks.json installs 4"
check('README discloses every PreToolUse guard hooks.json installs', () => {
  const h = { hooks: {} };
  for (const { hooks } of hookManifests()) {
    for (const [event, entries] of Object.entries(hooks)) h.hooks[event] = [...(h.hooks[event] || []), ...entries];
  }
  const scriptsOf = (event) => (h.hooks[event] || []).flatMap((g) => g.hooks.map((x) => {
    const m = /scripts\/hooks\/([\w-]+)\.js/.exec(x.command);
    return m ? m[1] : null;
  })).filter(Boolean);
  const guards = new Set(scriptsOf('PreToolUse'));
  if (guards.size < 3) throw new Error(`expected ≥3 PreToolUse guards in hooks.json, found ${guards.size}`);
  const t = read('README.md');
  const install = t.split('### Option 2')[0];
  for (const g of guards) {
    if (!new RegExp(`^\\|\\s*\`${g}\``, 'm').test(install)) {
      throw new Error(`README never discloses the PreToolUse guard '${g}' — it runs on every tool call and the install section does not say so`);
    }
  }
  // The same rule for every other event: a hook that runs on each prompt or each session start and
  // is named nowhere in the install section is a hook nobody consented to, guard or not.
  for (const event of Object.keys(h.hooks)) {
    if (event === 'PreToolUse') continue;
    for (const g of new Set(scriptsOf(event))) {
      if (!new RegExp(`^\\|\\s*\`${g}\``, 'm').test(install)) {
        throw new Error(`README never discloses the ${event} hook '${g}' in the install section`);
      }
    }
  }
  const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven'];
  const sentence = install.split('\n').find((l) => /guards that run on every session/.test(l));
  if (!sentence) throw new Error('README lost the "guards that run on every session" sentence that introduces the table');
  if (!new RegExp(`\\b${WORDS[guards.size]}\\b guards that run`).test(sentence)) {
    throw new Error(`README's install sentence does not count ${WORDS[guards.size]} guards — hooks.json installs ${guards.size}`);
  }
  return `${guards.size} PreToolUse guards, each in the README table`;
});

// The hook is the only writer of loop-telemetry.ndjson and the dashboard is the only reader: nothing
// validates the line shape at runtime, and the hook swallows its own errors by design (a dashboard is
// never worth failing a turn over). So a renamed field, a dropped agentType, or a line written for an
// event the schema does not cover fails silently, in production, for weeks — the exact shape of escape
// #4. This check is the only place that shape is asserted.
//
// Negative controls (2026-07-12, each applied, observed, reverted — all exit 1):
//   `ts` dropped from the emitted line .............. "emitted line missing required key ts"
//   EVENTS gate removed (every payload appended) .... "PreToolUse payload wrote a line — the hook must
//                                                      only emit on SubagentStop|Stop"
//   agentType stamped as p.agent_type ?? 'unknown' .. "Stop line carries agentType — an absent agent
//                                                      type is a fact, not a hole to fill"
check('loop-telemetry hook emits a schema-valid ndjson line', () => {
  const script = path.join(ROOT, 'plugins/harness-guards/scripts/hooks/loop-telemetry.js');
  mustExist('plugins/harness-guards/scripts/hooks/loop-telemetry.js');
  execFileSync('node', ['--check', script], { stdio: 'pipe' });

  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'loop-telemetry-')), 'telemetry.ndjson');
  const fire = (fixture) => execFileSync('node', [script], {
    input: read(path.join('scripts/fixtures/hooks', fixture)),
    env: { ...process.env, LOOP_TELEMETRY_FILE: out },
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  fire('subagent-stop.json');
  fire('stop.json');
  fire('other-event.json');

  const lines = fs.readFileSync(out, 'utf8').split('\n').filter(Boolean);
  if (lines.length !== 2) {
    throw new Error(`${lines.length} line(s) written, expected 2 — a PreToolUse payload wrote a line: the hook must only emit on SubagentStop|Stop`);
  }

  const KEYS = new Set(['event', 'ts', 'sessionId', 'agentType']);
  const [sub, stop] = lines.map((l) => JSON.parse(l));
  for (const line of [sub, stop]) {
    for (const k of ['event', 'ts', 'sessionId']) {
      if (typeof line[k] !== 'string' || !line[k]) throw new Error(`emitted line missing required key ${k}`);
    }
    for (const k of Object.keys(line)) if (!KEYS.has(k)) throw new Error(`emitted line carries unknown key ${k}`);
    if (!Number.isFinite(Date.parse(line.ts))) throw new Error(`ts is not a parseable timestamp: ${line.ts}`);
    if (line.sessionId !== '0f2c9b41-demo') throw new Error(`sessionId lost: ${line.sessionId}`);
  }
  if (sub.event !== 'SubagentStop' || stop.event !== 'Stop') throw new Error('event name not carried through');
  if (sub.agentType !== 'implementer') throw new Error(`agentType lost: ${sub.agentType}`);
  if ('agentType' in stop) throw new Error('Stop line carries agentType — an absent agent type is a fact, not a hole to fill');

  fs.rmSync(path.dirname(out), { recursive: true, force: true });
  return '2 lines · SubagentStop+agentType, Stop';
});

// The guard is advisory by construction: it may only ever ADD context, never decide. Everything that
// makes it useful is invisible at runtime — canonical arguments (so a reordered key is the same call),
// the reset on a different call, the reset on a human prompt, per-session isolation — and everything
// that would make it dangerous is one line away (a `permissionDecision`). This check pins both sides.
//
// Negative controls (2026-08-25, each applied, observed, reverted — all exit 1):
//   canonical() replaced with plain JSON.stringify ...................................................
//     "call 3 (same arguments, keys reordered) did not fire — canonicalization is broken"
//   the `count = 1` reset on a different hash removed (counter keeps climbing) .......................
//     "another session's calls advanced this session's chain" — not the predicted message: with no
//     reset the chain sits at 7 after the different call (no threshold there), and the next call is
//     the 8th, which fires. Same defect, caught one assertion later.
//   permissionDecision: 'deny' added to the emitted object ...........................................
//     "the guard emitted a permissionDecision — it is advisory and may never decide"
//   the UserPromptSubmit branch removed ..............................................................
//     "a human prompt did not reset the chain — repetition across an interjection is not a loop"
//   the top-level `description` no longer stripped before hashing ....................................
//     "three Bash calls differing only in description did not fire — description is narration, not
//      the call" — this one was found live before it was a control: the first real session ran the
//     same grep three times with three descriptions and the guard stayed silent.
check('repeat-tool-guard emits additionalContext at run 3 and 5, not at 2 or 4, and never a permissionDecision', () => {
  const script = path.join(ROOT, 'plugins/harness-guards/scripts/hooks/repeat-tool-guard.js');
  mustExist('plugins/harness-guards/scripts/hooks/repeat-tool-guard.js');
  execFileSync('node', ['--check', script], { stdio: 'pipe' });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'repeat-tool-guard-'));
  const fire = (input) => execFileSync('node', [script], {
    input, env: { ...process.env, REPEAT_TOOL_GUARD_DIR: dir }, stdio: ['pipe', 'pipe', 'pipe'],
  }).toString();
  const fx = (name) => read(path.join('scripts/fixtures/hooks', name));
  const A = fx('pre-tool-use-repeat-a.json');
  const A2 = fx('pre-tool-use-repeat-a-reordered.json');
  const B = fx('pre-tool-use-repeat-b.json');
  const OTHER = fx('pre-tool-use-repeat-a-other-session.json');
  const PROMPT = fx('user-prompt-submit.json');

  const parse = (out, where) => {
    let o;
    try { o = JSON.parse(out); } catch { throw new Error(`${where}: stdout is not JSON: ${out.slice(0, 80)}`); }
    const h = o.hookSpecificOutput;
    if (!h || h.hookEventName !== 'PreToolUse') throw new Error(`${where}: hookSpecificOutput.hookEventName is not PreToolUse`);
    if (typeof h.additionalContext !== 'string' || !h.additionalContext) throw new Error(`${where}: additionalContext missing or empty`);
    if ('permissionDecision' in h || 'permissionDecisionReason' in h) throw new Error(`${where}: the guard emitted a permissionDecision — it is advisory and may never decide`);
    for (const k of Object.keys(o)) if (k !== 'hookSpecificOutput') throw new Error(`${where}: unknown top-level key ${k}`);
    return h.additionalContext;
  };

  if (fire(A) !== '') throw new Error('call 1 fired — the first call is never a repeat');
  if (fire(A2) !== '') throw new Error('call 2 fired — the threshold is 3');
  const out3 = fire(A);
  if (out3 === '') throw new Error('call 3 (same arguments, keys reordered) did not fire — canonicalization is broken');
  const third = parse(out3, 'call 3');
  if (!/3 consecutive/.test(third)) throw new Error('call 3 fired without its count');
  if (fire(A) !== '') throw new Error('call 4 fired — thresholds are 3, 5, 8');
  const fifth = parse(fire(A), 'call 5');
  if (!/5 consecutive/.test(fifth) || !/"pattern":"TODO"/.test(fifth)) throw new Error('call 5 did not carry the count and the canonical arguments');
  if (fire(B) !== '') throw new Error('a DIFFERENT call fired — it starts a new chain at 1');
  if (fire(A) !== '') throw new Error('call after a DIFFERENT call fired at 3 — the chain did not reset');
  // Another session's chain is its own: three calls there fire there and leave this one untouched.
  fire(OTHER); fire(OTHER);
  parse(fire(OTHER), 'other session, call 3');
  if (fire(A) !== '') throw new Error('another session\'s calls advanced this session\'s chain');
  // A human prompt resets: the demo chain sits at 2 (A, A) — after the prompt, A must be 1 again.
  if (fire(PROMPT) !== '') throw new Error('UserPromptSubmit wrote to stdout — it only resets');
  if (fire(A) !== '') throw new Error('a human prompt did not reset the chain — repetition across an interjection is not a loop');
  if (fire('not json') !== '') throw new Error('garbage stdin produced output');
  if (fire(fx('other-event.json')) !== '') throw new Error('a non-PreToolUse payload produced output');
  // The first live run: three identical Bash commands, zero reminders. The model had written a fresh
  // `description` on each ("(1/3)", "(2/3)", "(3/3)") and the chain never formed. Narration is not
  // the call.
  fire(fx('pre-tool-use-bash-desc-1.json')); fire(fx('pre-tool-use-bash-desc-2.json'));
  const bash3 = fire(fx('pre-tool-use-bash-desc-3.json'));
  if (bash3 === '' || !/3 consecutive identical `Bash`/.test(bash3)) {
    throw new Error('three Bash calls differing only in description did not fire — description is narration, not the call');
  }

  fs.rmSync(dir, { recursive: true, force: true });
  return 'fires at 3 and 5, resets on a different call and on a human prompt, ignores description, isolated per session, never decides';
});

check('install.sh parses (sh -n)', () => {
  mustExist('install.sh');
  execFileSync('sh', ['-n', path.join(ROOT, 'install.sh')], { stdio: 'pipe' });
});

// The transcript format is internal to Claude Code and can change without notice. These assertions are
// derived facts, not file-existence: each one dies if a shape this parser depends on moves. Asserting
// only that the fixture parses would guard the neighbouring failure mode, not the one that happens.
//
// Negative control (verifier-protocol.md: a check that can only say PASS is a broken thermometer).
// Each mutation was applied to the fixture, observed, and reverted — 2026-07-12, all exit 1:
//   usage → usageX in an agent jsonl ......... totals.runs = 6, expected 8
//   ephemeral_1h_input_tokens → ..._1h_in .... totals.cacheWrite5m = 1500, expected 500
//   truncated line at sess-0001.jsonl:2 ...... totals.runs = 7, expected 8
//   journal agentId → agent_id ............... totals.runs = 5, expected 8
//   workflowProgress label → "" .............. workflow agent join lost
check('loop-stats reconstructs the pinned telemetry fixture', () => {
  const script = path.join(ROOT, 'plugins/harness-guards/scripts/loop-stats.js');
  mustExist('plugins/harness-guards/scripts/loop-stats.js');
  execFileSync('node', ['--check', script], { stdio: 'pipe' });

  const raw = execFileSync('node', [script, '--root', path.join(ROOT, 'scripts/fixtures/telemetry'),
    '--project', 'demo', '--json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const d = JSON.parse(raw);

  // usage.* summed across the session, the Task subagent and both workflow agents. The 5m/1h split is
  // asserted separately: cache_creation_input_tokens covers for a renamed subkey, so the collapsed
  // cacheWrite total stays right while every 1h write silently reprices at the cheaper 5m rate.
  const totals = { runs: 8, in: 17000, out: 2180, cacheRead: 25100, cacheWrite: 1500, cacheWrite5m: 500, cacheWrite1h: 1000 };
  for (const [k, want] of Object.entries(totals)) {
    if (d.totals[k] !== want) throw new Error(`totals.${k} = ${d.totals[k]}, expected ${want}`);
  }
  if (d.warnings !== 0) throw new Error(`${d.warnings} line(s) became unreadable`);

  // journal.agentId ↔ agent-<id>.jsonl ↔ workflowProgress.label: without the join these agents are
  // unlabelled and their tokens land nowhere.
  const rows = Object.fromEntries(d.agents.map((a) => [`${a.agentType}·${a.model}`, a]));
  const impl = rows['implementer·claude-opus-4-8'];
  if (!impl || !rows['reviewer·claude-fable-5']) throw new Error('workflow agent join lost');
  if (impl.out !== 1000) throw new Error(`joined implementer out = ${impl.out}, expected 1000`);

  const [wf] = d.workflows;
  if (!wf || wf.name !== 'develop-phase') throw new Error('workflow run record lost');
  if (wf.rounds !== 1 || wf.verdict !== 'APROBADO') throw new Error(`verdict/rounds drifted: ${wf.rounds}/${wf.verdict}`);
  if (wf.durationMs !== 1500000) throw new Error(`duration = ${wf.durationMs}, expected 1500000`);

  if (d.prompts.total !== 3) throw new Error(`prompts.total = ${d.prompts.total}, expected 3`);
  if (d.prompts.top[0].count !== 2) throw new Error('recurring-prompt count drifted');

  // an unpriced model must degrade to n/a, never to a guessed number or a crash
  if (typeof impl.costUsd !== 'number' || impl.costUsd <= 0) throw new Error('cost estimate lost');
  if (d.unpricedModels.length !== 1) throw new Error(`unpriced models = ${d.unpricedModels.length}, expected 1`);

  return `${d.totals.runs} runs · ${d.workflows.length} workflow · $${d.totals.costUsd.toFixed(2)} est.`;
});

// The clean fixture above only proves the happy path — a check that can only PASS is not a gate
// (process.md §0). This second fixture pins a truncated line and a non-JSON line, so a regression that
// turns readJsonl's skip-with-warning into a crash breaks CI, not a reverted manual mutation.
//
// Negative control: readJsonl's per-line try/catch removed (JSON.parse(line) left unguarded) —
// the truncated line now throws past parseSession into aggregate(), which aborts the whole run instead
// of skipping the one line: `loop-stats: Unterminated string in JSON at position 169 (line 1 column 170)`,
// exit 1 — and this check fails with it. Reverted (2026-07-12).
check('loop-stats degrades gracefully on the broken telemetry fixture', () => {
  const script = path.join(ROOT, 'plugins/harness-guards/scripts/loop-stats.js');
  const raw = execFileSync('node', [script, '--root', path.join(ROOT, 'scripts/fixtures/telemetry'),
    '--project', 'demo-broken', '--json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const d = JSON.parse(raw);

  if (d.warnings !== 2) throw new Error(`warnings = ${d.warnings}, expected 2 (truncated line + non-JSON line)`);
  if (d.totals.runs !== 1) throw new Error(`totals.runs = ${d.totals.runs}, expected 1 — only the clean turn should survive`);

  return `${d.warnings} warnings · ${d.totals.runs} run survived`;
});

// `--project` takes a path as readily as a slug. The two are not interchangeable in one case that
// bites daily: Claude Code slugs the *realpath* of the cwd, so a project reached through a symlinked
// parent (~/Documents/pro-projects -> ~/projects/pro-projects here) has its telemetry under the
// realpath slug while every record inside still reports the symlink path as its cwd. Passing the
// path the user actually types must find the directory anyway, and a miss must name what was tried.
//
// Negative controls (2026-09-06, each applied, observed, reverted — all exit 1):
//   realpathSync dropped from slugCandidates .... symlinked-path candidates = 1, expected 2
//   candidate loop replaced by args.project ..... path form throws "no telemetry under ..."
check('loop-stats resolves --project from a slug, a path and a symlinked path', () => {
  const script = path.join(ROOT, 'plugins/harness-guards/scripts/loop-stats.js');
  const { slugCandidates } = require(script);

  const plain = slugCandidates('/workspace/demo');
  if (plain.length !== 1 || plain[0] !== '-workspace-demo') throw new Error(`path slug = ${JSON.stringify(plain)}`);
  const asSlug = slugCandidates('-workspace-demo');
  if (asSlug.length !== 1 || asSlug[0] !== '-workspace-demo') throw new Error('a slug must pass through untouched');

  const real = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-real-')));
  const linkDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-link-')));
  const link = path.join(linkDir, 'via-symlink');
  fs.symlinkSync(real, link);
  const both = slugCandidates(link);
  if (both.length !== 2) throw new Error(`symlinked-path candidates = ${both.length}, expected 2`);
  if (both[0] !== slugOfPath(real)) throw new Error('realpath slug must be tried first');
  if (both[1] !== slugOfPath(link)) throw new Error('the literal path must stay as a fallback candidate');

  // A path form must reach the same fixture the slug form reaches.
  const root = path.join(ROOT, 'scripts/fixtures/telemetry');
  const viaSlug = execFileSync('node', [script, '--root', root, '--project', 'demo', '--json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  if (JSON.parse(viaSlug).totals.runs !== 8) throw new Error('slug form regressed');

  // And a miss must print the candidates, not just the first one.
  let stderr = '';
  try {
    execFileSync('node', [script, '--root', root, '--project', '/nonexistent/project-x', '--json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    throw new Error('a missing project must exit non-zero');
  } catch (e) {
    stderr = String(e.stderr || '');
    if (!/tried: /.test(stderr)) throw new Error(`error must name the candidates tried, got: ${stderr.split('\n')[0]}`);
    if (!/available:/.test(stderr)) throw new Error('error must still list the available slugs');
  }
  return 'slug · path · symlinked path all resolve';
});

// --from-json re-renders a saved aggregate without re-walking the transcripts; --json-out saves it.
// The pair is what lets /dashboard and /session-review share one parse instead of paying for two.
//
// Negative control (2026-09-06, applied, observed, reverted): --from-json branch removed from main()
// so the flag fell through to a live aggregate — exit 1, "no telemetry under ... tried: -tmp-...".
check('loop-stats round-trips its aggregate through --json-out / --from-json', () => {
  const script = path.join(ROOT, 'plugins/harness-guards/scripts/loop-stats.js');
  const root = path.join(ROOT, 'scripts/fixtures/telemetry');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-json-'));
  const out = path.join(tmp, 'demo.json');

  execFileSync('node', [script, '--root', root, '--project', 'demo', '--json-out', out], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const saved = JSON.parse(fs.readFileSync(out, 'utf8'));
  if (saved.totals.runs !== 8) throw new Error(`--json-out wrote totals.runs = ${saved.totals.runs}, expected 8`);

  // Rendered from the file alone: --root points nowhere, so a live parse would abort.
  const rendered = execFileSync('node', [script, '--root', path.join(tmp, 'no-such-root'), '--from-json', out],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  if (!/LOOP-STATS/.test(rendered)) throw new Error('--from-json did not render the saved aggregate');
  return '--json-out → --from-json renders without touching transcripts';
});

// The signals fixture pins every transcript shape the operator blocks read. It exists because those
// shapes are internal and undocumented: a Claude Code release that renames `compactMetadata` or
// stops writing hook attachments must break CI here rather than quietly zero a column.
//
// Three of its records exist only to be NOT counted, which is the half of the fixture that matters:
// a prompt that mentions destructive-guard by name, a failed grep whose OUTPUT quotes a guard's
// blocked message (this repo greps its own transcripts, so a matcher that is not anchored at the
// start of the result invents fires out of its own logs), and a `Round 1.` turn a loop wrote to its
// own subagent — byte-identical to a keystroke, and only its shape gives it away.
//
// Negative controls (2026-09-06, each applied by hand, observed, reverted — all exit 1):
//   GUARD_FIRE unanchored (/harness-audit .../ without ^) ... destructive-guard fires = 1, expected 0
//   looksAgentAuthored disabled ............................ droppedAgentShaped = 0, expected 1
//   dedup window 60s → 0s .................................. dedupedRecords = 0, expected 1
//   Task-only spawn lookup (the pre-P0 code) ............... reviewer row absent — agent lands as "subagent"
//   hook attachments keyed per record instead of per toolUseID  otherHooks[0].runs = 3, expected 2
check('loop-stats mines tools, guards and hygiene from the signals fixture', () => {
  const script = path.join(ROOT, 'plugins/harness-guards/scripts/loop-stats.js');
  const raw = execFileSync('node', [script, '--root', path.join(ROOT, 'scripts/fixtures/telemetry'),
    '--project', 'demo-signals', '--json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const d = JSON.parse(raw);
  if (d.warnings !== 0) throw new Error(`${d.warnings} line(s) became unreadable`);

  // tools: five Bash calls, four of which failed — three the same way, one blocked by a guard.
  const bash = d.tools.byName.find((r) => r.name === 'Bash');
  if (!bash || bash.calls !== 6 || bash.errors !== 5) throw new Error(`Bash = ${JSON.stringify(bash)}, expected 6 calls / 5 errors`);
  if (d.tools.totalCalls !== 10) throw new Error(`totalCalls = ${d.tools.totalCalls}, expected 10`);
  if (d.tools.errorClusters.length !== 1) throw new Error(`errorClusters = ${d.tools.errorClusters.length}, expected 1`);
  const [cluster] = d.tools.errorClusters;
  if (cluster.count !== 3 || cluster.tool !== 'Bash') throw new Error(`cluster = ${cluster.count}×${cluster.tool}, expected 3×Bash`);
  // A blocked call and a refused call are the guard and the human, never a crash to cluster.
  if (/no-verify|doesn't want to proceed/.test(cluster.sample)) throw new Error('a guard fire or a denial leaked into the crash clusters');

  if (d.tools.denials.count !== 1) throw new Error(`denials = ${d.tools.denials.count}, expected 1`);
  if (d.tools.denials.reasons[0].reason !== 'use the helper, do not inline it') {
    throw new Error(`denial reason = ${JSON.stringify(d.tools.denials.reasons[0].reason)}`);
  }
  if (d.tools.denials.reasons[0].tool !== 'Edit') throw new Error('the denial must name the tool it refused');
  if (d.tools.subagents.byType.reviewer !== 1) throw new Error('Agent spawn lost — subagent_type never reached the count');
  if (d.tools.planMode.exitPlanMode !== 1 || d.tools.planMode.sessionsWithPlanMode !== 1) throw new Error('plan mode not detected');
  if (d.tools.apiErrors !== 1) throw new Error(`apiErrors = ${d.tools.apiErrors}, expected 1`);

  // The Agent spawn also has to name the row its tokens land in.
  if (!d.agents.some((a) => a.agentType === 'reviewer')) throw new Error('Agent-spawned subagent lost its role — check the Task|Agent join');

  // guards: one real fire, and one guard named in prose that must stay at zero.
  const guards = Object.fromEntries(d.guards.pluginGuards.map((g) => [g.name, g.fires]));
  if (guards['block-no-verify'] !== 1) throw new Error(`block-no-verify fires = ${guards['block-no-verify']}, expected 1`);
  if (guards['destructive-guard'] !== 0) throw new Error('a guard merely named — in a prompt, or inside a failed grep of the logs — was counted as a fire');
  if (d.guards.otherHooks.length !== 1) throw new Error(`otherHooks = ${d.guards.otherHooks.length}, expected 1 (two attachments, one hook)`);
  if (d.guards.otherHooks[0].runs !== 2 || d.guards.otherHooks[0].nonZeroExit !== 1) {
    throw new Error(`hook runs/nonZero = ${d.guards.otherHooks[0].runs}/${d.guards.otherHooks[0].nonZeroExit}, expected 2/1`);
  }

  // hygiene: 10 user turns, minus one agent-shaped and one duplicate, is 8 events.
  const h = d.hygiene;
  if (d.prompts.total !== 10) throw new Error(`prompts.total = ${d.prompts.total}, expected 10`);
  if (h.humanPrompts !== 8) throw new Error(`humanPrompts = ${h.humanPrompts}, expected 8`);
  if (h.droppedAgentShaped !== 1) throw new Error(`droppedAgentShaped = ${h.droppedAgentShaped}, expected 1`);
  if (h.dedupedRecords !== 1) throw new Error(`dedupedRecords = ${h.dedupedRecords}, expected 1`);
  if (h.continuations.count !== 3 || h.continuations.afterAgentTurn !== 3) {
    throw new Error(`continuations = ${h.continuations.count}/${h.continuations.afterAgentTurn}, expected 3/3`);
  }
  if (h.corrections.count !== 1 || h.corrections.proxy !== true) throw new Error('the correction count must be 1 and must carry proxy: true');
  if (h.interrupts !== 1) throw new Error(`interrupts = ${h.interrupts}, expected 1`);
  if (h.compactions.count !== 1 || h.compactions.auto !== 1 || h.compactions.avgPreTokens !== 500000) {
    throw new Error(`compactions = ${JSON.stringify(h.compactions)}`);
  }
  if (h.modelSwitches.count !== 2 || h.modelSwitches.targets['opus[1m]'] !== 2) throw new Error('model switches lost — the wrapper tags arrive in either order');
  if (h.slashCommands['/grilling'] !== 1) throw new Error('a skill-backed slash command must be counted even when <command-message> comes first');
  if (h.skillCalls.grilling !== 1) throw new Error('Skill tool invocation lost');

  // The clean fixture must stay clean: new parsers may not invent signals where there are none.
  const old = JSON.parse(execFileSync('node', [script, '--root', path.join(ROOT, 'scripts/fixtures/telemetry'),
    '--project', 'demo', '--json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
  if (old.prompts.total !== 3) throw new Error(`the signal parsers moved prompts.total to ${old.prompts.total}`);
  if (old.hygiene.continuations.count !== 0 || old.hygiene.interrupts !== 0) throw new Error('hygiene invented a signal on the clean fixture');
  if (old.guards.pluginGuards.some((g) => g.fires)) throw new Error('a guard fired on a fixture with no blocked call');

  return `${d.tools.totalCalls} calls · 1 cluster ×3 · 1 denial · 1 guard fire · ${h.humanPrompts} human prompts`;
});

// The half of the dashboard that says what to do about itself: what is installed against what ran,
// what the last /session-review proposed against what the repo now contains, and the rules that turn
// both into cards. HOME is pointed at an empty directory so the user-level skill roots and the
// installed-plugin manifest cannot make this check depend on the machine it runs on.
//
// The assertion that matters most is the set of rules that stayed SILENT. A rule engine that fires
// on everything is the horoscope this repo keeps refusing to ship, and the thresholds are the only
// thing standing between the two: 3 continuations is below the floor of 5, 1 denial is below 3,
// 2 model switches are below 5. All three are present in the fixture, and none of them may fire.
//
// Negative controls (2026-09-06, each applied by hand, observed, reverted — all exit 1):
//   continue-token threshold 5 → 2 .................... cards gained continue-token
//   grepContract made case-sensitive .................. humanizer card = pending, expected promoted
//   DISPATCH/HABIT cards given state 'pending' ........ latest.pending = 4, expected 2
//   parseReviewCards regex loosened to /^▸/ ........... 5 cards parsed from a 4-card report
//   usedNotInstalled counting typed /names again ...... usedNotInstalled = [model], expected []
check('loop-stats reads the skill inventory, the review lifecycle, and fires cards only on evidence', () => {
  const script = path.join(ROOT, 'plugins/harness-guards/scripts/loop-stats.js');
  const root = path.join(ROOT, 'scripts/fixtures/telemetry');
  const repo = path.join(ROOT, 'scripts/fixtures/repo');
  const emptyHome = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-home-'));
  const run = (args) => JSON.parse(execFileSync('node', [script, ...args], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, HOME: emptyHome },
  }));

  const d = run(['--root', root, '--project', 'demo-signals', '--repo', repo, '--json']);

  // inventory: two project skills, one of them invoked in the transcript.
  if (d.skills.bySource.project !== 2) throw new Error(`project skills = ${d.skills.bySource.project}, expected 2`);
  const grilling = d.skills.used.find((u) => u.name === 'grilling');
  if (!grilling || grilling.viaSkillTool !== 1 || grilling.viaSlash !== 1) {
    throw new Error(`grilling = ${JSON.stringify(grilling)}, expected 1 via the Skill tool and 1 typed`);
  }
  // advice: the unused project skill is an uninstall candidate with the 'unused' reason and its own
  // word count; the used one is kept; a typed built-in (/model) is neither. Outcomes: grilling was
  // followed by a bare «continua», which is counted, and by nothing that looks like a correction.
  // caught: the receipt is a list of events, each one traceable. The repo fixture holds one promoted
  // review card, one A/B row, one verified and one falsified prediction; the signals transcript holds
  // one guard fire (block-no-verify) and no rejected workflow. 1+1+1+1+1 = 5, plus the fixture's
  // LEARNINGS.md entries. The advisory repeat-tool-guard never counts as a catch.
  const cg = d.caught;
  if (!cg) throw new Error('caught missing');
  if (cg.guardFires.length !== 1 || cg.guardFires[0].name !== 'block-no-verify' || cg.guardFires[0].fires !== 1) throw new Error(`caught.guardFires = ${JSON.stringify(cg.guardFires)}`);
  if (cg.promoted.length !== 1) throw new Error(`caught.promoted = ${cg.promoted.length}, expected 1`);
  if (cg.ab.length !== 1 || cg.predictions.verified !== 1 || cg.predictions.falsified !== 1) throw new Error(`caught savings drifted: ${JSON.stringify({ ab: cg.ab.length, p: cg.predictions })}`);
  if (cg.total !== 5 + cg.learnings) throw new Error(`caught.total = ${cg.total}, expected ${5 + cg.learnings}`);
  if (!d.cards.some((c) => c.rule === 'harness-caught')) throw new Error('harness-caught card did not fire on a fixture with 5 events');
  const adv = d.skills.advice;
  if (!adv || JSON.stringify(adv.keep) !== '["grilling"]') throw new Error(`advice.keep = ${JSON.stringify(adv && adv.keep)}`);
  if (adv.uninstall.length !== 1 || adv.uninstall[0].name !== 'unused-one') throw new Error(`advice.uninstall = ${JSON.stringify(adv.uninstall)}`);
  if (adv.uninstall[0].reasons[0].code !== 'unused' || adv.uninstall[0].words !== 17) throw new Error(`uninstall reason drifted: ${JSON.stringify(adv.uninstall[0].reasons)}`);
  if (adv.improve.length !== 0) throw new Error(`advice.improve fired on one use: ${JSON.stringify(adv.improve)}`);
  const oc = d.hygiene.skillOutcomes.grilling;
  if (!oc || oc.uses !== 1 || oc.continued !== 1 || oc.corrected !== 0) throw new Error(`skillOutcomes.grilling = ${JSON.stringify(oc)}`);
  if (JSON.stringify(d.skills.installedNotUsed.project) !== JSON.stringify(['unused-one'])) {
    throw new Error(`installedNotUsed.project = ${JSON.stringify(d.skills.installedNotUsed.project)}`);
  }
  // A typed /model is a built-in, not a skill someone deleted.
  if (d.skills.usedNotInstalled.length !== 0) throw new Error(`usedNotInstalled = ${JSON.stringify(d.skills.usedNotInstalled)}, expected []`);
  if (!d.skills.roles.includes('reviewer')) throw new Error('.claude/agents roles not read');

  // lifecycle: four cards, one promoted by a term that IS in the contract, one pending because its
  // term is not, one skill card pending because nothing of that name is installed, one n/a.
  const rv = d.reviews;
  if (!rv || !rv.latest) throw new Error('the session-review report was not found');
  if (rv.latest.cards.length !== 4) throw new Error(`cards parsed = ${rv.latest.cards.length}, expected 4`);
  const byState = rv.latest.cards.map((c) => `${c.type}:${c.state}`);
  const want = ['AGENTS.md RULE:promoted', 'AGENTS.md RULE:pending', 'SKILL CANDIDATE:pending', 'HABIT:n/a'];
  if (JSON.stringify(byState) !== JSON.stringify(want)) throw new Error(`states = ${JSON.stringify(byState)}`);
  if (!/^AGENTS\.md:\d+$/.test(rv.latest.cards[0].evidence)) throw new Error(`promotion evidence = ${rv.latest.cards[0].evidence}, expected AGENTS.md:<line>`);
  if (rv.latest.promoted !== 1 || rv.latest.pending !== 2) throw new Error(`promoted/pending = ${rv.latest.promoted}/${rv.latest.pending}, expected 1/2`);

  // cards: exactly the three the evidence supports, and not one of the three below threshold.
  const fired = d.cards.map((c) => c.rule).sort();
  const expected = ['harness-caught', 'repeated-crash', 'review-pending', 'review-stale'];
  if (JSON.stringify(fired) !== JSON.stringify(expected)) throw new Error(`cards = ${JSON.stringify(fired)}, expected ${JSON.stringify(expected)}`);
  for (const belowThreshold of ['continue-token', 'denials-as-rules', 'manual-model-switch', 'skill-shelfware']) {
    if (!d.rulesSilent.includes(belowThreshold)) throw new Error(`${belowThreshold} fired below its threshold`);
  }
  for (const c of d.cards) {
    if (!c.evidence || !c.doesNotProve || !c.source) throw new Error(`card ${c.rule} is missing evidence, its limits, or its source field`);
  }

  // Without --repo there is no contract to grep and no report to read: absent, not empty.
  const noRepo = run(['--root', root, '--project', 'demo-signals', '--json']);
  if (noRepo.reviews !== null) throw new Error('reviews must be null when no repo carries a report');
  if (noRepo.cards.some((c) => c.rule === 'review-pending')) throw new Error('a lifecycle card fired with no lifecycle to read');

  // And a project with the same repo but a clean transcript fires only the lifecycle cards: a card
  // needs evidence in the window, not merely a repo that has one.
  const clean = run(['--root', root, '--project', 'demo', '--repo', repo, '--json']);
  if (clean.cards.some((c) => c.rule === 'repeated-crash')) throw new Error('a crash card fired on a transcript with no failures');

  return `${d.skills.installed} skills · ${rv.latest.cards.length} review cards (${rv.latest.promoted} promoted) · ${d.cards.length} cards · ${d.rulesSilent.length} silent`;
});

// /dashboard's whole claim is that it costs nothing: the script counts, the command prints. A version
// of it that opened a .jsonl "for more context" would be a token-hungry command wearing a free one's
// description, and the failure would be invisible — the report would still render.
//
// It also has to survive the two installs. Under the plugin, ${CLAUDE_PLUGIN_ROOT} resolves; under
// `install.sh --target claude`, which copies scripts/ next to the commands, only the :-.claude
// fallback does. A command that hardcodes either one is broken in the other.
//
// Negative controls (2026-09-06, each applied, observed, reverted — all exit 1):
//   ${CLAUDE_PLUGIN_ROOT} without the :-.claude fallback ... "must use the ${CLAUDE_PLUGIN_ROOT:-.claude} form"
//   disable-model-invocation removed ...................... "must be manual-only"
//   a Read of a .jsonl added to the body .................. "must not read transcripts itself"
// harness-panel is the page the operator shows someone else, so two things must hold whatever it counts: no prompt
// text ever reaches the page (it counts, it does not quote), and the page makes no network request unless asked.
// The counts are asserted on a transcript small enough to check by hand.
//
// Negative controls (2026-11-26, each applied to harness-panel.js, observed, reverted — all exit 1):
//   subagent (sidechain) prompts counted ......... "the panel miscounts the fixture: …" (got [1,4,1,…])
//   tool results counted as prompts .............. same message (got [1,4,1,…])
//   every blocked run counted as a catch ......... same message (got […,3,1,…])
//   the font link written without --web-fonts .... "the page names a network address without --web-fonts"
//   a prompt's text written into the footer ...... "the page quotes a prompt — it may only count"
//   the quota warning disabled ................... "a quota 30 points ahead of the week is not flagged"
check('harness-panel counts from local files, quotes no prompt, and makes no network request unless asked', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-panel-'));
  try {
    const proj = path.join(tmp, 'projects', '-home-demo-app');
    fs.mkdirSync(proj, { recursive: true });
    const now = new Date().toISOString();
    const u = (content, extra = {}) => JSON.stringify({ type: 'user', timestamp: now, message: { role: 'user', content }, ...extra });
    const spec = { plan: { root: '/r', waves: [['01'], ['02', '03']], tickets: [{ id: '01', blockedBy: [] }, { id: '02', blockedBy: ['01'] }, { id: '03', blockedBy: [] }] }, brief: 'b',
      handoff: { status: 'blocked', summary: '1 landed, 2 blocked, 0 waiting', blocker: '02: Preflight failed — fix before commit · 03: [FAIL] a — x' } };
    fs.writeFileSync(path.join(proj, 's1.jsonl'), [
      u('Build the ZEBRA-SECRET invoice export for the client'),
      u('dale'),
      u([{ type: 'text', text: 'no, te dije que sin tocar la base' }]),
      u([{ type: 'tool_result', tool_use_id: 't', content: 'x' }]),
      u('a subagent prompt', { isSidechain: true }),
      u('<command-name>/model</command-name>'),
      u(`<task-notification><task-id>w1</task-id><result>${JSON.stringify(spec)}</result></task-notification>`),
      JSON.stringify({ type: 'assistant', timestamp: now, message: { role: 'assistant', content: [{ type: 'tool_use', id: 't', name: 'Skill', input: { skill: 'acme:polish' } }] } }),
    ].join('\n') + '\n');
    const gateLog = path.join(tmp, 'gate.ndjson');
    fs.writeFileSync(gateLog, [['blocked', 1], ['blocked', 2], ['green', 1], ['blocked', 1]].map(([result, attempt]) => JSON.stringify({ ts: now, repo: 'app', result, attempt })).join('\n') + '\n');
    const quota = path.join(tmp, 'quota.json');
    fs.writeFileSync(quota, JSON.stringify({ rate_limits: { seven_day: { used_percentage: 80, resets_at: Math.floor(Date.now() / 1000) + 3.5 * 86400 } } }));
    const coachFile = path.join(tmp, 'coach.json');
    fs.writeFileSync(coachFile, JSON.stringify({ generatedAt: now, period: 'week 48', insights: [{ title: 'COACH-TITLE <b>', evidence: 'saw it', action: 'do this', snippet: 'a rule', kind: 'rule' }, { title: 'no action' }] }));
    const env = { PATH: process.env.PATH, HOME: tmp, HARNESS_PROJECTS_DIR: path.join(tmp, 'projects'), HARNESS_GATE_LOG: gateLog, HARNESS_COACH_FILE: coachFile };
    const script = path.join(ROOT, 'plugins/harness-guards/scripts/harness-panel.js');
    const run = (...a) => execFileSync('node', [script, ...a], { env, encoding: 'utf8' });
    const j = JSON.parse(run('--json', '--quota-file', quota));
    const got = [j.sessions, j.prompts, j.continuations, j.correctionSessions, j.modelSwitches, j.spec.landed, j.spec.blocked, j.spec.friction, j.spec.working, j.spec.waves, j.spec.perWave,
      j.gate.catches, j.gate.fixed, JSON.stringify(j.topSkills), j.quota.used, j.quota.elapsed, j.unused.includes('develop-spec')];
    const want = [1, 3, 1, 1, 1, 1, 2, 1, 1, 2, 1.5, 2, 1, '[["polish",1]]', 80, 50, true];
    if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`the panel miscounts the fixture: a tool result or a subagent prompt counted as a prompt, consecutive blocks counted as separate catches, or a waves result misread (got ${JSON.stringify(got)})`);
    const out = path.join(tmp, 'p.html');
    run('--out', out, '--lang', 'es', '--quota-file', quota);
    const html = fs.readFileSync(out, 'utf8');
    if (/ZEBRA-SECRET|te dije/.test(html)) throw new Error('the page quotes a prompt — it may only count');
    if (!html.includes('COACH-TITLE &lt;b&gt;') || html.includes('no action')) throw new Error('the coach notes are not rendered escaped, or a note with no action was shown');
    run('--out', out, '--no-coach');
    if (/COACH-TITLE/.test(fs.readFileSync(out, 'utf8'))) throw new Error('--no-coach still shows the coach notes: they may paraphrase prompts and must stay off a page meant for others');
    if (/https?:\/\//.test(html)) throw new Error('the page names a network address without --web-fonts');
    if (!/30 puntos por delante de la semana/.test(html)) throw new Error('a quota 30 points ahead of the week is not flagged');
    run('--out', out, '--web-fonts');
    if (!/fonts\.googleapis\.com/.test(fs.readFileSync(out, 'utf8'))) throw new Error('--web-fonts did not add the font stylesheet');
    const empty = execFileSync('node', [script, '--out', out], { env: { PATH: process.env.PATH, HOME: path.join(tmp, 'nobody') }, encoding: 'utf8' });
    if (!empty.includes(`file://${out}`) || !/The gate log is empty/.test(fs.readFileSync(out, 'utf8'))) throw new Error('a machine with no transcripts and no gate log must still get a page that says so');
    return 'fixture counted by hand · no prompt text on the page · no network without --web-fonts · quota ahead flagged · empty machine still renders · coach notes escaped, off with --no-coach';
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// Missions are the A/B's meter: what a ticket cost, per round, and whether its commit passed CI. Asserted on a fixture
// small enough to price by hand: every seat bills 1M input + 1M cache-read tokens on claude-opus-5-5 = $4.20.
//
// Negative controls (2026-12-08, each applied, observed, reverted — all exit 1):
//   cache reads billed at 0.1x input instead of the model's own `cr` ... "a seat is mispriced"
//   the carried-over ticket counted (no `mine.length` guard) ......... "the panel miscounts the missions"
//   worktree directories not read ................................... "the panel miscounts the missions"
//   a ticket approved with skipped checks counted as verified ........ "the panel miscounts the missions"
check('missions: a ticket is priced from its seats, counted once, and matched to CI by its commit', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-missions-'));
  try {
    const now = new Date().toISOString();
    const usage = { input_tokens: 1000000, output_tokens: 0, cache_read_input_tokens: 1000000, cache_creation_input_tokens: 0 };
    const seat = JSON.stringify({ type: 'assistant', timestamp: now, message: { id: 'm', model: 'claude-opus-5-5', role: 'assistant', content: [], usage } }) + '\n';
    // run: a project dir, a session, a run record, and one transcript per seat label.
    const run = (projDir, session, wfId, result, labels) => {
      const s = path.join(projDir, session);
      fs.mkdirSync(path.join(s, 'workflows'), { recursive: true });
      fs.mkdirSync(path.join(s, 'subagents', 'workflows', wfId), { recursive: true });
      fs.writeFileSync(path.join(projDir, `${session}.jsonl`), '');
      const progress = labels.map((label, i) => ({ type: 'workflow_agent', agentId: `${wfId}a${i}`, label }));
      fs.writeFileSync(path.join(s, 'workflows', `${wfId}.json`), JSON.stringify({ workflowName: 'develop-phase', timestamp: now, durationMs: 1000, result, workflowProgress: progress }));
      for (const p of progress) fs.writeFileSync(path.join(s, 'subagents', 'workflows', wfId, `agent-${p.agentId}.jsonl`), seat);
    };
    const projects = path.join(tmp, 'projects');
    const app = path.join(projects, '-home-demo-app');
    // 1. a develop-phase ticket: approved, checks ran, commit abc123, two rounds (3 seats = $12.60, round 2 = $4.20).
    run(app, 's1', 'wf_one', { approved: true, preflightPassed: true, iterations: 2, commit: 'abc123' }, ['impl:iter1', 'review:iter1', 'impl:iter2']);
    // 2. a waves run in a worktree: ticket 01 worked and approved but its checks were skipped; ticket 02 is carried
    //    over from an earlier run (no seat here) and must not be counted again.
    run(path.join(projects, '-home-demo-app--claude-worktrees-w1'), 's2', 'wf_two', { tickets: [
      { id: '01', status: 'done', hash: 'def456', reason: 'Preflight skipped checks outside allowSkipped' },
      { id: '02', status: 'done', hash: 'aaa111' },
    ] }, ['01:impl:iter1']);
    // 3. a run that recorded no verdict: not a ticket.
    run(app, 's3', 'wf_plan', { plan: { waves: [] } }, ['analyst']);
    const ciLog = path.join(tmp, 'ci.ndjson');
    fs.writeFileSync(ciLog, [
      { ts: now, repo: 'app', branch: 'main', sha: 'abc123ffff', conclusion: 'success', minutes: 3 },
      { ts: now, repo: 'app', branch: 'main', sha: 'def456ffff', conclusion: 'failure', minutes: 4 },
    ].map((r) => JSON.stringify(r)).join('\n') + '\n');

    const L = require(path.join(ROOT, 'plugins/harness-guards/scripts/loop-stats.js'));
    const one = L.missionsOf(path.join(app, 's1'))[0];
    if (!one || Math.abs(one.costUsd - 12.6) > 1e-9 || Math.abs(one.costByRound[2] - 4.2) > 1e-9) throw new Error(`a seat is mispriced: cache reads on claude-opus-5-5 bill at $0.20/MTok, not 0.1x input (got ${one && one.costUsd})`);

    const env = { PATH: process.env.PATH, HOME: tmp, HARNESS_PROJECTS_DIR: projects, HARNESS_GATE_LOG: path.join(tmp, 'none'), HARNESS_CI_LOG: ciLog };
    const script = path.join(ROOT, 'plugins/harness-guards/scripts/harness-panel.js');
    const m = JSON.parse(execFileSync('node', [script, '--json'], { env, encoding: 'utf8' })).missions;
    const got = [m.tickets, m.approved, m.verified, m.ciChecked, m.ciGreen, m.greenPct, m.spentUsd, m.reworkPct, m.perGreen];
    const want = [2, 2, 1, 2, 1, 50, 16.8, 25, 16.8];
    if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`the panel miscounts the missions: a carried-over ticket counted, a worktree not read, or a skipped check counted as verified (got ${JSON.stringify(got)})`);
    const out = path.join(tmp, 'p.html');
    execFileSync('node', [script, '--out', out, '--lang', 'es'], { env, encoding: 'utf8' });
    const html = fs.readFileSync(out, 'utf8');
    if (!html.includes('Misiones aprobadas cuyo commit pasó el CI') || !html.includes('CI por repositorio') || !html.includes('Coste por ticket')) throw new Error('the page lacks the missions, CI or cost block');
    return 'seats priced by hand · carried-over ticket counted once · worktree read · skipped checks not verified · CI matched on a short sha';
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// weekly-review is the invitation the first dashboard never had: it was shipped, and not opened once in two months.
// It runs on every session start, so what matters is when it stays quiet, that it never calls a model on its own,
// and that the part that costs tokens is off until the operator turns it on.
//
// Negative controls (2026-11-26, each applied to weekly-review.js, observed, reverted — all exit 1):
//   the no-transcripts exit removed ............ "with no transcripts on the machine there is nothing to review, and the hook spoke"
//   the startup-only condition removed ......... "the hook spoke on a resumed session or on another event"
//   the once-a-week condition removed .......... "the invitation came back in the same week"
//   `coach === true` loosened to `!== false` ... "with the coach off the hook asked the session to start an agent — that costs tokens nobody agreed to"
//   the `enabled === false` exit removed ....... "\"enabled\": false did not silence the hook"
//   lastRun written without the rest of cfg .... "recording the week dropped the operator's config"
check('weekly-review invites once a week with a link, stays quiet otherwise, and asks for an agent only when the coach is on', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-weekly-'));
  try {
    const script = path.join(ROOT, 'plugins/harness-guards/scripts/hooks/weekly-review.js');
    const cfgFile = path.join(tmp, 'weekly.json');
    const projects = path.join(tmp, 'projects');
    const run = (payload, extra = {}) => execFileSync('node', [script], { input: JSON.stringify(payload), encoding: 'utf8',
      env: { PATH: process.env.PATH, HOME: tmp, XDG_CACHE_HOME: path.join(tmp, 'cache'), HARNESS_WEEKLY_FILE: cfgFile, HARNESS_PROJECTS_DIR: projects, HARNESS_WEEKLY_DRY: '1', ...extra } });
    const start = { hook_event_name: 'SessionStart', source: 'startup' };
    if (run(start) !== '') throw new Error('with no transcripts on the machine there is nothing to review, and the hook spoke');
    fs.mkdirSync(path.join(projects, '-p'), { recursive: true });
    if (run({ ...start, source: 'resume' }) !== '' || run({ hook_event_name: 'Stop' }) !== '') throw new Error('the hook spoke on a resumed session or on another event');
    const first = JSON.parse(run(start));
    const link = `file://${path.join(tmp, 'cache', 'harness-audit', 'panel', 'index.html')}`;
    if (!first.systemMessage.includes(link) || !first.hookSpecificOutput.additionalContext.includes(link)) throw new Error('the invitation does not carry a file:// link to the panel');
    if (/agent|sonnet|coach-brief/i.test(first.hookSpecificOutput.additionalContext)) throw new Error('with the coach off the hook asked the session to start an agent — that costs tokens nobody agreed to');
    if (!JSON.parse(fs.readFileSync(cfgFile, 'utf8')).lastRun) throw new Error('the week was not recorded');
    if (run(start) !== '') throw new Error('the invitation came back in the same week');
    const old = new Date(Date.now() - 8 * 86400000).toISOString();
    fs.writeFileSync(cfgFile, JSON.stringify({ lastRun: old, coach: true, lang: 'es', quotaFile: '/q.json' }));
    const coach = JSON.parse(run(start));
    const ctx = coach.hookSpecificOutput.additionalContext;
    if (!/ONE background agent \(model sonnet, high effort\)/.test(ctx) || !ctx.includes('--coach-brief --lang es') || !ctx.includes('--quota-file "/q.json"') || !/^Tu resumen semanal/.test(coach.systemMessage)) {
      throw new Error('with the coach on, the session is not told to run one Sonnet agent on the brief, or the config (language, quota file) did not reach the commands');
    }
    const kept = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
    if (kept.coach !== true || kept.quotaFile !== '/q.json' || kept.lastRun === old) throw new Error('recording the week dropped the operator\'s config');
    fs.writeFileSync(cfgFile, JSON.stringify({ enabled: false }));
    if (run(start) !== '') throw new Error('"enabled": false did not silence the hook');
    return 'no transcripts → quiet · startup only · link in the invitation · once per week · coach off → no agent · coach on → one Sonnet agent · config kept · enabled:false silences';
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// quota-watch speaks at session start and economy mode changes which models review: both must be impossible to
// trigger by accident. The hook is silent without a snapshot, warns once a day, never switches anything itself, and
// economy mode ends with the week. In the loop, economy moves the review seats to sonnet and the implementer to
// medium effort, and never breaks D25a to do it.
//
// Negative controls (2026-11-26, each applied, observed, reverted — all exit 1):
//   the threshold test removed (hook) ............ "5 points ahead of the week is under the threshold, and the hook warned"
//   the two-day staleness test removed ........... "a snapshot three days old describes another moment, and the hook warned from it"
//   the once-a-day test removed .................. "the warning came back the same day"
//   the warning writing `on: true` ............... "the hook must have the session PROPOSE economy mode, and must not turn it on itself"
//   --economy on ignoring the snapshot's reset ... "economy mode does not end at the weekly reset the snapshot names"
//   the expiry test made `if (false)` ............ "economy mode outlived the week it was chosen for"
//   the family guard dropped from economy (loop) . "economy moved a reviewer into the implementer's family — …" (got [null,null,null,false,"blocked"])
//   EFFORT left empty ............................ "economy: true did not put the reviewers on sonnet and the implementer at medium effort, …"
//   economy on unless false ...................... "without economy the line-up or the effort changed"
check('quota-watch warns only when usage runs ahead of the week, economy mode ends with the week, and the loop honours economy without breaking D25a', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-quota-'));
  try {
    const script = path.join(ROOT, 'plugins/harness-guards/scripts/hooks/quota-watch.js');
    const cfgFile = path.join(tmp, 'weekly.json'), stateFile = path.join(tmp, 'economy.json'), quotaFile = path.join(tmp, 'quota.json');
    const env = { PATH: process.env.PATH, HOME: tmp, HARNESS_WEEKLY_FILE: cfgFile, HARNESS_ECONOMY_FILE: stateFile };
    const start = JSON.stringify({ hook_event_name: 'SessionStart', source: 'startup' });
    const hook = (input = start) => execFileSync('node', [script], { input, env, encoding: 'utf8' });
    const cli = (...a) => execFileSync('node', [script, '--economy', ...a], { env, encoding: 'utf8' }).trim();
    const snap = (used, daysLeft, at = new Date()) => fs.writeFileSync(quotaFile, JSON.stringify({ at: at.toISOString(), rate_limits: { seven_day: { used_percentage: used, resets_at: Math.floor(Date.now() / 1000 + daysLeft * 86400) } } }));
    if (hook() !== '') throw new Error('with no quota snapshot configured the hook spoke');
    fs.writeFileSync(cfgFile, JSON.stringify({ quotaFile, lang: 'es' }));
    snap(55, 3.5);
    if (hook() !== '') throw new Error('5 points ahead of the week is under the threshold, and the hook warned');
    snap(80, 3.5, new Date(Date.now() - 3 * 86400000));
    if (hook() !== '') throw new Error('a snapshot three days old describes another moment, and the hook warned from it');
    snap(80, 3.5);
    if (hook(JSON.stringify({ hook_event_name: 'SessionStart', source: 'resume' })) !== '') throw new Error('the hook spoke on a resumed session');
    const warn = JSON.parse(hook());
    const ctx = warn.hookSpecificOutput.additionalContext;
    if (!/80 % usado con el 50 % de la semana transcurrido \(30 puntos por delante\)/.test(warn.systemMessage)) throw new Error(`the warning does not state used, elapsed and the lead (got ${warn.systemMessage})`);
    if (!/single yes\/no question/.test(ctx) || !ctx.includes('--economy on') || fs.existsSync(stateFile) && JSON.parse(fs.readFileSync(stateFile, 'utf8')).on) throw new Error('the hook must have the session PROPOSE economy mode, and must not turn it on itself');
    if (hook() !== '') throw new Error('the warning came back the same day');
    if (cli('status') !== 'economy mode off') throw new Error('status reports economy on before anyone chose it');
    if (!/^economy mode on until /.test(cli('on'))) throw new Error('--economy on did not turn it on');
    const until = Date.parse(JSON.parse(fs.readFileSync(stateFile, 'utf8')).until);
    if (Math.abs(until - (Date.now() + 3.5 * 86400000)) > 60000) throw new Error('economy mode does not end at the weekly reset the snapshot names');
    const on = JSON.parse(hook());
    if (!/economy: true/.test(on.hookSpecificOutput.additionalContext) || !/^Modo economía activo hasta el /.test(on.systemMessage)) throw new Error('while economy is on, the session is not told to pass economy: true to the loops');
    fs.writeFileSync(stateFile, JSON.stringify({ on: true, until: new Date(Date.now() - 1000).toISOString() }));
    const ended = JSON.parse(hook());
    if (!/se apagó solo/.test(ended.systemMessage) || JSON.parse(fs.readFileSync(stateFile, 'utf8')).on !== false) throw new Error('economy mode outlived the week it was chosen for');
    fs.writeFileSync(cfgFile, JSON.stringify({ quotaFile, quota: false }));
    fs.writeFileSync(stateFile, '{}');
    if (hook() !== '') throw new Error('"quota": false did not silence the hook');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  const harness = `
    const src = require('fs').readFileSync(process.argv[1], 'utf8').replace(/^export /m, '');
    const AsyncFn = Object.getPrototypeOf(async function () {}).constructor;
    const run = async (args) => {
      const seen = {};
      const out = await new AsyncFn('args', 'agent', 'log', 'phase', src)({ preparer: false, maxIter: 1, ...args }, async (_p, o) => {
        const k = String(o.label).split(':')[0]; seen[k] = [o.model, o.effort || null];
        return k === 'preflight' ? { exitCode: 0, skipped: [], failedCheck: null, tail: '' } : k === 'impl' ? 'impl' : '[PASS] a — x\\nAPPROVED';
      }, () => {}, () => {});
      return [seen.impl, seen.review, seen.spec, out.economy === true, out.handoff.status];
    };
    (async () => console.log(JSON.stringify({
      off: await run({}),
      on: await run({ economy: true }),
      sonnetImpl: await run({ economy: true, models: { implementer: 'sonnet' } }),
      external: await run({ economy: true, models: { reviewer: 'openrouter/z-ai/glm-5' } }),
    })))().catch((e) => console.log('THREW ' + e.stack));
  `;
  const out = execFileSync('node', ['-e', harness, path.join(ROOT, 'plugins/harness-loops/workflows/develop-phase.js')], { encoding: 'utf8' }).trim();
  if (out.startsWith('THREW')) throw new Error(`the develop-phase loop throws when run — ${out.slice(6)}`);
  const r = JSON.parse(out);
  const want = {
    off: [[['opus', null], ['fable', null], ['fable', null], false, 'complete'], 'without economy the line-up or the effort changed'],
    on: [[['opus', 'medium'], ['sonnet', null], ['sonnet', null], true, 'complete'], 'economy: true did not put the reviewers on sonnet and the implementer at medium effort, or the result does not say economy ran'],
    sonnetImpl: [[['sonnet', 'medium'], ['fable', null], ['fable', null], true, 'complete'], "economy moved a reviewer into the implementer's family — D25a has no override, economy included"],
  };
  for (const [k, [v, why]] of Object.entries(want)) {
    if (JSON.stringify(r[k]) !== JSON.stringify(v)) throw new Error(`${why} (got ${JSON.stringify(r[k])})`);
  }
  // An external reviewer runs through a relay seat (the scout tier), never as sonnet itself.
  if (r.external[1][0] === 'sonnet') throw new Error(`economy replaced an external reviewer the operator configured (got ${JSON.stringify(r.external)})`);
  return 'silent without a snapshot · threshold · stale snapshot ignored · once a day · proposes, never switches · ends at the reset · loop: reviewers → sonnet, implementer medium, D25a kept, external reviewer kept';
});

// ci-watch brings GitHub's verdict on main back into the session. It runs on every session start with the network
// involved, so it must never block and never speak without cause: gh absent or failing is silence, a fork's gh is
// pointed at origin with -R (without it, gh answers for the upstream), and the push hook never calls gh at all. The
// log is a contract with the panel (ticket 05): exact keys, one record per repo+sha+workflow+conclusion.
//
// Negative controls (first two 2026-12-06, the rest 2026-12-09; each applied, observed, reverted — all exit 1):
//   gh's error written to stderr ........ "gh is not installed: the hook must exit 0 and say nothing (… stderr "ci-watch: spawnSync … ENOENT")"
//   the success test dropped ............ "main is green: the hook must exit 0 and say nothing (… "CI rojo en main: CI en eeeeeee, …")"
//   dedup key without conclusion ........ "a rerun that turned a logged failure green was not logged as its own row (rows for that sha: failure)"
//   verdict = newest run of any workflow  "a green workflow on the same push hid a red CI, or «desde» mixed workflows (got undefined)"
//   `-C <dir>` ignored on push .......... "git -C <dir> push did not note <dir>'s repo and HEAD (got null)"
check('ci-watch says when main is red, stays silent when green or when gh is absent, logs each run once, and notes the sha after a push', () => {
  const script = path.join(ROOT, 'plugins/harness-guards/scripts/hooks/ci-watch.js');
  const { parseOrigin } = require(script);
  const origins = {
    'git@github.com:o/r.git': 'o/r', 'git@github.com:o/r': 'o/r', 'https://github.com/o/r.git': 'o/r',
    'https://github.com/o/r': 'o/r', 'ssh://git@github.com/o/r.git': 'o/r',
    'git@gitlab.com:o/r.git': null, 'https://example.com/o/r.git': null, '/srv/repos/r': null, '': null,
  };
  for (const [url, want] of Object.entries(origins)) {
    if (parseOrigin(url) !== want) throw new Error(`parseOrigin(${JSON.stringify(url)}) gave ${JSON.stringify(parseOrigin(url))}, expected ${JSON.stringify(want)}`);
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-ci-'));
  try {
    const repo = path.join(tmp, 'repo');
    const git = (...a) => execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8', stdio: 'pipe' }).trim();
    fs.mkdirSync(repo);
    git('init', '-q');
    git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'x');
    git('remote', 'add', 'origin', 'git@github.com:o/r.git');
    const logFile = path.join(tmp, 'ci-log.ndjson'), pendingFile = path.join(tmp, 'ci-pending.ndjson');
    const ghArgs = path.join(tmp, 'gh-args'), ghOut = path.join(tmp, 'gh-out.json'), gh = path.join(tmp, 'gh');
    fs.writeFileSync(gh, '#!/bin/sh\necho "$@" >> "$GH_ARGS"\n[ -n "$GH_FAIL" ] && { echo boom >&2; exit 1; }\ncat "$GH_OUT"\n', { mode: 0o755 });
    const env = { PATH: process.env.PATH, HOME: tmp, HARNESS_CI_LOG: logFile, HARNESS_CI_PENDING: pendingFile, HARNESS_GH: gh, GH_ARGS: ghArgs, GH_OUT: ghOut };
    const run = (payload, extra = {}) => {
      const r = require('node:child_process').spawnSync('node', [script], { input: JSON.stringify(payload), env: { ...env, ...extra }, encoding: 'utf8' });
      return { code: r.status, out: r.stdout, err: r.stderr };
    };
    const start = (cwd = repo) => ({ hook_event_name: 'SessionStart', source: 'startup', cwd });
    const fixture = (name) => fs.copyFileSync(path.join(ROOT, 'scripts/fixtures/ci', `gh-run-list-${name}.json`), ghOut);

    fixture('red');
    const red = run(start());
    if (red.code !== 0 || red.err) throw new Error(`a red main must not block the session (exit ${red.code}, stderr ${red.err.trim()})`);
    const msg = JSON.parse(red.out || '{}').systemMessage;
    if (msg !== 'CI rojo en main: CI en bbbbbbb, desde 2026-12-04') throw new Error(`the red notice is not the one line «CI rojo en main: <workflow> en <sha7>, desde <first red day>» (got ${JSON.stringify(msg)})`);
    if (!fs.readFileSync(ghArgs, 'utf8').includes('run list -R o/r --branch main')) throw new Error(`gh was not pointed at origin with -R (called with ${fs.readFileSync(ghArgs, 'utf8').trim()})`);
    const records = () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
    const KEYS = 'ts,repo,branch,sha,workflow,conclusion,minutes';
    const logged = records();
    const bad = logged.find((r) => Object.keys(r).join() !== KEYS);
    if (bad) throw new Error(`a CI log record does not have exactly the keys {${KEYS}} the panel reads (got ${JSON.stringify(bad)})`);
    if (logged.length !== 4 || logged.some((r) => r.repo !== 'o/r' || r.branch !== 'main')) throw new Error(`the red fixture holds four completed runs on o/r main and one still running; the log has ${JSON.stringify(logged)}`);
    const b = logged.find((r) => r.sha === 'b'.repeat(40));
    if (!b || b.conclusion !== 'failure' || b.workflow !== 'CI' || b.minutes !== 4.5 || b.ts !== '2026-12-05T10:00:00Z') throw new Error(`the record of the failing run is wrong (got ${JSON.stringify(b)}; expected minutes 4.5 and ts = the run's start)`);
    run(start());
    if (records().length !== 4) throw new Error(`a second session start logged the same runs again (${records().length} records, expected 4)`);

    const quiet = (why, r) => { if (r.code !== 0 || r.out || r.err) throw new Error(`${why}: the hook must exit 0 and say nothing (exit ${r.code}, stdout ${JSON.stringify(r.out)}, stderr ${JSON.stringify(r.err)})`); };
    fixture('green');
    quiet('main is green', run(start()));
    if (records().length !== 5) throw new Error(`the green fixture adds one new run and repeats one already logged; the log has ${records().length} records, expected 5`);
    // A rerun that turns the failing sha green gets its own row, so the panel (latest row per sha) reads it green.
    const rerun = { conclusion: 'success', createdAt: '2026-12-05T10:00:00Z', headSha: 'b'.repeat(40), status: 'completed', updatedAt: '2026-12-05T11:00:00Z', workflowName: 'CI' };
    fs.writeFileSync(ghOut, JSON.stringify([rerun]));
    quiet('a rerun turned the failure green', run(start()));
    const bRows = records().filter((r) => r.sha === 'b'.repeat(40)).map((r) => r.conclusion).join();
    if (bRows !== 'failure,success') throw new Error(`a rerun that turned a logged failure green was not logged as its own row (rows for that sha: ${bRows})`);
    // The verdict is per workflow: a green CodeQL on the same push does not hide a red CI, and «desde» is CI's own streak.
    fs.writeFileSync(ghOut, JSON.stringify([
      { conclusion: 'success', createdAt: '2026-12-07T10:00:01Z', headSha: 'f'.repeat(40), status: 'completed', updatedAt: '2026-12-07T10:05:00Z', workflowName: 'CodeQL' },
      { conclusion: 'failure', createdAt: '2026-12-07T10:00:00Z', headSha: 'f'.repeat(40), status: 'completed', updatedAt: '2026-12-07T10:04:00Z', workflowName: 'CI' },
      { conclusion: 'success', createdAt: '2026-12-06T10:00:01Z', headSha: 'e'.repeat(40), status: 'completed', updatedAt: '2026-12-06T10:03:00Z', workflowName: 'CodeQL' },
      { conclusion: 'failure', createdAt: '2026-12-06T10:00:00Z', headSha: 'e'.repeat(40), status: 'completed', updatedAt: '2026-12-06T10:04:00Z', workflowName: 'CI' },
      { conclusion: 'success', createdAt: '2026-12-05T10:00:00Z', headSha: 'd'.repeat(40), status: 'completed', updatedAt: '2026-12-05T10:04:00Z', workflowName: 'CI' },
    ]));
    const masked = JSON.parse(run(start()).out || '{}').systemMessage;
    if (masked !== 'CI rojo en main: CI en fffffff, desde 2026-12-06') throw new Error(`a green workflow on the same push hid a red CI, or «desde» mixed workflows (got ${JSON.stringify(masked)})`);
    fs.rmSync(logFile, { force: true });
    quiet('gh is not installed', run(start(), { HARNESS_GH: path.join(tmp, 'no-such-gh') }));
    quiet('gh fails', run(start(), { GH_FAIL: '1' }));
    if (fs.existsSync(logFile)) throw new Error('with gh absent or failing the hook still wrote to the CI log');
    fs.rmSync(ghArgs, { force: true });
    git('remote', 'set-url', 'origin', 'git@gitlab.com:o/r.git');
    quiet('origin is not on GitHub', run(start()));
    quiet('the folder is not a git repo', run(start(tmp)));
    if (fs.existsSync(ghArgs)) throw new Error('gh was called for a repo whose origin is not on GitHub');
    git('remote', 'set-url', 'origin', 'https://github.com/o/r.git');

    const head = git('rev-parse', 'HEAD');
    const post = (command, cwd = repo) => ({ ...JSON.parse(read('scripts/fixtures/hooks/post-tool-use-git-push.json')), cwd, tool_input: { command } });
    fs.rmSync(ghArgs, { force: true });
    quiet('git status ran', run(post('git status')));
    quiet('a commit message mentions git push', run(post('git commit -m "before git pushing"')));
    if (fs.existsSync(pendingFile)) throw new Error('a Bash command that is not a git push noted a sha');
    quiet('git push ran', run(post('npm test && git push -u origin feat/x')));
    const pending = fs.existsSync(pendingFile) ? fs.readFileSync(pendingFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [];
    if (pending.length !== 1 || pending[0].repo !== 'o/r' || pending[0].sha !== head || Object.keys(pending[0]).join() !== 'ts,repo,sha') throw new Error(`after a git push the HEAD sha was not noted as {ts,repo,sha} (got ${JSON.stringify(pending)}, HEAD ${head})`);
    if (fs.existsSync(ghArgs)) throw new Error('the push hook called gh: it must never touch the network');
    // `git -C <dir> push` from another folder notes <dir>'s repo and HEAD, not the session folder's.
    fs.rmSync(pendingFile, { force: true });
    quiet('git -C pushed another repo', run(post(`git -C ${repo} push`, tmp)));
    const viaC = fs.existsSync(pendingFile) ? JSON.parse(fs.readFileSync(pendingFile, 'utf8').trim()) : null;
    if (!viaC || viaC.repo !== 'o/r' || viaC.sha !== head) throw new Error(`git -C <dir> push did not note <dir>'s repo and HEAD (got ${JSON.stringify(viaC)})`);
    fs.writeFileSync(ghOut, JSON.stringify([{ conclusion: 'success', createdAt: '2026-12-06T12:00:00Z', headSha: head, status: 'completed', updatedAt: '2026-12-06T12:01:00Z', workflowName: 'CI' }]));
    quiet('the pushed sha came back green', run(start()));
    if (fs.readFileSync(pendingFile, 'utf8').trim()) throw new Error('the next session start saw the pushed sha\'s result and left it pending');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  return 'parseOrigin · red notice with streak start · log keys + no duplicates · silent on green, gh absent, gh failing, non-GitHub origin · push notes HEAD without gh · next start clears it';
});

// Ticket verificacion-ci-panel/02: the loop already refuses to commit an approved run whose preflight skipped, but the
// main conversation committed and pushed such runs by hand (4 of 4 times in one project). unverified-guard denies
// `git commit` while the last mission for this checkout is NO VERIFICADA and newer than HEAD, and `git push` while an
// unpushed commit is newer than it. A later verified run, or HARNESS_ALLOW_UNVERIFIED=1, lets it through. No network.
//
// Negative controls (2026-12-09, each applied to unverified-guard.js, observed, reverted — all exit 1):
//   verification ignored ........ "a commit after a NO VERIFICADA develop-phase run was not denied … (commit: got [0,false,…])"
//   push never checked .......... "a push carrying a commit made after the NO VERIFICADA run was not denied (push: got [false,false])"
//   checkout filter dropped ..... "a run filed under another checkout (a worktree session) blocked this one (otherCheckout: got true)"
//   bypass ignored .............. "HARNESS_ALLOW_UNVERIFIED=1 … did not let the commit through (bypass: got [true,true])"
//   waves routed by name only ... "a waves run recorded under a project wrapper's name (develop-phase) … (wrapper: got [true,false])"
//   a rejected run lifts ........ "a later run the reviews rejected lifted the block, though it verified nothing (rejected: got false)"
//   `cd <dir> &&` ignored ....... "… was not judged against <repo> (dashC: got [true,true,false,false])"
//   quotes kept on -C ........... "… was not judged against <repo> (dashC: got [true,false,true,true])"
//   retry not let through ....... "a newer develop run still in progress (the retry) had its own commit denied … (retry: got true)"
//   no 12 h limit ............... "a develop run stuck in progress for more than 12 h switched the guard off (stale: got false)"
check('unverified-guard denies commit and push after a NO VERIFICADA mission, allows them after a verified one or on purpose', () => {
  const script = path.join(ROOT, 'plugins/harness-guards/scripts/hooks/unverified-guard.js');
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-nv-')));
  try {
    const repo = path.join(tmp, 'repo');
    const projects = path.join(tmp, 'projects');
    const git = (...a) => execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8', stdio: 'pipe' }).trim();
    fs.mkdirSync(repo);
    git('init', '-q', '-b', 'main');
    const commitAt = (iso) => execFileSync('git', ['-C', repo, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', iso],
      { env: { ...process.env, GIT_COMMITTER_DATE: iso, GIT_AUTHOR_DATE: iso }, stdio: 'pipe' });
    commitAt('2026-12-01T10:00:00Z');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    const slug = (p) => fs.realpathSync(p).replace(/[/.]/g, '-');
    let n = 0;
    const wf = (dir, rec) => {
      const d = path.join(projects, dir, `sess-${n}`, 'workflows');
      fs.mkdirSync(d, { recursive: true });
      const file = path.join(d, `wf_${n++}.json`);
      fs.writeFileSync(file, JSON.stringify({ status: 'completed', durationMs: 60000, ...rec }));
      return file;
    };
    const phase = (iso, verification, summary) => ({ workflowName: 'develop-phase', startTime: Date.parse(iso),
      result: { approved: true, verification, preflightPassed: verification === 'verified', handoff: { status: verification === 'verified' ? 'complete' : 'continue', summary } } });
    const run = (command, extra = {}, cwd = repo) => {
      const r = require('node:child_process').spawnSync('node', [script], {
        input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd, tool_input: { command } }),
        env: { PATH: process.env.PATH, HOME: tmp, HARNESS_PROJECTS_DIR: projects, ...extra }, encoding: 'utf8' });
      const out = r.stdout ? JSON.parse(r.stdout) : null;
      return { code: r.status, err: r.stderr, denied: out?.hookSpecificOutput?.permissionDecision === 'deny', reason: out?.hookSpecificOutput?.permissionDecisionReason || '' };
    };
    const got = {};
    got.none = [run('git commit -m x').denied, run('git push').denied];
    wf(slug(repo), phase('2026-12-02T10:00:00Z', 'not-verified', 'NO VERIFICADA — preflight skipped SKIP: stripe (no key). The code review passed after 1 iteration(s); nothing was committed'));
    // The retry the deny message asks for: while a newer develop run of this repo is in progress, its commit seat passes.
    // One stuck in progress for more than 12 h (a crash) is not a retry.
    const stale = wf(slug(repo), { workflowName: 'develop-phase', status: 'running', startTime: Date.now() - 13 * 3600000, result: null });
    const retry = wf(slug(repo), { workflowName: 'develop-phase', status: 'running', startTime: Date.now() - 60000, result: null });
    got.retry = run('git add -- a.py && git commit -m "fix: x"').denied;
    fs.rmSync(retry);
    got.stale = run('git commit -m x').denied;
    fs.rmSync(stale);
    const c = run('git add -A && git commit -m "feat: x"');
    got.commit = [c.code, c.denied, /NO VERIFICADA/.test(c.reason), /SKIP: stripe \(no key\)/.test(c.reason), /HARNESS_ALLOW_UNVERIFIED=1/.test(c.reason), c.err];
    got.other = [run('git status').denied, run('git commit-tree x').denied, run('echo "git commit later"').denied, run('git log --grep "git push"').denied];
    got.bypass = [run('HARNESS_ALLOW_UNVERIFIED=1 git commit -m x').denied, run('git commit -m x', { HARNESS_ALLOW_UNVERIFIED: '1' }).denied];
    got.dashC = [run(`git -C ${repo} commit -m x`, {}, tmp).denied, run(`git -C "${repo}" commit -m x`, {}, tmp).denied,
      run(`cd ${repo} && git add -A && git commit -m x`, {}, tmp).denied, run(`cd ${tmp} && git -C repo commit -m x`).denied];
    // A run the reviews rejected says nothing about verification: it does not lift the block.
    wf(slug(repo), { workflowName: 'develop-phase', startTime: Date.parse('2026-12-02T10:30:00Z'),
      result: { approved: false, verification: null, preflightPassed: false, handoff: { status: 'blocked', summary: 'The review still rejects' } } });
    got.rejected = run('git commit -m x').denied;
    // Nothing unpushed is newer than the run: push carries no unverified work. A commit made after it (by bypass) is.
    got.pushOld = run('git push origin main').denied;
    commitAt('2026-12-02T11:00:00Z');
    got.commitAfter = run('git commit -m y').denied;
    const p = run('git push origin main');
    got.push = [p.denied, /git push blocked/.test(p.reason)];
    // A later verified run lifts both.
    wf(slug(repo), phase('2026-12-02T12:00:00Z', 'verified', 'Code review approved after 1 iteration(s); preflight PASS'));
    got.verified = [run('git commit -m z').denied, run('git push').denied];
    // A run in another checkout of the same repo (a worktree session) does not block this one.
    wf(`${slug(repo)}--claude-worktrees-other`, phase('2026-12-03T10:00:00Z', 'not-verified', 'NO VERIFICADA — preflight FAIL (exit 1)'));
    got.otherCheckout = run('git commit -m w').denied;
    // A develop-spec ticket worked in this checkout counts; its reason is quoted.
    wf(slug(repo), { workflowName: 'develop-spec', startTime: Date.parse('2026-12-04T10:00:00Z'),
      result: { tickets: [{ id: '07', status: 'blocked', workdir: repo, reason: 'NO VERIFICADA — preflight skipped ⊘ e2e', run: { verification: 'not-verified' } }] } });
    const s = run('git commit -m v');
    got.spec = [s.denied, /ticket 07/.test(s.reason), /⊘ e2e/.test(s.reason)];
    // A project wrapper records the waves under its own name, develop-phase: the result's shape decides. A done ticket lifts it.
    wf(slug(repo), { workflowName: 'develop-phase', startTime: Date.parse('2026-12-04T12:00:00Z'),
      result: { plan: {}, brief: '', tickets: [{ id: '08', status: 'blocked', workdir: repo, reason: 'NO VERIFICADA — preflight skipped SKIP live', run: { verification: 'not-verified' } }] } });
    const w = run('git commit -m u');
    got.wrapper = [w.denied, /ticket 08/.test(w.reason)];
    wf(slug(repo), { workflowName: 'develop-phase', startTime: Date.parse('2026-12-04T14:00:00Z'),
      result: { plan: {}, brief: '', tickets: [{ id: '08', status: 'done', workdir: repo, reason: null }] } });
    got.wrapperDone = run('git commit -m t').denied;
    got.notRepo = run('git commit -m x', {}, tmp).denied;
    const want = {
      none: [false, false],
      retry: false,
      stale: true,
      commit: [0, true, true, true, true, ''],
      other: [false, false, false, false],
      bypass: [false, false],
      dashC: [true, true, true, true],
      rejected: true,
      pushOld: false,
      commitAfter: false,
      push: [true, true],
      verified: [false, false],
      otherCheckout: false,
      spec: [true, true, true],
      wrapper: [true, true],
      wrapperDone: false,
      notRepo: false,
    };
    const why = {
      none: 'with no mission recorded the guard denied a commit or push',
      stale: 'a develop run stuck in progress for more than 12 h switched the guard off',
      retry: 'a newer develop run still in progress (the retry) had its own commit denied by the run it redoes',
      commit: 'a commit after a NO VERIFICADA develop-phase run was not denied, or the reason does not name the skipped check and the bypass, or the hook wrote to stderr',
      other: 'a Bash command that is not git commit/push was denied',
      bypass: 'HARNESS_ALLOW_UNVERIFIED=1 (in front of the command or in the environment) did not let the commit through',
      dashC: 'git -C <repo> (bare or quoted) or cd <repo> && git commit from another folder was not judged against <repo>',
      rejected: 'a later run the reviews rejected lifted the block, though it verified nothing',
      pushOld: 'a push with no commit newer than the unverified run was denied',
      commitAfter: 'once HEAD is newer than the unverified run (its work was committed on purpose), commit was still denied',
      push: 'a push carrying a commit made after the NO VERIFICADA run was not denied',
      verified: 'a later verified run did not lift the block',
      otherCheckout: 'a run filed under another checkout (a worktree session) blocked this one',
      spec: 'a develop-spec ticket worked in this checkout and ended NO VERIFICADA did not block, or its reason was not quoted',
      wrapper: 'a waves run recorded under a project wrapper\'s name (develop-phase) with a NO VERIFICADA ticket in this checkout did not block',
      wrapperDone: 'a later waves run that landed the ticket did not lift the block',
      notRepo: 'outside a git repo the guard denied',
    };
    for (const k of Object.keys(want)) {
      if (JSON.stringify(got[k]) !== JSON.stringify(want[k])) throw new Error(`${why[k]} (${k}: got ${JSON.stringify(got[k])})`);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  return 'NO VERIFICADA run newer than HEAD → commit denied, naming the skip and the bypass · push denied only with a newer unpushed commit · verified run, other checkout, bypass, not a repo → allowed';
});

check('dashboard-harness runs the script and never parses transcripts itself', () => {
  const rel = commandPath('dashboard-harness');
  mustExist(rel);
  hasFrontmatterField(rel, 'description');
  hasFrontmatterField(rel, 'argument-hint');
  const body = read(rel);

  if (!/\$\{CLAUDE_PLUGIN_ROOT:-\.claude\}\/scripts\/loop-stats\.js/.test(body)) {
    throw new Error('dashboard must use the ${CLAUDE_PLUGIN_ROOT:-.claude} form — the bare variable is undefined under install.sh --target claude, and a bare relative path resolves against the user\'s cwd');
  }
  if (!/^disable-model-invocation:\s*true\s*$/m.test(body.split('---')[1] || '')) {
    throw new Error('dashboard must be manual-only: half of what it renders is about the human');
  }
  if (!/allowed-tools:.*Bash\(node:\*\)/.test(body)) throw new Error('dashboard must be allowed to run the script');
  // The command may name .jsonl when it explains why it does NOT read one; what it may not do is
  // instruct a read of one.
  if (/\b(Read|Grep|Glob)\b[^\n]{0,80}\.jsonl/.test(body)) {
    throw new Error('dashboard must not read transcripts itself — the script counts, the command prints');
  }
  if (!/do not (parse|read) a `?\.jsonl/i.test(body)) {
    throw new Error('dashboard must say, in the body, that it does not parse transcripts — the rule is load-bearing and invisible when broken');
  }

  // PRD-003 is what the raised command cap points at; a cap raised without its argument is just a
  // bigger cap.
  const prd = read('docs/prds/PRD-003-operator-dashboard.md');
  if (!/Why a sixth command/.test(prd)) throw new Error('PRD-003 must carry the argument for the sixth command');
  return 'manual-only · plugin-root fallback · counts nothing itself';
});

// --all walks every project on the machine, and the property that matters is what it does with the
// one it cannot read: a corrupt slug is a row in failedProjects, never an abort. The telemetry
// fixture root carries a deliberately broken project for exactly this, so the assertion is not
// hypothetical.
//
// --brief is the other half of the same bargain: /session-review pays for a context window, so the
// script hands it the judgment fields and withholds the accounting. A field nobody reads is vapour,
// and a key set that drifts silently is how the brief stops being brief.
//
// Negative controls (2026-09-06, each applied by hand, observed, reverted — all exit 1):
//   aggregate() called outside the try/catch in aggregateAll ... the whole run aborts on demo-broken
//   'agents' added to BRIEF_KEYS ............................... brief carries the accounting again
//   --repo forwarded into each project of --all ................ every project reports one repo's cards
check('loop-stats aggregates every project under --all, and --brief withholds the accounting', () => {
  const script = path.join(ROOT, 'plugins/harness-guards/scripts/loop-stats.js');
  const root = path.join(ROOT, 'scripts/fixtures/telemetry');
  const emptyHome = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-all-'));
  const run = (args) => JSON.parse(execFileSync('node', [script, ...args], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, HOME: emptyHome },
  }));

  const all = run(['--root', root, '--all', '--json']);
  if (all.mode !== 'all') throw new Error('--all must mark its own aggregate');
  const names = all.projects.map((p) => p.project).sort();
  if (JSON.stringify(names) !== JSON.stringify(['demo', 'demo-broken', 'demo-signals'])) {
    throw new Error(`--all projects = ${JSON.stringify(names)}`);
  }
  // The broken project is READ, not skipped: its two unreadable lines are warnings on its own row.
  if (all.failedProjects.length !== 0) throw new Error(`failedProjects = ${JSON.stringify(all.failedProjects)}, expected none`);
  const broken = all.projects.find((p) => p.project === 'demo-broken');
  if (broken.warnings !== 2) throw new Error(`demo-broken warnings = ${broken.warnings}, expected 2 — a project that degraded must say so on its own row`);
  if (all.totals.projects !== 3) throw new Error(`totals.projects = ${all.totals.projects}`);
  const grilling = all.skills.find((sk) => sk.name === 'grilling');
  if (!grilling || grilling.count !== 1 || grilling.projects !== 1) throw new Error(`cross-project skills = ${JSON.stringify(all.skills)}`);
  // Cross-project prompts are deliberately absent: eight identical words mean different things in
  // two repositories, and a "top prompt" pooled across them is a category error.
  if (all.prompts !== undefined) throw new Error('--all must not pool recurring prompts across projects');

  // --brief: exactly the judgment fields, and none of the accounting.
  const mod = require(script);
  const brief = run(['--root', root, '--project', 'demo-signals', '--repo', path.join(ROOT, 'scripts/fixtures/repo'), '--json', '--brief']);
  const keys = Object.keys(brief).sort();
  const want = mod.BRIEF_KEYS.slice().sort();
  if (JSON.stringify(keys) !== JSON.stringify(want)) throw new Error(`brief keys = ${JSON.stringify(keys)}, expected ${JSON.stringify(want)}`);
  for (const accounting of ['agents', 'totals', 'timeline', 'workflows', 'savings', 'lineup', 'loopRuns']) {
    if (brief[accounting] !== undefined) throw new Error(`--brief carries ${accounting}, which a judgment pass never reads`);
  }
  // …but it must still carry the fields §1 of the command promises.
  for (const promised of [brief.tools.denials, brief.tools.errorClusters, brief.cards, brief.reviews,
    brief.skills.installedNotUsed, brief.prompts.top]) {
    if (promised === undefined) throw new Error('--brief dropped a field /session-review section 1 promises');
  }
  if (brief.hygiene.droppedAgentShaped === undefined || brief.hygiene.dedupedRecords === undefined) {
    throw new Error('--brief must carry the two counts section 2 tells the model to report');
  }

  // The card line format is a parser contract, and the command has to keep writing it.
  const cmd = read(commandPath('session-review'));
  // The flag has to be on the invocation, not merely explained in the prose next to it.
  const invocation = (cmd.match(/^.*loop-stats\.js.*$/m) || [''])[0];
  if (!/--brief/.test(invocation)) throw new Error('/session-review must pass --brief on the command line — without it the loop pays for the accounting too');
  if (!/▸ LIFECYCLE/.test(cmd)) throw new Error('/session-review must emit the LIFECYCLE card the dashboard reads back');
  if (!/loop-stats.{0,40}pars/is.test(cmd)) throw new Error('/session-review must say that its card lines are parsed back, or the next author will restyle them');
  const parsed = mod.parseReviewCards('▸ **HABIT**             10 turns are only «continua» ×10\n▸ not a card\n');
  if (parsed.length !== 1 || parsed[0].type !== 'HABIT' || parsed[0].count !== 10) {
    throw new Error(`the card parser drifted from the format the command writes: ${JSON.stringify(parsed)}`);
  }

  return `${all.projects.length} projects · ${all.failedProjects.length} unreadable · brief = ${keys.length} keys`;
});

// D25a — the HARD guardrail is the one piece of F11 that must never have a confirmable escape
// hatch: a lineup that puts the reviewer in the implementer's model family has to be rejected by
// construction, not by a prompt someone can click through. So each fixture below pins an id shape
// that reaches familyOf() and that a naive comparison lets through:
//
//   invalid-same-family ....... opus-4-7 vs opus-4-8 — same line, different version. A full-string
//                               compare misses it.
//   invalid-provider-qualified  nvidia-nim/claude-opus-4-8 vs claude-opus-4-8 — same weights behind
//                               a provider prefix, and NOT a hypothetical: stampValue() emits
//                               exactly this `provider/model` shape for multi-provider targets, so
//                               a stamped value copied back into a lineup would blind the one rule
//                               D25 declares non-confirmable.
//   invalid-legacy-id ......... claude-3-5-sonnet-20241022 vs claude-sonnet-5 — the legacy id puts
//                               the version BEFORE the tier, so a position-based parse reads the
//                               family as "claude-3".
//   invalid-alias-same-family . opus vs claude-opus-5-6 — the line-up holds versionless aliases, and an
//                               alias read as its own family ("opus") lets the pair through.
//
// Negative controls — each mutation applied, observed, reverted (2026-07-12, all exit 1):
//   reviewer in invalid-same-family.json → claude-fable-5 (a genuinely different family) ..........
//     resolve exited 0 instead of 2 → "accepted a lineup where reviewer and implementer share a
//     model family (invalid-same-family.json) — the independence property (D25a) did not fire"
//   familyOf's dropProvider() removed (tier read from the raw id, provider prefix intact) .........
//     nvidia-nim/claude-opus-4-8 resolved to family "nvidia-nim/claude-opus-4" ≠ "claude-opus",
//     resolve exited 0 → "…(invalid-provider-qualified.json) — the independence property (D25a)
//     did not fire". This is the finding's own failure mode, not a neighbour's.
//   familyOf's segment scan → positional /^claude-([a-z]+)-/ ......................................
//     claude-3-5-sonnet-20241022 resolved to family "claude-3-5-sonnet" ≠ "claude-sonnet",
//     resolve exited 0 → "…(invalid-legacy-id.json) — the independence property (D25a) did not fire"
check('model-lineup.js rejects same-family reviewer/implementer fixtures', () => {
  const script = path.join(ROOT, 'plugins/harness-audit/scripts/model-lineup.js');
  mustExist('plugins/harness-audit/scripts/model-lineup.js');
  execFileSync('node', ['--check', script], { stdio: 'pipe' });

  execFileSync('node', [script, 'resolve', '--target', 'claude',
    '--file', path.join(ROOT, 'scripts/fixtures/lineup/valid.json')], { stdio: 'pipe' });

  const rejected = ['invalid-same-family.json', 'invalid-provider-qualified.json', 'invalid-legacy-id.json', 'invalid-alias-same-family.json'];
  for (const fixture of rejected) {
    let status = null;
    try {
      execFileSync('node', [script, 'resolve', '--target', 'claude',
        '--file', path.join(ROOT, 'scripts/fixtures/lineup', fixture)], { stdio: 'pipe' });
    } catch (e) { status = e.status; }
    if (status === null) {
      throw new Error(`accepted a lineup where reviewer and implementer share a model family (${fixture}) — the independence property (D25a) did not fire`);
    }
    if (status !== 2) throw new Error(`${fixture}: expected exit 2 (hard violation), got ${status}`);
  }

  return `valid fixture resolves clean, ${rejected.length} same-family fixtures rejected (exit 2)`;
});

// Claude models are named by versionless alias wherever a name decides which model runs, so a new version never
// needs an edit. Real ids stay where they record what ran: the price table and the transcripts.
//
// Negative controls (2026-12-22, each applied, observed, reverted — all exit 1):
//   familyOf without the alias branch .......... "familyOf(opus) = opus, expected claude-opus", and the D25a check
//                                                above accepts invalid-alias-same-family.json
//   isKnownModel without the alias branch ...... "opus raises the unknown-model warning"
//   drift compared by id for an alias .......... "an alias is reported as drift although the role ran on that line"
//   either default back to claude-opus-5-5 ..... "develop-spec-min's default --model is …" · "claude-min's reviewer
//                                                falls back to …"
//   the claude-opus-5-6 price removed .......... "claude-opus-5-6 costs null, expected 24.2"
//   claude-sonnet-5 back at $3 / $15 ........... "claude-sonnet-5 costs 18.3, expected 12.2"
check('versionless aliases: same family as the full id, no warning, no false drift, and the default everywhere', () => {
  const lineupJs = path.join(ROOT, 'plugins/harness-audit/scripts/model-lineup.js');
  const M = require(lineupJs);
  for (const tier of ['opus', 'sonnet', 'fable', 'haiku', 'mythos']) {
    for (const id of [tier, `${tier}[1m]`, `anthropic/${tier}`, `openrouter/anthropic/${tier}[1m]`, `claude-${tier}-5-6`]) {
      const family = M.familyOf({ model: id });
      if (family !== `claude-${tier}`) throw new Error(`familyOf(${id}) = ${family}, expected claude-${tier}`);
      if (!M.isKnownModel(id)) throw new Error(`${id} raises the unknown-model warning`);
    }
  }
  // Another vendor's id keeps its family, one that contains a tier name included.
  for (const [id, want] of [['zai/glm-5.2', 'glm'], ['deepseek-flash', 'deepseek-flash'], ['acme/opus-7', 'opus'], ['magnum-opus', 'magnum-opus']]) {
    const family = M.familyOf({ model: id });
    if (family !== want) throw new Error(`familyOf(${id}) = ${family}, expected ${want}: a non-Claude id changed family`);
  }
  if (M.isKnownModel('magnum-opus')) throw new Error('magnum-opus passed as a known Claude model');

  const valid = path.join(ROOT, 'scripts/fixtures/lineup/valid-alias.json');
  const r = JSON.parse(execFileSync('node', [lineupJs, 'resolve', '--target', 'claude', '--file', valid], { encoding: 'utf8' }));
  if (r.unknownModels.length) throw new Error(`aliases reported as unknown: ${r.unknownModels.join(', ')}`);
  const stamps = [r.resolved.implementer.stamp, r.resolved.reviewer.stamp, r.resolved.preflight.stamp].join(' ');
  if (stamps !== 'opus fable sonnet') throw new Error(`stamps = ${stamps}, expected opus fable sonnet`);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-alias-'));
  try {
    // The telemetry fixture ran implementer on claude-opus-4-8 and reviewer on claude-fable-5.
    const statsJs = path.join(ROOT, 'plugins/harness-guards/scripts/loop-stats.js');
    const drift = (defaults) => {
      const f = path.join(tmp, 'lineup.json');
      fs.writeFileSync(f, JSON.stringify({ version: 1, defaults }));
      const d = JSON.parse(execFileSync('node', [statsJs, '--root', path.join(ROOT, 'scripts/fixtures/telemetry'), '--project', 'demo', '--lineup', f, '--json'],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, HOME: tmp } }));
      return d.lineup.filter((x) => x.drift).map((x) => x.role).join(' ');
    };
    const same = drift({ implementer: { model: 'opus' }, reviewer: { model: 'fable' } });
    if (same) throw new Error(`an alias is reported as drift although the role ran on that line: ${same}`);
    const other = drift({ implementer: { model: 'sonnet' }, reviewer: { model: 'claude-fable-5-2' } });
    if (other !== 'implementer reviewer') throw new Error(`drift = "${other}", expected implementer (another line) and reviewer (another pinned version)`);

    const minJs = 'plugins/harness-loops/scripts/develop-spec-min.js';
    const { model } = require(path.join(ROOT, minJs)).parseArgs(['--tickets', 't']);
    if (model !== 'opus') throw new Error(`develop-spec-min's default --model is ${model}, expected opus`);
    for (const rel of [minJs, 'docs/loops.md']) if (!read(rel).includes('[--model opus]')) throw new Error(`${rel} documents another default --model`);

    // claude-min with no line-up in HOME: a fake claude records the reviewer's model.
    const seen = path.join(tmp, 'args.json');
    fs.writeFileSync(path.join(tmp, 'claude'), `#!/usr/bin/env node\nrequire('fs').writeFileSync(${JSON.stringify(seen)}, JSON.stringify(process.argv));console.log('{"result":"VERDICT: CLEAN"}')\n`, { mode: 0o755 });
    execFileSync('node', [path.join(ROOT, 'plugins/harness-guards/bin/claude-min'), '--review-only', 'x'],
      { cwd: tmp, stdio: 'pipe', env: { ...process.env, HOME: tmp, PATH: `${tmp}:${process.env.PATH}` } });
    const argv = JSON.parse(fs.readFileSync(seen, 'utf8'));
    const reviewer = argv[argv.indexOf('--model') + 1];
    if (reviewer !== 'opus') throw new Error(`claude-min's reviewer falls back to ${reviewer}, expected opus`);

    // Prices by hand: 1M input + 1M output + 1M cache read.
    const S = require(statsJs);
    const usage = { in: 1e6, out: 1e6, cacheRead: 1e6, cw5: 0, cw1: 0 };
    for (const [id, want] of [['claude-opus-5-6', 24.2], ['claude-sonnet-5-6', 12.1], ['claude-sonnet-5', 12.2]]) {
      const got = S.costOf(S.priceFor(id, '2026-12-22T00:00:00Z'), usage);
      if (got === null || Math.abs(got - want) > 1e-9) throw new Error(`${id} costs ${got}, expected ${want}`);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  return '5 aliases × 5 shapes · other vendors unchanged · stamps unchanged · drift by family for an alias · develop-spec-min and claude-min default to opus · 3 prices';
});

// D25c — `check` is the only thing in this repo that reads the *live* model registry, and it exists
// because a line-up can be perfectly valid JSON, pass every guardrail above, and still name a model
// no provider serves. That is not hypothetical: `~/.agents/model-lineup.json` shipped
// `nvidia-nim/zai/glm-5.2` for months (the real pair is `nvidia/z-ai/glm-5.2`) and the only symptom
// was a scorer dispatch that hung 120s and exited 1 — no error naming the model.
//
// The catalog is pinned to a fixture, not read from `pi --list-models`, so this check means the same
// thing on a machine without pi installed. The live path is exercised by hand; the parse is shared.
//
// Negative controls — each mutation applied, observed, reverted (2026-08-20, both exit 1):
//   squash() → identity (exact string compare for suggestions) ....................................
//     still exit 1, but the message lost "did you mean nvidia/z-ai/glm-5.2?" → the check would name
//     a problem without naming the fix, which is the whole value here.
//   catalogProblems() skipping entries whose provider is unknown ..................................
//     nvidia-nim/zai/glm-5.2 passed silently, exit 0 → "check accepted a model no catalog serves".
check('model-lineup.js check catches a lineup naming a model no provider serves', () => {
  const script = path.join(ROOT, 'plugins/harness-audit/scripts/model-lineup.js');
  const catalog = path.join(ROOT, 'scripts/fixtures/lineup/catalog-pi.txt');
  mustExist('scripts/fixtures/lineup/catalog-pi.txt');
  mustExist('scripts/fixtures/lineup/invalid-catalog-miss.json');

  execFileSync('node', [script, 'check', '--file', path.join(ROOT, 'scripts/fixtures/lineup/valid.json'),
    '--catalog', catalog], { stdio: 'pipe' });

  let status = null;
  let stderr = '';
  try {
    execFileSync('node', [script, 'check', '--file', path.join(ROOT, 'scripts/fixtures/lineup/invalid-catalog-miss.json'),
      '--catalog', catalog], { stdio: 'pipe' });
  } catch (e) { status = e.status; stderr = String(e.stderr || ''); }
  if (status === null) throw new Error('check accepted a lineup naming a model no catalog serves (invalid-catalog-miss.json)');
  if (status !== 1) throw new Error(`invalid-catalog-miss.json: expected exit 1, got ${status}`);
  if (!stderr.includes('nvidia/z-ai/glm-5.2')) {
    throw new Error(`check named the problem but not the fix — stderr lacks the corrected id: ${stderr.trim()}`);
  }

  // A machine without pi must not fail the line-up it cannot read a catalog for.
  const skipped = execFileSync('node', [script, 'check', '--file', path.join(ROOT, 'scripts/fixtures/lineup/valid.json'),
    '--catalog', path.join(ROOT, 'scripts/fixtures/lineup/does-not-exist.txt')], { encoding: 'utf8' });
  if (!/SKIPPED/.test(skipped)) throw new Error(`an unreadable catalog should SKIP, not pass silently: ${skipped.trim()}`);

  return 'valid lineup passes · wrong pair rejected (exit 1) and the corrected id named · unreadable catalog skips';
});

// The editor is the only way a model id is supposed to enter the line-up, so its non-TTY path is the
// one this check can reach: it must print the matrix and run the same gates, never open raw mode.
// (A TUI that grabbed stdin here would hang the preflight instead of failing it.)
//
// Negative controls — each mutation applied, observed, reverted (2026-08-20):
//   the isTTY guard in main() removed .................. process.stdin.setRawMode threw
//     "The "process.stdin" property must be TTY" → the check failed, which is the point: a pipe must
//     never reach the interactive path.
//   paint() always returning the escape wrapper ........ the piped matrix carried \x1b[2m around every
//     cell → "static output must be pipe-safe" fired.
check('lineup-ui prints and validates the matrix without a TTY', () => {
  const script = path.join(ROOT, 'plugins/harness-audit/scripts/lineup-ui.js');
  mustExist('plugins/harness-audit/scripts/lineup-ui.js');
  mustExist('plugins/harness-audit/bin/lineup');
  execFileSync('node', ['--check', script], { stdio: 'pipe' });

  const catalog = path.join(ROOT, 'scripts/fixtures/lineup/catalog-pi.txt');
  const out = execFileSync('node', [script, '--global', path.join(ROOT, 'scripts/fixtures/lineup/valid.json'),
    '--catalog', catalog], { encoding: 'utf8' });
  for (const role of ['architect', 'implementer', 'reviewer', 'judge']) {
    if (!out.includes(role)) throw new Error(`the printed matrix is missing the ${role} row`);
  }
  if (!out.includes('nvidia/z-ai/glm-5.2')) throw new Error('the printed matrix does not show the pi override');
  if (out.includes('\x1b[')) throw new Error('static output must be pipe-safe — it still carries ANSI escapes');
  if (!/✓/.test(out)) throw new Error(`a valid lineup should print the ok marker: ${out}`);

  let status = null;
  let bad = '';
  try {
    bad = execFileSync('node', [script, '--global', path.join(ROOT, 'scripts/fixtures/lineup/invalid-catalog-miss.json'),
      '--catalog', catalog], { encoding: 'utf8' });
  } catch (e) { status = e.status; bad = String(e.stdout || ''); }
  if (status !== 1) throw new Error(`a lineup naming a nonexistent model must exit 1 from the viewer, got ${status}`);
  if (!bad.includes('nvidia/z-ai/glm-5.2')) throw new Error('the viewer flagged the bad entry without naming the corrected id');

  return 'matrix printed pipe-safe · valid lineup ✓ · unknown model exits 1 and names the fix';
});

// D25d — the advisor is the only thing in this repo that turns "which model is best" into a number,
// and the only way to keep a number honest is to pin the inputs. The fixtures are five real snapshots
// (AA, LMArena, SWE-bench, OpenRouter, `pi --list-models`) trimmed to ~18 models, chosen so that every
// rule the advisor claims to enforce has a case that would violate it:
//   stealth/ox-alpha ....... free, RETAINS prompts, and — in the AA fixture only — given a synthetic
//                            coding index of 90 so that it WOULD win every code role on merit. The real
//                            AA has no row for it; the synthetic row is labelled as such in the fixture.
//                            Without that row the privacy rule is never the operative filter (a model
//                            with no metrics is dropped earlier) and the check would pass by accident.
//   claude-opus-5:batch .... async endpoint → never a candidate
//   ~deepseek/...-latest ... floating alias → never a candidate
//   openrouter/free ........ random router → only ever the explainer
//   kimi-k3 on 3 providers . the same weights, so the reviewer must land in a different FAMILY (D25a),
//                            not merely on a different provider
//
// Negative controls — each mutation applied, observed, reverted (2026-08-25):
//   `sensitive` dropped from the implementer profile → ox-alpha ranked #1 for implementer (coding 90,
//     free) → "sees code, yet a retains model was suggested for a client repo". Before the synthetic AA
//     row existed this mutation did NOT fire — recorded here because that is the whole reason the row
//     is in the fixture.
//   `excludeFamily` not passed for reviewer → reviewer top-1 = kimi-k3 = implementer top-1 → D25a check
//     fired.
check('lineup-advise produces a report from pinned fixtures and honours privacy + D25a', () => {
  const script = path.join(ROOT, 'plugins/harness-audit/scripts/lineup-advise.js');
  const fixtures = path.join(ROOT, 'scripts/fixtures/advise');
  mustExist('plugins/harness-audit/scripts/lineup-advise.js');
  mustExist('plugins/harness-audit/scripts/lineup-aliases.json');
  for (const f of ['aa', 'lmarena', 'swebench', 'openrouter', 'pi']) mustExist(`scripts/fixtures/advise/${f}-2026-08-25.json`);
  execFileSync('node', ['--check', script], { stdio: 'pipe' });

  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'advise-'));
  // A lineup file that does not exist → advisor falls back to an empty current lineup, sensitivity `client`.
  execFileSync('node', [script, '--offline', '--no-probe', '--fixtures', fixtures, '--out', out,
    '--project', path.join(out, 'none.json')], { stdio: 'pipe', env: { ...process.env, HOME: out } });

  const md = fs.readFileSync(path.join(out, 'lineup-advice.md'), 'utf8');
  for (const section of ['## Fuentes', '## Diff contra el line-up actual', '## Top 3 por rol', '## Gratis en OpenRouter hoy', '## No pude mapear']) {
    if (!md.includes(section)) throw new Error(`report is missing the section "${section}"`);
  }
  const json = JSON.parse(fs.readFileSync(path.join(out, 'lineup-advice.json'), 'utf8'));
  if (json.sensitivity !== 'client') throw new Error(`default sensitivity should be client, got ${json.sensitivity}`);

  // Pinned here, NOT read from the script's PROFILES: a mutation that drops `sensitive` from a profile
  // would otherwise drop the assertion with it and the check would pass for the wrong reason (it did,
  // the first time).
  const CODE_FACING = new Set(['architect', 'orchestrator', 'implementer', 'reviewer', 'critic', 'creativo']);
  const { familyOf } = require(path.join(ROOT, 'plugins/harness-audit/scripts/model-lineup.js'));
  for (const [role, list] of Object.entries(json.suggestions)) {
    for (const s of list) {
      if (s.id.endsWith(':batch')) throw new Error(`${role}: a :batch endpoint was offered (${s.id})`);
      if (s.model.startsWith('~')) throw new Error(`${role}: a floating ~alias was offered (${s.id})`);
      if (s.model === 'openrouter/free' && role !== 'explainer') throw new Error(`${role}: the random free router was offered`);
      if (CODE_FACING.has(role) && s.data.policy === 'retains') throw new Error(`${role} sees code, yet a retains model was suggested for a client repo (${s.id})`);
      // The user's rule, verbatim: NIM's free tier is for answering questions about the project, never
      // for a seat that runs for an afternoon. A free model is not a free afternoon.
      if (s.provider === 'nvidia' && role !== 'explainer') throw new Error(`${role}: an NVIDIA NIM model was suggested for a long-running role (${s.id}) — quota rule not applied`);
      if (s.provider === 'openrouter' && s.price_out === 0 && !['explainer', 'preflight'].includes(role)) throw new Error(`${role}: an OpenRouter free-tier model was suggested for a long-running role (${s.id})`);
    }
  }
  const impl = json.suggestions.implementer[0];
  const rev = json.suggestions.reviewer[0];
  if (!impl || !rev) throw new Error('fixtures must yield an implementer and a reviewer suggestion');
  if (familyOf({ model: impl.model }) === familyOf({ model: rev.model })) {
    throw new Error(`reviewer top-1 (${rev.id}) shares the implementer's family (${impl.id}) — D25a not applied`);
  }
  if (!md.includes('stealth/ox-alpha') || !md.includes('RETIENE')) throw new Error('the free-models table must list ox-alpha with its retention note');

  // creativo is the design seat (PRD-005 D5): it must be ranked like every other role, and its
  // WebDev evidence must be a real number out of the LMArena fixture. A PROFILES entry that merely
  // names `lm_webdev` while no fixture row carries it would rank on intelligence/coding alone and
  // still call itself WebDev-driven — a label is not evidence.
  const creativo = json.suggestions.creativo;
  if (!creativo || !creativo.length) throw new Error('creativo has no suggestion — the design seat is unranked');
  if (!md.includes('creativo')) throw new Error('the report never names creativo in the role tables');
  if (!creativo.some((s) => typeof s.metrics.lm_webdev === 'number' && Number.isFinite(s.metrics.lm_webdev))) {
    throw new Error('creativo ranking carries no real WebDev metric — lm_webdev is a label, not evidence');
  }

  return `report rendered · ${Object.keys(json.suggestions).length} roles · creativo ranked on real lm_webdev (${Math.round(creativo[0].metrics.lm_webdev)}) · retains never on code roles · NIM/free only on short roles · reviewer ${familyOf({ model: rev.model })} ≠ implementer ${familyOf({ model: impl.model })}`;
});

// The shipped `model:` values in agents/*.md are the exact thing a reader opening one of those files
// on GitHub reacts to — "why is this hardcoded?" — so the README has to answer it where that reader
// lands, in the vocabulary the code actually enforces, not a softer paraphrase. Grounded three ways so
// none of the three assertions below can drift from what's real: the tiers named come from the actual
// frontmatter (not a hardcoded guess), the independence wording is checked against hardViolation()'s
// real message, and the "why not delete it" consequence has to name the mechanism (inherits the
// session's model) and the concrete failure mode (mirror), not just assert "independence" as a virtue.
//
// Negative control (2026-07-13, reverted): "D25a" deleted from the README section's independence
// sentence — exit 1, "README never explains the independence guardrail in the vocabulary
// model-lineup.js actually uses (family / D25a)".
check("README documents the default model line-up and why `model:` can't just be deleted", () => {
  const t = read(AUDIT_README);
  if (!/## The default model line-up/i.test(t)) throw new Error('README lost the model-line-up disclosure section');
  const section = t.split(/## The default model line-up[^\n]*\n/i)[1].split(/\n## /)[0];

  const tiers = new Set();
  for (const rel of agentsMd()) {
    const m = /^model:\s*(\S+)/m.exec(read(rel).split('---')[1] || '');
    if (m) tiers.add(m[1]);
  }
  if (!tiers.size) throw new Error('no agents/*.md carries a model: field — nothing to disclose (this check is stale)');
  for (const tier of tiers) {
    if (!new RegExp(`\\b${tier}\\b`).test(section)) {
      throw new Error(`README's model-line-up section never names the "${tier}" tier agents/*.md actually ships`);
    }
  }

  const { hardViolation } = require(path.join(ROOT, 'plugins/harness-audit/scripts/model-lineup.js'));
  const sameFamily = {
    reviewer: { model: 'claude-sonnet-4-5', family: 'claude-sonnet' },
    implementer: { model: 'claude-sonnet-4-5', family: 'claude-sonnet' },
  };
  const msg = hardViolation(sameFamily);
  if (!msg || !/family/i.test(msg) || !/D25a/.test(msg)) {
    throw new Error("hardViolation()'s message no longer mentions family/D25a — the fixture grounding this check is stale");
  }
  if (!/family/i.test(section) || !/D25a/.test(section)) {
    throw new Error('README never explains the independence guardrail in the vocabulary model-lineup.js actually uses (family / D25a)');
  }

  const CONSEQUENCE = /delet\w*[\s\S]{0,400}(inherit|session)|(?:inherit|session)[\s\S]{0,400}delet\w*/i;
  if (!CONSEQUENCE.test(section)) {
    throw new Error('README never explains what deleting model: actually does (every agent inherits the session model) — it only asserts the guardrail without the mechanism');
  }
  if (!/mirror/i.test(section)) {
    throw new Error('README never names the concrete failure mode (reviewer becomes a mirror of the implementer)');
  }

  return `${tiers.size} model tier(s) named (${[...tiers].join(', ')}), independence wording matched to model-lineup.js, deletion consequence explained`;
});

// The SAVINGS block is the one place this repo could lie at scale, so every path by which it could
// print a number nobody measured is pinned here:
//   · the A/B delta, recomputed from the raw arm scores and never trusted from the record's own `gap`;
//   · the prediction tally, read from the ledger table only. The fixture's process-log.md carries the
//     trap a real one carries: prose that still reads "Result: 0 escapes. VERIFIED." for a prediction
//     the ledger records as FALSIFIED, kept unedited because the mis-measurement was the finding. A
//     parser that greps the body scores that falsification as a success — the dishonesty D17 forbids;
//   · the three ways of having no token Δ (never metered / metered per round but not per arm / one arm
//     only), which must stay apart: a round total is both arms collapsed, so splitting it fabricates a
//     Δ of 0, and an unmetered arm reads as 0 to anything that sums it — the Δ becomes the other arm;
//   · the `{total}` shape, which is what a harness that never splits in/out can actually produce: both
//     arms still ran, and refusing their Δ on a formatting technicality throws a measurement away;
//   · the tally's `unknown`, which must reach the rendered line. A row the parser cannot read that is
//     silently dropped reads as "0 falsified" — the ledger's falsification would vanish;
//   · outcomes in Spanish as well as English: the plugin is English, the process-log it reads is not
//     necessarily. An English-only parser turns a real Spanish ledger into a confident "0 falsified";
//   · an absent ledger and one whose rows this parser cannot read, which are two different facts. One
//     return value for both makes the block print a false why about a file that exists.
//
// Negative controls (2026-07-12, each applied, observed, reverted — all exit 1):
//   the outcome matched against the whole document instead of the row's outcome cell ...............
//     "predictions: 0 verified / 3 falsified / 0 pending / 0 unknown, expected 1/1/1/0" — the parser
//     stops reading the ledger and starts reading prose, which is the failure this check exists for
//   OUTCOME ordered verified-before-falsified, so a corrected row keeps its superseded word .........
//     "predictions: 2 verified / 0 falsified / 1 pending / 0 unknown, expected 1/1/1/0" — the ledger's
//     falsification read as a win, because the row that carries both words was scored on the wrong one
//   abRuns trusting the record's own `gap` field instead of recomputing from the arms ...............
//     "A/B deltaScore = undefined, expected 7 (mean 21 with-skill − mean 14 without)"
//   armTokens falling back to the round's collapsed tokens, `last.armTokens || (last.tokens && {...})`
//     — the plausible shortcut, not an impossible one ...............................................
//     "round-metered A/B must report deltaTokens n/a, got 0 — a round total is both arms collapsed"
//   OUTCOME reduced to its Spanish spellings (/falsad/, /verificad/, /pendiente/) ...................
//     "predictions: 0 verified / 0 falsified / 0 pending / 3 unknown, expected 1/1/1/0"
//   the `unknown` row dropped from renderSavings ...................................................
//     "the render hides 1 unreadable row(s) — a dropped row reads as '0 falsified'"
//   renderSavings printing a fixed "not recorded (v1 schema)" instead of the record's own reason ....
//     "the unmetered reason never reaches the rendered line" — the v2 record was told it was v1
//   armTotal reading in/out only, so a harness that reports one number per run measures nothing ......
//     "total-shape A/B deltaTokens = 0, expected 9000 — a harness that reports one number per run
//      still measured both arms" — 0, not n/a: the shape it cannot read sums to zero on both arms
//   armTokens accepted with one arm present, the missing arm summed as 0 ............................
//     "one-arm A/B must report deltaTokens n/a, got 30000 — a round total is both arms collapsed"
//   parsePredictions returning the same `null` for an absent file and for a ledger it parsed no row
//   from (`if (!rows.length) return null`) — the render then states "/iterate has never run here"
//   about a process-log.md that exists and carries a falsification .................................
//     "a present ledger this parser cannot read is reported as absent: 'PREDICT no process-log.md —
//      /iterate has never run here'"
check('loop-stats scores the savings fixture from the ledger, not the prose', () => {
  const script = path.join(ROOT, 'plugins/harness-guards/scripts/loop-stats.js');
  const stats = (repo, ...flags) => execFileSync('node', [script,
    '--root', path.join(ROOT, 'scripts/fixtures/telemetry'), '--project', 'demo', '--repo', repo, ...flags],
  { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

  const { savings } = JSON.parse(stats(path.join(ROOT, 'scripts/fixtures/repo'), '--json'));

  const p = savings.predictions;
  if (p.verified !== 1 || p.falsified !== 1 || p.pending !== 1 || p.unknown !== 0) {
    throw new Error(`predictions: ${p.verified} verified / ${p.falsified} falsified / ${p.pending} pending / ${p.unknown} unknown, expected 1/1/1/0`);
  }
  if (p.rows.find((r) => r.version === 'v2').outcome !== 'falsified') {
    throw new Error('the falsified prediction was scored from the superseded prose, not the ledger');
  }

  const [ab] = savings.ab;
  if (!ab) throw new Error('A/B run lost — no counterfactual row');
  if (ab.deltaScore !== 7) throw new Error(`A/B deltaScore = ${ab.deltaScore}, expected 7 (mean 21 with-skill − mean 14 without)`);
  if (ab.scoreMax !== 25) throw new Error(`A/B scoreMax = ${ab.scoreMax}, expected 25`);
  if (ab.deltaTokens !== 10500) throw new Error(`A/B deltaTokens = ${ab.deltaTokens}, expected 10500 (v2 per-arm tokens)`);

  const arms = { withSkill: [20], withoutSkill: [10] };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'loop-savings-'));
  const runs = path.join(tmp, 'docs/harness-dev/loop-runs');
  fs.mkdirSync(runs, { recursive: true });
  // Neither record can yield a token counterfactual, and each must say a different true reason why:
  // one was never metered, the other was metered per round — a total that already contains both arms.
  fs.writeFileSync(path.join(runs, '2026-01-01-skill-loop-unmetered.json'),
    JSON.stringify({ run: 'unmetered', loop: 'skill-loop', rounds: [{ n: 1, arms }] }));
  fs.writeFileSync(path.join(runs, '2026-01-02-skill-loop-round-metered.json'), JSON.stringify({
    run: 'round-metered',
    loop: 'skill-loop',
    rounds: [{ n: 1, arms, startedAt: '2026-01-02T10:00:00Z', endedAt: '2026-01-02T10:12:00Z', tokens: { in: 41000, out: 6200 } }],
  }));
  // A harness that reports one number per run and no in/out split still produced the counterfactual:
  // both arms ran. Refusing its `{total}` shape would drop a measured Δ on a formatting technicality.
  fs.writeFileSync(path.join(runs, '2026-01-03-skill-loop-total-shape.json'), JSON.stringify({
    run: 'total-shape',
    loop: 'skill-loop',
    rounds: [{ n: 1, arms, armTokens: { withSkill: { total: 30000 }, withoutSkill: { total: 21000 } } }],
  }));
  // One arm metered is no counterfactual at all: the missing arm reads as 0 to any code that sums it,
  // and the Δ becomes the whole cost of the arm that was measured.
  fs.writeFileSync(path.join(runs, '2026-01-04-skill-loop-one-arm.json'), JSON.stringify({
    run: 'one-arm',
    loop: 'skill-loop',
    rounds: [{ n: 1, arms, armTokens: { withSkill: { in: 26000, out: 4000 } } }],
  }));
  // The private ledger this dashboard was built for is written in Spanish, and one of its rows is a
  // falsification. Plus a row whose outcome is neither language: it must surface as unreadable.
  fs.writeFileSync(path.join(runs, 'process-log.md'), [
    '| v | fecha | cambio | predicción | resuelve | resultado |',
    '|---|---|---|---|---|---|',
    '| v1 | 2026-01-02 | §1 | rondas bajan de 4 a 3 | la próxima corrida | **VERIFICADA** — 3 rondas |',
    '| v2 | 2026-01-09 | §0 | escapes ≤ 1 | el próximo commit | **FALSADA — ≥3 escapes** |',
    '| v3 | 2026-01-16 | §3 | se reporta, no se resuelve en silencio | la próxima fase | pendiente |',
    '| v4 | 2026-01-23 | §2 | menos rondas | la próxima corrida | se verá |',
    '',
  ].join('\n'));

  const out = JSON.parse(stats(tmp, '--json'));
  const byRun = Object.fromEntries(out.savings.ab.map((a) => [a.run, a]));
  const ansiTmp = stats(tmp);

  const total = byRun['total-shape'];
  if (!total || total.deltaTokens !== 9000) {
    throw new Error(`total-shape A/B deltaTokens = ${total && total.deltaTokens}, expected 9000 — a harness that reports one number per run still measured both arms`);
  }

  for (const [run, reason] of [
    ['unmetered', /no tokens recorded/i],
    ['round-metered', /not per arm/i],
    ['one-arm', /only one arm/i],
  ]) {
    const a = byRun[run];
    if (!a) throw new Error(`A/B run ${run} lost`);
    if (a.deltaTokens !== null) throw new Error(`${run} A/B must report deltaTokens n/a, got ${a.deltaTokens} — a round total is both arms collapsed`);
    if (!reason.test(a.tokensReason || '')) throw new Error(`${run} A/B states a false reason: "${a.tokensReason}"`);
    // The reason has to reach the screen, not just the JSON: a rendered reason that contradicts the
    // record ("v1 schema") is a false why on a block whose whole contract is to show a true one.
    if (!reason.test(ansiTmp)) throw new Error(`the ${run} reason never reaches the rendered line`);
  }

  const es = out.savings.predictions;
  if (es.verified !== 1 || es.falsified !== 1 || es.pending !== 1 || es.unknown !== 1) {
    throw new Error(`Spanish ledger: ${es.verified} verified / ${es.falsified} falsified / ${es.pending} pending / ${es.unknown} unknown, expected 1/1/1/1`);
  }
  if (!/1 unreadable/.test(ansiTmp)) {
    const line = (ansiTmp.split('\n').find((l) => l.includes('PREDICT')) || '').trim();
    throw new Error(`the render hides ${es.unknown} unreadable row(s) — a dropped row reads as "0 falsified": "${line}"`);
  }
  // A ledger whose columns this parser cannot read is not an absent ledger. The PRD never fixed the
  // table's shape, so the row it carries a falsification in may parse to nothing here — and "no
  // process-log.md, /iterate has never run" would then be a false why about a file that exists.
  const blind = fs.mkdtempSync(path.join(os.tmpdir(), 'loop-blind-'));
  const blindRuns = path.join(blind, 'docs/harness-dev/loop-runs');
  fs.mkdirSync(blindRuns, { recursive: true });
  fs.writeFileSync(path.join(blindRuns, 'process-log.md'), [
    '| v | fecha | cambio | predicción | resultado |',
    '|---|---|---|---|---|',
    '| v1 | 2026-01-09 | §0 | escapes ≤ 1 | ❌ FALSADA — 10 findings |',
    '',
  ].join('\n'));
  const blindAnsi = stats(blind);
  const blindLine = (blindAnsi.split('\n').find((l) => l.includes('PREDICT')) || '').trim();
  if (!/ledger unreadable/.test(blindAnsi) || /never run/.test(blindLine)) {
    throw new Error(`a present ledger this parser cannot read is reported as absent: "${blindLine}"`);
  }
  fs.rmSync(blind, { recursive: true, force: true });
  fs.rmSync(tmp, { recursive: true, force: true });

  return `Δscore +${ab.deltaScore}/25 · Δtok +${ab.deltaTokens} · en+es ledgers · unreadable rows and unreadable ledger rendered`;
});

// A schema field no command writes is vapour: the dashboard reads it, a fixture in this very file
// proves it renders, and no run in the wild will ever carry it. That is process.md §0 one layer up —
// a capability nothing can feed is a wish, not a feature — and it is how the Δ tokens row shipped its
// first round: green against a fixture the same diff had written, while `grep -rn armTokens commands/`
// returned nothing. This check binds each consumer field to the command that has to produce it.
//
// Negative controls (2026-07-12, each applied, observed, reverted — both exit 1):
//   `armTokens` struck from commands/skill-loop.md .. "skill-loop must instruct armTokens: the Δ tokens
//                                                      row of loop-stats has no other producer"
//   `startedAt` struck from commands/iterate.md ..... "iterate writes a loop-runs JSON but never
//                                                      instructs the v2 round field(s): startedAt"
check('every loop command produces the v2 schema the dashboard reads', () => {
  const V2 = ['startedAt', 'endedAt', 'tokens'];
  for (const cmd of ['orchestrate', 'iterate', 'review-loop', 'skill-loop']) {
    const src = read(commandPath(cmd));
    const missing = V2.filter((f) => !src.includes(`"${f}"`));
    if (missing.length) {
      throw new Error(`${cmd} writes a loop-runs JSON but never instructs the v2 round field(s): ${missing.join(', ')}`);
    }
  }
  const ab = read(commandPath('skill-loop'));
  if (!ab.includes('"armTokens"') || !/withSkill[\s\S]{0,120}withoutSkill/.test(ab)) {
    throw new Error('skill-loop must instruct armTokens: the Δ tokens row of loop-stats has no other producer');
  }
  return '4 commands instruct startedAt/endedAt/tokens · skill-loop instructs armTokens';
});

// Pi's prompt-template loader parses frontmatter as STRICT YAML, and a file that fails to parse is
// DISCARDED IN SILENCE — no error, no warning, the template just never appears. So a Pi frontmatter
// value is only real if a strict YAML parser would accept it. This repo has no YAML dependency and is
// not adding one, so this reimplements the one rule that actually bit: a plain (unquoted) scalar
// containing `: ` is a mapping indicator, not text, and YAML rejects the line ("mapping values are not
// allowed in this context"). Three of this repo's five descriptions contain one (`Cost: medium`,
// `converge: the`, `keep. Cost: medium-h`) — and for one commit, `/orchestrate`, `/iterate` and
// `/skill-loop` were written to disk and silently thrown away by Pi's loader. Measured with
// `pi --mode rpc` + `get_commands`: 2 of 5 templates registered. The check that was supposed to prevent
// exactly this counted FILES WRITTEN, which is the neighbouring failure mode and not the one that
// happened. That is §0 with the paint still wet: a check aimed one inch off the target is decoration.
function assertPiFrontmatterLoads(rel, pairs) {
  for (const [k, v] of pairs) {
    const value = String(v);
    const quoted = (value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"));
    if (!quoted && /:\s/.test(value)) {
      throw new Error(`${rel}: Pi cannot load this template — frontmatter '${k}' is an unquoted YAML scalar containing ': ', which strict YAML reads as a mapping. Pi's loader will discard the file in silence and the command will not exist.`);
    }
    if (!quoted && /^[>|&*!%@`]/.test(value)) {
      throw new Error(`${rel}: Pi cannot load this template — frontmatter '${k}' is an unquoted YAML scalar opening with the reserved indicator '${value[0]}'.`);
    }
  }
}

// F9's port is a schema TRANSFORM, not a copy — the risk is not "the file is missing" (the four
// checks above already catch that) but "the file exists and is wrong": a command that silently
// drops `description`, an agent whose `permission`/`tools` block is malformed YAML, or a Pi agent
// missing the `name` field pi-subagents requires to discover it at all. Every real commands/*.md and
// agents/*.md in this repo is round-tripped through both transforms so a schema drift in either
// source corpus fails here before it fails a user's install.
//
// Negative control for the F12 strict-YAML hardening (2026-07-13, applied, observed, reverted — exit 1):
//   port-loops.js's `yamlQuote` reduced to the identity function, so descriptions emit unquoted .....
//     "commands/iterate.md: Pi cannot load this template — frontmatter 'description' is an unquoted
//      YAML scalar containing ': '…" — the exact defect real Pi exhibited, now caught before install
//
// Negative controls (2026-07-12, each applied by hand, observed, reverted — all exit 1):
//   transformAgentPi's `if (!name) throw` guard deleted, then run against this check's own
//   no-name fixture ................................................................................
//     "transformAgentPi accepted a fixture with no name field" — the function stopped refusing a
//     source that would have shipped a nameless, undiscoverable pi-subagents agent
//   parseFrontmatter's `if (idx === -1) throw` guard deleted, then run against this check's own
//   multi-line-value fixture .......................................................................
//     "parseFrontmatter accepted a multi-line value instead of refusing it" — instead of throwing,
//     the second line silently became its own bogus frontmatter key (`  Writ: "  Write"`)
//   TOOL_MAP.Bash.permission renamed 'bash' -> 'shell' (no such OpenCode/Kilo permission key) ......
//     "agents/correctness-critic.md: opencode/kilo port emits unknown permission key 'shell'" — a
//     permission key neither harness's documented vocabulary recognizes grants nothing at runtime
check('port-loops.js transforms every real command/agent into valid target frontmatter', () => {
  const script = path.join(ROOT, 'scripts/port-loops.js');
  execFileSync('node', ['--check', script], { stdio: 'pipe' });
  const port = require(script);

  const OC_PERMISSION_KEYS = new Set(['read', 'edit', 'glob', 'grep', 'list', 'bash', 'task',
    'external_directory', 'todowrite', 'webfetch', 'websearch', 'lsp', 'skill', 'question', 'doom_loop']);

  for (const rel of commandsMd()) {
    const { fm, body } = port.parseFrontmatter(read(rel));
    const { fm: out } = port.transformCommandOpenCodeKilo(fm);
    const description = out.find(([k]) => k === 'description');
    if (!description || !description[1]) throw new Error(`${rel}: ported command lost its description`);
    for (const dropped of ['argument-hint', 'allowed-tools', 'disable-model-invocation']) {
      if (out.some(([k]) => k === dropped)) throw new Error(`${rel}: ported command still carries Claude-only field '${dropped}'`);
    }

    // F12: Pi gets commands too now (prompt templates, .pi/prompts/) — except the ones it cannot run.
    if (port.PI_UNPORTABLE_COMMANDS.has(path.basename(rel, '.md'))) continue;
    const { fm: piOut, body: piBody } = port.transformCommandPi(fm, body);
    const piDescription = piOut.find(([k]) => k === 'description');
    if (!piDescription || !piDescription[1]) throw new Error(`${rel}: pi-ported command lost its description`);
    for (const dropped of port.PI_COMMAND_DROPPED_FIELDS) {
      if (piOut.some(([k]) => k === dropped)) throw new Error(`${rel}: pi-ported command still carries Claude-only field '${dropped}'`);
    }
    // The blocker this check missed the first time: every value has to SURVIVE Pi's strict-YAML
    // frontmatter loader. See assertPiFrontmatterLoads — a file Pi cannot parse is discarded in
    // silence, so "the file was written" proves nothing at all.
    assertPiFrontmatterLoads(rel, piOut);
    const leftoverTaskRef = /\bTask tool\b|\bTask calls\b|subagent_type|\.claude\/agents|each Task returned|`Task`\s|AskUserQuestion|CLAUDE_PLUGIN_ROOT/.exec(piBody);
    if (leftoverTaskRef) throw new Error(`${rel}: pi-ported command body still reads "${leftoverTaskRef[0]}" — a Claude Code-only reference that does not resolve on Pi`);
    // Pi's own prompt-template engine substitutes $ARGUMENTS/$@ natively (docs/prompt-templates.md)
    // — every source command that uses it must keep using it, not have it rewritten into prose.
    if (body.includes('$ARGUMENTS') && !piBody.includes('$ARGUMENTS')) {
      throw new Error(`${rel}: pi-ported command body dropped $ARGUMENTS — it is a real, working substitution on Pi, not dead text`);
    }
  }

  for (const rel of agentsMd()) {
    const { fm } = port.parseFrontmatter(read(rel));

    const { fm: ocOut } = port.transformAgentOpenCodeKilo(fm);
    if (!ocOut.some(([k, v]) => k === 'mode' && v === 'subagent')) throw new Error(`${rel}: opencode/kilo port missing mode: subagent`);
    const perm = (ocOut.find(([k]) => k === 'permission') || [])[1];
    if (perm) {
      for (const k of Object.keys(perm)) {
        if (!OC_PERMISSION_KEYS.has(k)) throw new Error(`${rel}: opencode/kilo port emits unknown permission key '${k}'`);
      }
    }

    const { fm: piOut } = port.transformAgentPi(fm);
    const piName = piOut.find(([k]) => k === 'name');
    if (!piName || !piName[1]) throw new Error(`${rel}: pi port missing required name field`);
    if (!piOut.some(([k, v]) => k === 'defaultContext' && v === 'fresh')) throw new Error(`${rel}: pi port missing defaultContext: fresh`);
  }

  // A malformed source (a multi-line frontmatter value this line-based parser cannot read) must be
  // refused, not silently mis-split into a bogus extra key.
  let threw = false;
  try {
    port.parseFrontmatter('---\ntools: Read\n  Write\ndescription: x\n---\nbody');
  } catch (e) { threw = /flat key: value/.test(e.message); }
  if (!threw) throw new Error('parseFrontmatter accepted a multi-line value instead of refusing it');

  // A Pi agent fixture missing `name` (the field pi-subagents needs to discover it at all) must
  // refuse to transform rather than write a nameless, undiscoverable agent file.
  let piThrew = false;
  try {
    port.transformAgentPi(port.parseFrontmatter('---\ndescription: no name here\ntools: read\n---\nbody').fm);
  } catch (e) { piThrew = /missing name/.test(e.message); }
  if (!piThrew) throw new Error('transformAgentPi accepted a fixture with no name field');

  return `${commandsMd().length} command(s) + ${agentsMd().length} agent(s) round-tripped through opencode/kilo + pi`;
});

// Every capability the port DESTROYS has to be named in the README, because the README is the only
// place a user finds out. This is the check the F9 review should not have had to be: the first draft
// dropped `disable-model-invocation` (the veto that keeps two token-hungry loops and one that analyses
// the human from auto-firing), left a code comment claiming the loss was "documented as a README
// caveat", and shipped no such caveat — while the README went on asserting the veto still held. The
// code was right and the documentation lied, in a repo whose whole product is not lying. So: each
// destroyed guardrail is bound to the prose that has to disclose it, and the binding is executable.
//
// Negative controls (2026-07-12, each applied, observed, reverted — all exit 1):
//   the `disable-model-invocation` paragraph struck from README §Compatibility ....................
//     "README never discloses that the port drops 'disable-model-invocation' — the manual-only veto
//      on /review-loop, /iterate and /session-review does not exist on OpenCode/Kilo"
//     NOTE: this control FAILED TO BITE on the first version of this check (exit 0) — the matrix row
//     alone matched its regex, so a README that had deleted the entire explanatory paragraph still
//     passed. The check was tightened to demand the CONSEQUENCE in prose, not the fact in a cell,
//     and only then did the control fire. Recorded because it is the whole argument for §0: this
//     check was decoration for the length of one commit, and nothing but the control said so.
//   the correctness-critic/WebSearch caveat struck from the README ................................
//     "README never discloses that correctness-critic loses WebSearch on Pi"
//
// F12 RECOLOCATION (2026-07-13, not a deletion): the assertion that used to sit here — "README never
// states plainly that the loop COMMANDS do not port to Pi" — checked a claim that turned out to be
// FALSE. F9 concluded Pi could not run the loop commands at all; it can, via pi-subagents, exactly like
// the agents already required it (see README §Compatibility, "Loops on Pi, in full"). Deleting that
// check outright would leave this file with no memory that the claim was ever tested; instead it is
// replaced below with its mirror image — a check that the README now asserts the TRUE thing (loops run
// on Pi) and keeps asserting the two caveats that are still true (WebSearch, the model alias). A second,
// new check (further down) binds that capability to `install.sh` actually delivering it.
// Negative controls for the recolocated assertions (2026-07-13, each applied, observed, reverted — all
// exit 1):
//   `destDirsFor('pi').commands` reverted to `null` in port-loops.js .............................
//     "port-loops.js no longer ports commands to Pi — the README says it does; one of the two is lying"
//   the "preserved on Pi — by construction" sentence struck from README §Compatibility .............
//     "README no longer states that the manual-only veto survives on Pi by construction"
//   the Pi model-alias caveat paragraph struck from README §Compatibility ..........................
//     "README never discloses that the model: alias is unresolved on Pi too"
check('README discloses every guardrail the port destroys', () => {
  const port = require(path.join(ROOT, 'scripts/port-loops.js'));
  const t = read(COMPAT_DOC);

  // Not "is the string present anywhere" — the disclosure has to sit in the section a reader lands on
  // from the install instructions, or it is a caveat hidden from the person who needs it.
  if (!/## Compatibility across harnesses/.test(t)) throw new Error('README lost the compatibility matrix section');
  const compat = t.split('## Compatibility across harnesses')[1].split(/\n## /)[0];

  // What the transform actually destroys, asked of the transform itself rather than assumed here: a
  // future field silently added to the drop list fails this check until the README names it too.
  const cmdDrops = new Set();
  for (const rel of commandsMd()) {
    port.transformCommandOpenCodeKilo(port.parseFrontmatter(read(rel)).fm).dropped.forEach((d) => cmdDrops.add(d));
  }
  if (!cmdDrops.has('disable-model-invocation')) {
    throw new Error('the command transform no longer reports dropping disable-model-invocation — either it is carried now (update this check) or the report was lost (a silent drop)');
  }
  // Not satisfied by the matrix row: a table cell reading "❌ no equivalent" is a fact a reader can
  // skim past without learning the consequence. The disclosure has to name what the loss DOES —
  // the three loops become auto-dispatchable — in prose, or it has not been made. (The first version
  // of this check accepted the matrix row alone and its negative control passed 0/3; that is how a
  // check becomes decoration.)
  const CONSEQUENCE = /auto-dispatch(?:able|ed)?[\s\S]{0,400}(review-loop|iterate|session-review)|(review-loop|iterate|session-review)[\s\S]{0,400}auto-dispatch(?:able|ed)?/i;
  if (!/disable-model-invocation/.test(compat) || !CONSEQUENCE.test(compat)) {
    throw new Error("README never discloses that the port drops 'disable-model-invocation' — the manual-only veto on /review-loop, /iterate and /session-review does not exist on OpenCode/Kilo");
  }

  // Pi gets the loops too now (F12) — asked of the transform itself, not assumed: if a future change
  // silently un-ports commands from Pi, this fails until the README is corrected back down with it.
  if (port.destDirsFor('pi').commands === null) {
    throw new Error('port-loops.js no longer ports commands to Pi — the README says it does; one of the two is lying');
  }
  if (!/preserved on Pi[\s\S]{0,40}— by construction/i.test(compat)) {
    throw new Error('README no longer states that the manual-only veto survives on Pi by construction');
  }
  // Command frontmatter never carries `model:` (verified against the transform itself, not assumed) —
  // the caveat is about the 7 ported AGENTS, and it has to say so for Pi specifically, not just for
  // OpenCode/Kilo Code.
  for (const rel of commandsMd()) {
    if (port.transformCommandPi(port.parseFrontmatter(read(rel)).fm, port.parseFrontmatter(read(rel)).body).fm.some(([k]) => k === 'model')) {
      throw new Error(`${rel}: pi-ported command now carries a model: field — the README's "no commands carry model:" claim is stale`);
    }
  }
  if (!/model:`? line is still a Claude Code alias on Pi/i.test(compat)) {
    throw new Error('README never discloses that the model: alias is unresolved on Pi too, not just on OpenCode/Kilo Code');
  }
  // A loop the port WITHHOLDS is a disclosure too — and the one most easily mistaken for a bug.
  for (const name of port.PI_UNPORTABLE_COMMANDS) {
    // One sentence may cover both withheld commands ("/session-review and /dashboard do not port to
    // Pi"), which is how a reader wants to read it. The name still has to appear immediately before
    // the claim, so a user searching for their command lands on the disclosure either way.
    if (!new RegExp(`\`?/${name}\`?[^.\n]{0,40}\\bdoe?s? not port to Pi`, 'i').test(compat)) {
      throw new Error(`README never states that /${name} does not port to Pi — a user who types it and gets nothing has no way to know that is by design`);
    }
  }

  // The fact seat losing its only route to facts is a caveat, not a footnote.
  const piDrops = port.transformAgentPi(port.parseFrontmatter(read(`${LOOPS}/agents/correctness-critic.md`)).fm).dropped;
  if (piDrops.includes('WebSearch') && !/correctness-critic[\s\S]{0,300}WebSearch/i.test(compat)) {
    throw new Error('README never discloses that correctness-critic loses WebSearch on Pi');
  }

  return 'disable-model-invocation dropped on OpenCode/Kilo · Pi loops preserved by construction + model alias · correctness-critic loses WebSearch on Pi';
});

// F12: the check above binds the README's PROSE to the transform's behavior; this one binds it to
// `install.sh` — the thing a user actually runs — and, crucially, to what PI ITSELF WILL ACCEPT.
//
// The first version of this check counted files in `.pi/prompts/` and called that success. Real Pi
// (`pi --mode rpc`, `get_commands`) then registered 2 of the 5 it had "installed": the other three had
// an unquoted `: ` in their description and Pi's strict-YAML loader binned them without a word. Writing
// a file the loader discards is not installing a loop. So every template this installer writes is now
// re-parsed here through the same strict-YAML rule Pi applies (assertPiFrontmatterLoads) — the check
// fails for the reason a user would actually experience ("Pi cannot load this template"), not for the
// adjacent one that was easy to assert ("the file is not there").
//
// Negative controls (2026-07-13, each applied by hand, observed, reverted — all exit 1):
//   port-loops.js's `yamlQuote` reduced to the identity (descriptions emit unquoted, exactly as they
//   did when real Pi silently dropped 3 of 5) ......................................................
//     ".pi/prompts/iterate.md: Pi cannot load this template — frontmatter 'description' is an unquoted
//      YAML scalar containing ': '…"
//   `PI_UNPORTABLE_COMMANDS` emptied, so session-review ports to Pi again .........................
//     "install.sh --target pi wrote 5 prompt template(s), expected 4 — session-review shells out to
//      ${CLAUDE_PLUGIN_ROOT}/scripts/loop-stats.js and cannot run on Pi"
check("install.sh --target pi installs templates Pi can actually load", () => {
  execFileSync('sh', ['-n', path.join(ROOT, 'install.sh')], { stdio: 'pipe' });
  const port = require(path.join(ROOT, 'scripts/port-loops.js'));

  const clean = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-pi-clean-'));
  execFileSync('sh', ['-c', `sh "${path.join(ROOT, 'install.sh')}" --target pi --skip-graphify --skip-subagent-check 2>&1`], { cwd: clean });

  const promptDir = path.join(clean, '.pi/prompts');
  const promptFiles = fs.existsSync(promptDir) ? fs.readdirSync(promptDir).filter((f) => f.endsWith('.md')).sort() : [];
  const expected = commandsMd().map((f) => path.basename(f))
    .filter((f) => !port.PI_UNPORTABLE_COMMANDS.has(path.basename(f, '.md'))).sort();
  if (promptFiles.length !== expected.length) {
    throw new Error(`install.sh --target pi wrote ${promptFiles.length} prompt template(s), expected ${expected.length} — session-review shells out to \${CLAUDE_PLUGIN_ROOT}/scripts/loop-stats.js and cannot run on Pi`);
  }
  for (const name of port.PI_UNPORTABLE_COMMANDS) {
    if (promptFiles.includes(`${name}.md`)) throw new Error(`install.sh --target pi wrote ${name}.md, a command that cannot run on Pi — it would look like a working loop and die on its first command`);
  }

  // The blocker: does PI accept these files, or does its loader bin them? Same strict-YAML rule,
  // applied to what actually landed on disk — not to what the transform said it would write.
  for (const f of promptFiles) {
    const src = fs.readFileSync(path.join(promptDir, f), 'utf8');
    const { fm, body } = port.parseFrontmatter(src);
    assertPiFrontmatterLoads(`.pi/prompts/${f}`, fm);
    if (!fm.some(([k]) => k === 'description')) throw new Error(`.pi/prompts/${f}: no description — Pi falls back to the first body line in autocomplete`);
    // Asserted against the FILE, not against PI_UNPORTABLE_COMMANDS: deriving "what may be installed"
    // from the same constant that decides what gets installed is a tautology that can never fail. The
    // real, independent property is that nothing Pi is asked to run may reach for a Claude Code
    // plugin-runtime variable — a path that resolves to nothing and dies on the first command.
    if (body.includes('CLAUDE_PLUGIN_ROOT')) {
      throw new Error(`.pi/prompts/${f}: installed to Pi but its body reads \${CLAUDE_PLUGIN_ROOT} — a Claude Code plugin-runtime variable that is empty on Pi, pointing at a script this target never installs. It would look like a working loop and die on its first command.`);
    }
  }

  const agentFiles = fs.existsSync(path.join(clean, '.pi/agents'))
    ? fs.readdirSync(path.join(clean, '.pi/agents')).filter((f) => f.endsWith('.md')) : [];
  if (agentFiles.length !== 7) throw new Error(`install.sh --target pi wrote ${agentFiles.length} agent(s) in .pi/agents, expected 7`);

  return `${promptFiles.length} prompt(s) Pi's strict-YAML loader accepts + ${agentFiles.length} agents · session-review correctly withheld`;
});

// loop-gate.js is the one step in a loop that no agent wrote, so it is the one step whose failure
// nothing else would report: a chair reading a seat's JSON as prose cannot see that `line: 900` is past
// the end of a 40-line file, and it will aggregate that finding and hand it to a human as evidence.
// The fixtures pin each defect class the gate exists to refuse, and the scorecard pins the arithmetic —
// the number the gate opens on, now computed instead of produced by whichever model holds the chair.
//
// Negative controls (2026-08-09, each applied, observed, reverted — all exit 1). The observed message
// is quoted, not the one predicted when the control was written; two of the three came back different:
//   anchorError's fs.existsSync branch removed (a path is trusted if it is a non-empty string) ......
//     "malformed findings exited 1, expected 2 (repair-and-retry)" — NOT the predicted "did not catch
//     the anchor". Without the guard, statSync threw ENOENT uncaught and the gate DIED on a bad
//     finding instead of reporting it: a seat's malformed reply would have taken the whole round with
//     it, a worse failure than the one the control was aimed at, and visible only by running it. The
//     fs calls in anchorError were wrapped in try/catch because of this control, and re-running it
//     against the hardened gate then produced the message originally aimed for: "the gate did not
//     catch an anchor at a file not in the repo". Both runs are recorded: the first found the bug.
//   scoreOf counting `applies: false` criteria into the denominator .................................
//     "gate arithmetic drifted: SCORECARD OK: 5 criteria (11 weight counted) | SCORE: 36/100 ·
//     BLOCKERS: 2" — predicted 40/100; the real drift is larger and it moves the BLOCKER count too,
//     because a criterion with nothing to bind to starts failing a gate it was never part of.
//   the `applies: false with no evidence` rule struck from checkScorecard .........................
//     "the gate lets an unjustified applies:false through — the one exit a criterion has" (as predicted)
check('loop-gate refuses malformed seat output and computes the gate arithmetic', () => {
  const script = path.join(ROOT, 'plugins/harness-loops/scripts/loop-gate.js');
  mustExist('plugins/harness-loops/scripts/loop-gate.js');
  execFileSync('node', ['--check', script], { stdio: 'pipe' });

  const run = (args) => {
    try {
      return { status: 0, out: execFileSync('node', [script, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }), err: '' };
    } catch (e) {
      return { status: e.status, out: e.stdout || '', err: e.stderr || '' };
    }
  };
  const gate = (fixture) => run(['check-findings', path.join(ROOT, 'scripts/fixtures/findings', fixture), '--root', ROOT, '--seat', 'style']);

  const ok = gate('valid-findings.json');
  if (ok.status !== 0) throw new Error(`the gate rejected valid findings: ${ok.err.split('\n')[0]}`);

  const bad = gate('invalid-findings.json');
  if (bad.status !== 2) throw new Error(`malformed findings exited ${bad.status}, expected 2 (repair-and-retry)`);
  for (const [needle, why] of [
    ['reserved key "id"', 'a seat that named its own finding'],
    ['does not exist: scripts/does-not-exist.js', 'an anchor at a file not in the repo'],
    ['past the end of README.md', 'an anchor past the end of a real file'],
    ['severity "critical"', 'a severity outside the fixed ladder'],
    ['unknown key "confidence"', 'a key the contract does not have'],
    ['missing "fix"', 'a finding that names no action'],
  ]) {
    if (!bad.err.includes(needle)) throw new Error(`the gate did not catch ${why} (no "${needle}" in its report)`);
  }

  const card = gate('valid-scorecard.json');
  if (card.status !== 0) throw new Error(`the gate rejected a valid scorecard: ${card.err.split('\n')[0]}`);
  // 5 criteria, one applies:false. Counted weight = 3+3+1+1 = 8; passed = 3+1 = 4 -> 50, one failed blocker.
  if (!/SCORE: 50\/100 · BLOCKERS: 1/.test(card.out)) throw new Error(`gate arithmetic drifted: ${card.out.trim().replace(/\n/g, ' | ')}`);

  const badCard = gate('invalid-scorecard.json');
  if (badCard.status !== 2) throw new Error(`malformed scorecard exited ${badCard.status}, expected 2`);
  if (!/applies: false with no evidence/.test(badCard.err)) {
    throw new Error('the gate lets an unjustified applies:false through — the one exit a criterion has');
  }
  if (!/FAILED but "findings" is empty/.test(badCard.err)) {
    throw new Error('the gate lets a failed criterion through with no finding — a score with no fix behind it');
  }

  // resume: a half-written run is either resumable or it is a question for a human. It is never
  // something to reconcile, which is the one behaviour that would silently restart a paid-for round.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'loop-resume-'));
  const mk = (name, files) => {
    const d = path.join(tmp, name);
    fs.mkdirSync(d, { recursive: true });
    for (const [f, body] of Object.entries(files)) fs.writeFileSync(path.join(d, f), body);
    return d;
  };
  const states = [
    ['NO_RUN', mk('empty', {}), 0, /NO_RUN/],
    ['resumable', mk('two', { 'round-1.json': '{"n":1}', 'round-2.json': '{"n":2}' }), 0, /COMPLETED_ROUNDS: 2\nRESUME_FROM: 3/],
    ['complete', mk('done', { 'round-1.json': '{"n":1}', '2026-01-01-orchestrate-x.json': '{"verdict":"APROBADO"}' }), 0, /RUN_COMPLETE/],
    ['gap', mk('gap', { 'round-1.json': '{"n":1}', 'round-3.json': '{"n":3}' }), 2, /AMBIGUOUS_RUN_STATE/],
    ['unreadable', mk('broken', { 'round-1.json': '{"n":1}', 'round-2.json': '{"n":2' }), 2, /AMBIGUOUS_RUN_STATE/],
  ];
  for (const [name, dir, wantStatus, wantText] of states) {
    const r = run(['resume', dir]);
    if (r.status !== wantStatus) throw new Error(`resume/${name} exited ${r.status}, expected ${wantStatus}`);
    if (!wantText.test(r.out + r.err)) throw new Error(`resume/${name} reported "${(r.out + r.err).trim().split('\n')[0]}"`);
  }
  fs.rmSync(tmp, { recursive: true, force: true });

  return `6 defect classes refused · SCORE/BLOCKERS computed · ${states.length} resume states`;
});

// A gate nothing calls is the same vapour as a schema field nothing writes (see the v2-schema check
// above): loop-gate.js could pass every fixture in this file while no loop in the repo ever ran it.
// This binds each half of the gate to the commands that have to produce the call.
//
// Negative controls (2026-08-09, each applied, observed, reverted — both exit 1):
//   the check-findings block struck from commands/orchestrate.md ...................................
//     "orchestrate dispatches seats but never gates their JSON — loop-gate.js check-findings has no
//      producer"
//   Bash(node:*) struck from commands/review-loop.md's allowed-tools ...............................
//     "review-loop calls node but its allowed-tools does not permit it — the gate would be denied at
//      the first round"
//   the `:-` default stripped back to a bare ${CLAUDE_PLUGIN_ROOT} in commands/orchestrate.md ......
//     three checks fired at once, which is the correct shape for this one: the two Pi-port checks
//     ("pi-ported command body still reads CLAUDE_PLUGIN_ROOT", ".pi/prompts/orchestrate.md: installed
//     to Pi but its body reads ${CLAUDE_PLUGIN_ROOT}") plus this one, "orchestrate calls loop-gate.js
//     through a bare ${CLAUDE_PLUGIN_ROOT} — a copied-commands install is silently ungated again".
//     Verified end to end as well: `install.sh --target claude --lineup` in a clean repo, then the
//     command's own line with the variable unset — `NO_RUN`, exit 0, gate resolved from .claude/scripts.
//   the "report the run as ungated" sentence struck from commands/orchestrate.md ...................
//     "orchestrate never says what to do when loop-gate.js is absent — a copied-commands install
//      crashes on the missing script and the chair is left with no instruction, so an ungated run
//      reports as a gated one". Added after shipping the gate one version with this hole open: the
//      gate reached two loops that install.sh copies WITHOUT scripts/, and nothing said so.
check('the panel and build loops actually run their seats through loop-gate', () => {
  for (const cmd of ['orchestrate', 'review-loop', 'iterate']) {
    const src = read(commandPath(cmd));
    if (!/loop-gate\.js" check-findings/.test(src)) {
      throw new Error(`${cmd} dispatches seats but never gates their JSON — loop-gate.js check-findings has no producer`);
    }
    if (!/loop-gate\.js" resume/.test(src)) {
      throw new Error(`${cmd} never checks for a run already in progress — a chair that dies mid-run re-pays for every round`);
    }
    if (!/round-<n>\.json/.test(src)) {
      throw new Error(`${cmd} never writes a per-round file — resume has nothing to count and always reports NO_RUN`);
    }
    if (!/AMBIGUOUS_RUN_STATE/.test(src)) {
      throw new Error(`${cmd} never says what to do when the run state is ambiguous — the one case that must reach a human`);
    }
    if (!/Bash\(node:\*\)/.test(src)) {
      throw new Error(`${cmd} calls node but its allowed-tools does not permit it — the gate would be denied at the first round`);
    }
    // `${CLAUDE_PLUGIN_ROOT}` only resolves inside the Claude Code plugin runtime, and install.sh
    // copies commands/ and agents/ into a project WITHOUT ever copying scripts/. So a copied-commands
    // install runs `node "/scripts/loop-gate.js"` and gets a module-not-found stack trace — which is
    // neither of the two exit codes the command tells the chair how to read. Every gate call has to
    // carry its own fallback, and the run has to be REPORTED as ungated: silence there turns a missing
    // gate into a passing one, which is the failure mode this whole file exists to refuse.
    if (!/If that command is not available/.test(src) || !/ungated/.test(src)) {
      throw new Error(`${cmd} never says what to do when loop-gate.js is absent — a copied-commands install crashes on the missing script and the chair is left with no instruction, so an ungated run reports as a gated one`);
    }
    // A BARE ${CLAUDE_PLUGIN_ROOT} forced a choice nobody should have to make: install the plugin and
    // get the gate but not your own model line-up, or copy the commands locally and get the line-up
    // but not the gate. The `:-` default removes it — the copied install resolves `.claude/scripts`,
    // which install.sh now populates. Reintroducing a bare reference silently restores the trade-off.
    if (/\$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/loop-gate/.test(src)) {
      throw new Error(`${cmd} calls loop-gate.js through a bare \${CLAUDE_PLUGIN_ROOT} — that resolves to nothing outside the plugin runtime, so a copied-commands install is silently ungated again`);
    }    // The build loop's builder seat reports a handoff; a handoff nobody shape-checks is a status the
    // chair takes on trust from the seat it is also driving.
    if (cmd === 'iterate' && !/loop-gate\.js" check-handoff/.test(src)) {
      throw new Error('iterate dispatches a builder but never gates its handoff — loop-gate.js check-handoff has no producer');
    }
  }
  const inst = read('install.sh');
  if (!/SCRIPT_DEST/.test(inst) || !/scripts\/\*\.js/.test(inst)) {
    throw new Error('install.sh copies commands/ without copying scripts/ beside them — the commands\' .claude/scripts fallback would point at an empty directory');
  }
  return '3 loops gate their seats, resume their runs, degrade honestly, and resolve the gate with or without the plugin';
});

// A handoff is the one seat output that is ABOUT the seat's own work — "I am done, here is why" — and
// the one a chair most wants to believe. The gate cannot check the claim; it can refuse the shapes
// that let a claim hide: a status outside the set, evidence that is empty, a block nobody named.
//
// Negative controls (2026-08-25, each applied, observed, reverted — all exit 1):
//   HANDOFF_STATUSES widened to accept 'done' ......................................................
//     "a foreign status with a stray blocker was not reported as both defects" — the stray-blocker
//     rule still fired (exit 2), so the first version of this check PASSED the control: it matched
//     `status "done"` inside the blocker message and never asked for the set violation itself. Now it
//     demands both messages.
//   the blocked-without-blocker rule struck ..........................................................
//     "invalid-handoff.json passed with a blocked status and no blocker"
//   the "handoff" example struck from commands/iterate.md §6 ........................................
//     "iterate never records the builder's handoff in its run JSON — the gate checks a field no loop
//      writes"
check('loop-gate check-handoff refuses a malformed handoff and accepts a complete one', () => {
  const script = path.join(ROOT, 'plugins/harness-loops/scripts/loop-gate.js');
  const gate = require(script);
  const run = (fixture, seat) => {
    try {
      const out = execFileSync('node', [script, 'check-handoff', path.join(ROOT, 'scripts/fixtures/findings', fixture), '--seat', seat], { stdio: ['pipe', 'pipe', 'pipe'] });
      return { code: 0, out: out.toString(), err: '' };
    } catch (e) {
      return { code: e.status, out: (e.stdout || '').toString(), err: (e.stderr || '').toString() };
    }
  };
  const ok = run('valid-handoff.json', 'builder');
  if (ok.code !== 0 || !/HANDOFF OK: complete/.test(ok.out)) throw new Error(`valid-handoff.json refused: exit ${ok.code} ${ok.err.split('\n')[0]}`);
  const agg = run('valid-run-with-handoff.json', 'chair');
  if (agg.code !== 0) throw new Error(`a run aggregate carrying a valid handoff was refused: ${agg.err.split('\n')[0]}`);

  const bad = run('invalid-handoff.json', 'builder');
  if (bad.code !== 2) throw new Error(`invalid-handoff.json exited ${bad.code}, expected 2`);
  for (const must of ['blocked with no blocker', '"evidence" is empty', 'empty "summary"', 'unknown key "confidence"']) {
    if (!bad.err.includes(must)) throw new Error(`invalid-handoff.json passed a rule it breaks — missing error: ${must}`);
  }
  const status = run('invalid-handoff-status.json', 'builder');
  if (status.code !== 2) throw new Error('invalid-handoff-status.json passed the gate — status "done" is outside the fixed set');
  if (!/the set is fixed/.test(status.err) || !/is not blocked/.test(status.err)) throw new Error('a foreign status with a stray blocker was not reported as both defects');

  if (gate.checkHandoff({ status: 'continue', summary: 'x', evidence: ['y'] }).length) throw new Error('checkHandoff refused a minimal valid continue');
  if (!gate.checkHandoff({ status: 'continue', summary: 'x', evidence: 'y' }).length) throw new Error('checkHandoff accepted evidence as a bare string');

  // The field has to have a producer, or the gate checks a shape no loop ever writes.
  if (!/"handoff"/.test(read(commandPath('iterate')))) {
    throw new Error('iterate never records the builder\'s handoff in its run JSON — the gate checks a field no loop writes');
  }
  return 'valid + aggregate accepted; 4 defect classes refused with self-repairable errors';
});

// The budget gate has three answers, not two, for the same reason validate.js itself does: a manifest
// that budgets nothing must not read as "every doc is within budget", and a budgeted file that has
// been renamed away must not read as "no longer over". Both are silent passes a rubric row would
// happily record as PASS.
//
// Negative controls (2026-08-25, each applied, observed, reverted — all exit 1):
//   `words > budget` flipped to `>=` .................................................................
//     "within.json: exit 1, expected 0" — within.json budgets docs/short.md at exactly its word count,
//     so the ceiling itself is the fixture: at-the-ceiling must be within, not over
//   the missing-file branch removed (a missing file counted as 0 words) ..............................
//     "missing.json: exit 0, expected 1 — a renamed file silently orphaned its budget"
//   the empty-manifest refusal removed ...............................................................
//     "empty.json: exit 0, expected 2 — a manifest that budgets nothing passed"
check('check-doc-budgets exits 1 over budget, 0 within, 2 with no manifest', () => {
  const script = path.join(ROOT, 'plugins/harness-audit/scripts/check-doc-budgets.js');
  mustExist('plugins/harness-audit/scripts/check-doc-budgets.js');
  execFileSync('node', ['--check', script], { stdio: 'pipe' });
  const root = path.join(ROOT, 'scripts/fixtures/doc-budgets');
  const run = (manifest) => {
    try {
      return { code: 0, out: execFileSync('node', [script, '--root', root, '--manifest', manifest], { stdio: ['pipe', 'pipe', 'pipe'] }).toString() };
    } catch (e) {
      return { code: e.status, out: (e.stdout || '').toString() + (e.stderr || '').toString() };
    }
  };
  const expect = (manifest, code, re) => {
    const r = run(manifest);
    if (r.code !== code) throw new Error(`${manifest}: exit ${r.code}, expected ${code}`);
    if (re && !re.test(r.out)) throw new Error(`${manifest}: output does not match ${re}`);
  };
  expect('within.json', 0, /✓ docs\/short\.md 38\/38/);
  expect('over.json', 1, /✗ docs\/long\.md \d+\/100 \(\+\d+ over\)/);
  expect('missing.json', 1, /docs\/gone\.md MISSING/);
  expect('empty.json', 2, /budgets nothing/);
  expect('absent.json', 2, /not found/);
  const { countWords } = require(script);
  if (countWords('a  b\nc\t d ') !== 4) throw new Error(`countWords miscounts: ${countWords('a  b\nc\t d ')}`);
  return 'within → 0, over/missing → 1, empty/absent manifest → 2';
});

// The four Pillar-4 criteria live in two places by design — the audit table the skill reads and the
// rubric template it emits from — and two copies of a criterion drift unless something says so. The
// ADR and postmortem rows are flagged aspirational in the skill (most repos have neither directory,
// and an absent postmortem dir is not a gap to fabricate incidents into); the gate pins the flag too.
//
// Negative controls (2026-08-25, each applied, observed, reverted — all exit 1):
//   the doc-budgets row struck from rubric-template.md ...............................................
//     "rubric-template.md lacks the criterion marker 'check-doc-budgets.js'"
//   ⚠ removed from the ADR row in SKILL.md ...........................................................
//     "SKILL.md's ADR-lifecycle row is not flagged ⚠ aspirational"
check('rubric-template and SKILL.md both carry the four Pillar-4 criteria, and the ADR/postmortem rows are flagged aspirational', () => {
  const rubric = read('plugins/harness-audit/skills/harness-audit/rubric-template.md');
  const skill = read('plugins/harness-audit/skills/harness-audit/SKILL.md');
  const markers = ['Alternatives considered', 'why the safety nets missed it', 'check-doc-budgets.js', 'proven by mutation'];
  for (const m of markers) {
    if (!rubric.includes(m)) throw new Error(`rubric-template.md lacks the criterion marker '${m}'`);
    if (!skill.includes(m)) throw new Error(`SKILL.md lacks the criterion marker '${m}'`);
  }
  if (!skill.includes('repeat-tool-guard.js')) throw new Error('SKILL.md Pillar 3 never names the loop-hygiene guard this plugin ships');
  for (const [label, m] of [['ADR-lifecycle', 'Alternatives considered'], ['postmortem', 'why the safety nets missed it']]) {
    const row = skill.split('\n').find((l) => l.startsWith('|') && l.includes(m));
    if (!row) throw new Error(`SKILL.md has no audit-table row carrying '${m}'`);
    if (!row.includes('⚠')) throw new Error(`SKILL.md's ${label} row is not flagged ⚠ aspirational`);
  }
  return '4 criteria in both files; ADR + postmortem rows ⚠';
});

// PRD-004 §5 names four criteria for a project the develop loops run: a glossary the loops point at, tickets
// with blocking edges, a Spec axis with agreed seams, and a wrapper that calls the global script. Like the
// Pillar-4 four, each lives twice — a `Check:` line in the rubric template and a row in the skill's audit
// table — so each marker has to sit inside its own criterion: a `Check:` line there, a table row here. A
// marker that only survives in surrounding prose would let the criterion itself be struck and stay green.
// The Pi install ships both files as copies (install.sh --target pi), and a copy edited apart drifts.
//
// Negative controls (2026-10-14, each applied, observed, reverted by hand — all exit 1):
//   'GLOSSARY-MAP.md' struck from the glossary Check: line in rubric-template.md .........................
//     "rubric-template.md has no Check: line carrying the PRD-004 §5 marker 'GLOSSARY-MAP.md'" — the
//     marker still sat in the "why" bullet below, and a whole-file includes() would have passed
//   the Spec-axis row struck from SKILL.md ................................................................
//     "SKILL.md has no audit-table row carrying the PRD-004 §5 marker 'specReview'"
//   one byte appended to .pi/skills/harness-audit/rubric-template.md ......................................
//     ".pi/skills/harness-audit/rubric-template.md drifted from plugins/harness-audit/skills/harness-audit/rubric-template.md"
//   the "Tickets with blocking edges" row struck from SKILL.md ............................................
//     FIRST RUN: exit 0. The control DID NOT BITE: the Spec-axis row listed tickets by their `Blocked by:`
//     line, so 'Blocked by:' survived the struck criterion. Fixed twice: the Spec-axis command now lists
//     tickets with `find`, and a line counts for a marker only when it carries no other §5 marker. Re-run:
//     "SKILL.md has no audit-table row of its own carrying the PRD-004 §5 marker 'Blocked by:'"
//   the tickets Check: line struck from rubric-template.md (same first-run escape, same fix) ..............
//     "rubric-template.md has no Check: line of its own carrying the PRD-004 §5 marker 'Blocked by:'"
check('rubric-template and SKILL.md both carry the four PRD-004 §5 criteria, and the Pi copies match', () => {
  const dir = 'plugins/harness-audit/skills/harness-audit';
  const lines = (f) => read(`${dir}/${f}`).split('\n');
  const checks = lines('rubric-template.md').filter((l) => l.startsWith('Check:'));
  const rows = lines('SKILL.md').filter((l) => l.startsWith('|'));
  const markers = ['GLOSSARY-MAP.md', 'Blocked by:', 'specReview', 'workflow(ref'];
  // A line counts for a marker only when it carries no other §5 marker: a command shared with a sibling
  // criterion (the Spec-axis check once listed tickets by their `Blocked by:` line) would otherwise keep a
  // struck criterion alive.
  const own = (l, m) => l.includes(m) && markers.every((o) => o === m || !l.includes(o));
  for (const m of markers) {
    if (!checks.some((l) => own(l, m))) throw new Error(`rubric-template.md has no Check: line of its own carrying the PRD-004 §5 marker '${m}'`);
    if (!rows.some((l) => own(l, m))) throw new Error(`SKILL.md has no audit-table row of its own carrying the PRD-004 §5 marker '${m}'`);
  }
  for (const f of ['rubric-template.md', 'SKILL.md']) {
    if (read(`.pi/skills/harness-audit/${f}`) !== read(`${dir}/${f}`)) {
      throw new Error(`.pi/skills/harness-audit/${f} drifted from ${dir}/${f} — edit the plugin copy, then cp it over`);
    }
  }
  return `${markers.length} criteria in both files; Pi copies byte-identical`;
});

// F13 — the capability table is the authority on what the port destroys, and its whole purpose is that
// install.sh and README §Compatibility stop being two independent retellings of the same caveats. So
// every row has to reach the reader in both places: the README in prose, install.sh by printing the
// table rather than its own copy. A row added here with no README disclosure fails this gate.
//
// Negative controls (2026-08-09, each applied, observed, reverted — all exit 1):
//   the loop-gate paragraph struck from README §Compatibility .....................................
//     FIRST RUN: exit 0. The control DID NOT BITE. The marker was still satisfied by the matrix row
//     naming the same feature, so a README that had deleted the entire explanation still passed —
//     the identical trap the guardrail check above records falling into, repeated one check later by
//     someone who had just read that comment. The matrix rows are now stripped before matching, and
//     only then did it fire: "opencode: README §Compatibility never discloses the lost capability
//     'loop-gate'". Recorded because the check was decoration for the length of one edit, and nothing
//     but the control said so.
//   install.sh's `node "$PORTER" --capabilities` calls replaced with the old inline echo blocks .....
//     "install.sh no longer prints the capability table — its warnings are a second copy of it again"
//   HARNESS_CAPABILITIES.pi.lost emptied ..........................................................
//     "pi declares no lost capability — the table would pass vacuously"
check('README and install.sh both disclose every capability the port table destroys', () => {
  const port = require(path.join(ROOT, 'scripts/port-loops.js'));
  const t = read(COMPAT_DOC);
  if (!/## Compatibility across harnesses/.test(t)) throw new Error('README lost the compatibility matrix section');
  const compatFull = t.split('## Compatibility across harnesses')[1].split(/\n## /)[0];
  // The MATRIX ROWS ARE STRIPPED before matching, and that is the whole point of this check rather
  // than an optimisation. Its first version matched the section as a whole, and the negative control
  // for the newest row (delete the loop-gate paragraph) PASSED: the marker was still satisfied by the
  // table cell that names the same feature. A cell reading "⚠️ degraded" is a fact a reader skims past
  // without learning the consequence — the same lesson the guardrail check above records learning the
  // hard way, arriving one check later. So the disclosure must live in prose, where the loss is
  // explained, and a matrix row alone can no longer stand in for it.
  const compat = compatFull.split('\n').filter((l) => !l.trim().startsWith('|')).join('\n');

  const targets = Object.entries(port.HARNESS_CAPABILITIES);
  if (!targets.length) throw new Error('HARNESS_CAPABILITIES is empty — this check would pass vacuously');

  let rows = 0;
  for (const [target, cap] of targets) {
    if (!cap.lost || !cap.lost.length) throw new Error(`${target} declares no lost capability — the table would pass vacuously`);
    const report = port.capabilityReport(target);
    for (const lost of cap.lost) {
      rows += 1;
      if (!lost.readmeMarker || !lost.warning || !lost.warning.length) {
        throw new Error(`${target}/${lost.id} is missing its readmeMarker or its warning text`);
      }
      // Matched against the section a reader lands on from the install instructions, never the whole
      // file: a caveat three sections away is a caveat hidden from the person who needs it.
      if (!new RegExp(lost.readmeMarker, 'i').test(compat)) {
        throw new Error(`${target}: README §Compatibility never discloses the lost capability '${lost.id}'`);
      }
      if (!report.includes(lost.warning[0])) {
        throw new Error(`${target}: capabilityReport() drops the warning for '${lost.id}' — install-time silence on a real loss`);
      }
    }
  }

  const inst = read('install.sh');
  if (!/--capabilities/.test(inst)) {
    throw new Error('install.sh no longer prints the capability table — its warnings are a second copy of it again');
  }
  return `${rows} capability row(s) across ${targets.length} targets, disclosed in README + install.sh`;
});

// D25a is enforced on the LINE-UP (model-lineup.js exits 2 on a same-family reviewer/implementer) —
// but a validated line-up governs nothing until it reaches the agent files, and for a long time it did
// not: the stamper's role→file map knew only the plugin's own agents, so implementer.md and
// reviewer.md, the two files the whole rule exists for, were the two it skipped. In a real project both
// were found still carrying `model: opus`, which is the independence property failing silently with a
// green line-up sitting beside it. An agent with no `model:` line at all was skipped too — and that is
// the same failure wearing different clothes, because both roles then inherit the session's model.
//
// The other half of this check is destruction: `cp -R agents/.` overwrote a project's customized
// domain-critic.md — the exact file README §domain-critic tells you to write — inside the one command
// a user runs to pin their own models.
//
// Negative controls (2026-08-10, each applied, observed, reverted — all exit 1):
//   implementer.md|reviewer.md removed from the stamper's case arms .................................
//     "implementer.md has no model: line after --lineup — it inherits the session model, and so does
//      reviewer.md, which is the independence property collapsing in silence" — not the predicted
//      "kept model: sonnet": the fixture's implementer ships with no model: at all, which is the shape
//      the real project had, so an unmapped role and a dropped insert branch fail identically. Both
//      end in the same place and it is the place that matters: two roles on one model.
//   the cmp -s guard removed, `cp` restored to unconditional .......................................
//     "install.sh overwrote a customized domain-critic.md — the file README tells users to write"
//   the awk insert branch dropped (only `grep -q '^model:'` files stamped) ..........................
//     "implementer.md has no model: line after --lineup — it inherits the session model, and so does
//      reviewer.md, which is the independence property collapsing in silence"
check('install.sh --lineup stamps the project roles and never clobbers a customized agent', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-stamp-'));
  const agents = path.join(tmp, '.claude/agents');
  fs.mkdirSync(path.join(tmp, '.agents'), { recursive: true });
  fs.mkdirSync(agents, { recursive: true });

  // A project line-up so this check does not depend on whatever the machine's global file says.
  fs.writeFileSync(path.join(tmp, '.agents/model-lineup.json'), JSON.stringify({
    version: 1,
    defaults: {
      architect: { model: 'claude-fable-5' }, orchestrator: { model: 'claude-fable-5' },
      implementer: { model: 'claude-opus-5' }, reviewer: { model: 'claude-fable-5' },
      preflight: { model: 'claude-sonnet-5' }, scorer: { model: 'claude-fable-5' },
      critic: { model: 'claude-sonnet-5' }, judge: { model: 'claude-fable-5' },
    },
  }));

  const MARK = 'CUSTOM-DOMAIN-CONTRACT-DO-NOT-CLOBBER';
  const fm = (name, extra) => `---\nname: ${name}\ndescription: "fixture"\n${extra}---\n\nbody\n`;
  fs.writeFileSync(path.join(agents, 'domain-critic.md'), fm('domain-critic', 'model: sonnet\n').replace('body', MARK));
  fs.writeFileSync(path.join(agents, 'implementer.md'), fm('implementer', ''));      // no model: at all
  fs.writeFileSync(path.join(agents, 'reviewer.md'), fm('reviewer', 'model: opus\n')); // same family as implementer
  fs.writeFileSync(path.join(agents, 'no-frontmatter.md'), '# not an agent\nprose\n');

  const wfDir = path.join(tmp, 'harness-workflows');
  execFileSync('sh', [path.join(ROOT, 'install.sh'), '--target', 'claude', '--lineup',
    '--skip-graphify', '--yes'], { cwd: tmp, stdio: 'pipe', env: { ...process.env, HARNESS_WORKFLOWS_DIR: wfDir } });
  // The wrapper the skill writes calls the global loop by path; without the plugin, install.sh puts it there.
  if (!fs.existsSync(path.join(wfDir, 'develop-phase.js'))
    || read('plugins/harness-loops/workflows/develop-phase.js') !== fs.readFileSync(path.join(wfDir, 'develop-phase.js'), 'utf8')) {
    throw new Error('install.sh --target claude did not copy the global develop-phase loop where the wrapper calls it');
  }
  if (!fs.existsSync(path.join(wfDir, 'ui-check.js'))) throw new Error('install.sh --target claude did not copy ui-check.js where the uiCheck seat runs it');

  const modelOf = (f) => {
    const src = fs.readFileSync(path.join(agents, f), 'utf8');
    const block = /^---\n([\s\S]*?)\n---/.exec(src);
    return block ? (/^model:\s*(\S+)/m.exec(block[1]) || [])[1] : undefined;
  };

  if (!fs.readFileSync(path.join(agents, 'domain-critic.md'), 'utf8').includes(MARK)) {
    throw new Error('install.sh overwrote a customized domain-critic.md — the file README tells users to write');
  }

  const impl = modelOf('implementer.md');
  const rev = modelOf('reviewer.md');
  if (!impl) {
    throw new Error('implementer.md has no model: line after --lineup — it inherits the session model, and so does reviewer.md, which is the independence property collapsing in silence');
  }
  if (impl !== 'opus') throw new Error(`implementer.md kept model: ${impl} — the stamper skipped the role D25a is about`);
  if (!rev) throw new Error('reviewer.md lost its model: line');
  // The property, not the literal: whatever the line-up resolves to, these two may never be the same.
  const { familyOf } = require(path.join(ROOT, 'plugins/harness-audit/scripts/model-lineup.js'));
  const ALIAS = { fable: 'claude-fable-5', opus: 'claude-opus-5', sonnet: 'claude-sonnet-5', haiku: 'claude-haiku-4-5-20251001' };
  const famOf = (a) => familyOf({ model: ALIAS[a] || a });
  if (famOf(impl) === famOf(rev)) {
    throw new Error(`after --lineup, implementer (${impl}) and reviewer (${rev}) resolve to the same family ${famOf(impl)} — D25a passed on the line-up and failed on the files`);
  }
  if (modelOf('no-frontmatter.md') !== undefined) {
    throw new Error('a file with no frontmatter was stamped — Claude Code never registers it, so the model: line is decoration on prose');
  }

  fs.rmSync(tmp, { recursive: true, force: true });
  return `implementer=${impl} · reviewer=${rev} (${famOf(impl)} ≠ ${famOf(rev)}) · custom agent preserved · frontmatter-less file left alone`;
});

// ── TypeSafe Jev ──────────────────────────────────────────────────────────────────────────────────
// Every Jev path is off unless a key is present, and the tests must be true on a machine that has
// one: each child process below runs with HOME pointed at an empty dir and TYPESAFE_API_KEY removed,
// so a developer's real key is never what the gate measured. JEV_MOCK_FILE stands in for the API.
const jevEnv = (extra = {}) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'jev-home-'));
  const env = { ...process.env, HOME: home, ...extra };
  delete env.TYPESAFE_API_KEY;
  if (!('JEV_MOCK_FILE' in extra)) delete env.JEV_MOCK_FILE;
  return { env, home };
};
const jevMock = (name) => path.join(ROOT, 'scripts/fixtures/jev', name);
const runNode = (args, env, input) => {
  try {
    return { code: 0, out: execFileSync('node', args, { env, input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }), err: '' };
  } catch (e) { return { code: e.status, out: e.stdout || '', err: e.stderr || '' }; }
};

// Negative control (2026-09-22, applied, observed, reverted — exit 1):
//   readKey() stops honouring the `off` sentinel in secrets.env ....................................
//     "TYPESAFE_API_KEY=off in secrets.env did not pause the client"
check('jev client is a no-op without a key, reads the secrets file, and honours JEV_MOCK_FILE', () => {
  mustExist('plugins/harness-loops/scripts/jev.js');
  const script = path.join(ROOT, 'plugins/harness-loops/scripts/jev.js');
  execFileSync('node', ['--check', script], { stdio: 'pipe' });
  const probe = (env) => runNode(['-e', `
    const j = require(${JSON.stringify(script)});
    j.noul('x', 'y', { waits: [] }).then((p) => console.log('P', p), (e) => console.log('E', e.code || e.message));
  `], env);
  const off = probe(jevEnv().env);
  if (!/^E JEV_DISABLED/m.test(off.out)) throw new Error(`without a key the client answered: ${off.out.trim() || off.err.trim()}`);
  const { env, home } = jevEnv();
  fs.mkdirSync(path.join(home, '.agents'));
  fs.writeFileSync(path.join(home, '.agents', 'secrets.env'), 'TYPESAFE_API_KEY=off\n');
  if (!/^E JEV_DISABLED/m.test(probe(env).out)) throw new Error('TYPESAFE_API_KEY=off in secrets.env did not pause the client');
  const st = runNode(['-e', `console.log(JSON.stringify(require(${JSON.stringify(script)}).status()))`], { ...env, TYPESAFE_API_KEY: 'k' });
  if (!/"source":"env"/.test(st.out)) throw new Error(`env key not reported as source env: ${st.out}`);
  const mock = probe(jevEnv({ JEV_MOCK_FILE: jevMock('mock-noul.json') }).env);
  if (!/^P 0\.97/m.test(mock.out)) throw new Error(`mock did not answer 0.97: ${mock.out.trim() || mock.err.trim()}`);
  const fail = probe(jevEnv({ JEV_MOCK_FILE: jevMock('mock-fail.json') }).env);
  if (!/^E timeout/m.test(fail.out)) throw new Error(`mock-fail did not surface as a timeout: ${fail.out.trim()}`);
  return 'disabled without a key · `off` sentinel honoured · env > secrets · mock answers and fails on demand';
});

// The dedupe replaces a sentence addressed to the chair with arithmetic. The controls that matter:
// a blocker at p=0.90 is NEW (its bar is 0.95), a minor at 0.91 is carried, an exact restatement is
// carried without any request, a different file is never paired, and without a key the output
// says exact-only and counts what is left for the chair — never silently new, never silently gone.
//
// Negative control (2026-09-22, applied, observed, reverted — exit 1):
//   DEDUPE_BLOCKER_THRESHOLD lowered to 0.85 ........................................................
//     "mock NEW line wrong — a blocker at p=0.90 must stay new" — and the eval check went red with it,
//     because the eval reads the same constant instead of keeping its own copy.
check('loop-gate dedupe counts NEW arithmetically, never hides a blocker, and degrades to exact-only', () => {
  const script = path.join(ROOT, 'plugins/harness-loops/scripts/loop-gate.js');
  const prev = path.join(ROOT, 'scripts/fixtures/findings/dedupe-prev.json');
  const cur = path.join(ROOT, 'scripts/fixtures/findings/dedupe-current.json');
  const off = runNode([script, 'dedupe', prev, cur], jevEnv().env);
  if (off.code !== 0) throw new Error(`no-key run exited ${off.code}: ${off.err.trim()}`);
  if (!/^DEDUPE: exact-only \(no TYPESAFE_API_KEY\)/m.test(off.out)) throw new Error(`no-key run did not announce exact-only: ${off.out}`);
  if (!/^NEW: blocker 1 major 2 minor 1/m.test(off.out)) throw new Error(`no-key NEW line wrong: ${off.out}`);
  if (!/^UNJUDGED: 2 pair/m.test(off.out)) throw new Error('no-key run did not count the pairs left for the chair');

  const out = path.join(jevEnv().home, 'dedupe.json');
  const on = runNode([script, 'dedupe', prev, cur, '--out', out], jevEnv({ JEV_MOCK_FILE: jevMock('mock-dedupe.json') }).env);
  if (on.code !== 0) throw new Error(`mock run exited ${on.code}: ${on.err.trim()}`);
  if (!/^DEDUPE: jev \(2 pair\(s\), 1 request/m.test(on.out)) throw new Error(`mock run header wrong: ${on.out}`);
  if (!/^NEW: blocker 1 major 2 minor 0/m.test(on.out)) throw new Error(`mock NEW line wrong — a blocker at p=0.90 must stay new: ${on.out}`);
  if (!/^CARRIED: blocker 0 major 1 minor 1/m.test(on.out)) throw new Error(`mock CARRIED line wrong: ${on.out}`);
  if (!/R2-F1 major restates R1-F1 \(p=1\.00, exact\)/.test(on.out)) throw new Error('the exact restatement is not printed under CARRIED');
  const report = JSON.parse(fs.readFileSync(out, 'utf8'));
  const byId = Object.fromEntries(report.findings.map((f) => [f.id, f]));
  if (byId['R2-F3'].new !== true || byId['R2-F3'].p !== 0.9) throw new Error('blocker R2-F3 at p=0.90 was deduped — the blocker bar is 0.95');
  if (byId['R2-F2'].new !== false || byId['R2-F2'].restates !== 'R1-F1') throw new Error('minor R2-F2 at p=0.91 was not carried');
  if (byId['R2-F4'].via !== 'no-candidate') throw new Error('a different file was paired');

  const broken = runNode([script, 'dedupe', prev, cur], jevEnv({ JEV_MOCK_FILE: jevMock('mock-fail.json') }).env);
  if (broken.code !== 0 || !/^DEDUPE: exact-only \(jev unavailable: timeout/m.test(broken.out)) throw new Error(`API failure did not degrade to exact-only with its reason: ${broken.out} ${broken.err}`);
  const bad = runNode([script, 'dedupe', prev, path.join(ROOT, 'scripts/fixtures/findings/valid-findings.json')], jevEnv().env);
  if (bad.code !== 2 || !/missing "id"/.test(bad.err)) throw new Error('an un-aggregated findings array (no id/critic) was accepted — dedupe runs after the chair assigns ids');
  return 'exact-only without a key · blocker at 0.90 stays new · minor at 0.91 carried · API failure announced · un-aggregated input refused (exit 2)';
});

// Negative control (2026-09-22, applied, observed, reverted — exit 1):
//   the router's race timer lifted from BUDGET_MS to 5000 ..........................................
//     "a slow API held the prompt for 4040ms — the budget is 1500"
check('prompt-router emits one advisory UserPromptSubmit context under budget and never decides', () => {
  const script = path.join(ROOT, 'plugins/harness-loops/scripts/hooks/prompt-router.js');
  mustExist('plugins/harness-loops/scripts/hooks/prompt-router.js');
  execFileSync('node', ['--check', script], { stdio: 'pipe' });
  const fx = (name) => read(path.join('scripts/fixtures/hooks', name));
  const withSkill = (extra) => {
    const e = jevEnv(extra);
    fs.mkdirSync(path.join(e.home, '.claude', 'skills', 'harness-audit'), { recursive: true });
    fs.writeFileSync(path.join(e.home, '.claude', 'skills', 'harness-audit', 'SKILL.md'), '---\nname: harness-audit\ndescription: audit a harness\n---\n');
    fs.mkdirSync(path.join(e.home, '.claude', 'skills', 'harness-audit:harness-audit'), { recursive: true });
    fs.writeFileSync(path.join(e.home, '.claude', 'skills', 'harness-audit:harness-audit', 'SKILL.md'), '---\nname: x\ndescription: audit a harness\n---\n');
    return { ...e.env, PROMPT_ROUTER_DIR: path.join(e.home, 'router-cache') };
  };
  if (runNode([script], jevEnv().env, fx('user-prompt-submit-jev.json')).out !== '') throw new Error('the router spoke without a key');
  const mockEnv = withSkill({ JEV_MOCK_FILE: jevMock('mock-router.json') });
  if (runNode([script], mockEnv, fx('user-prompt-submit-slash.json')).out !== '') throw new Error('the router spoke on a slash command — the human already chose');
  if (runNode([script], mockEnv, fx('other-event.json')).out !== '') throw new Error('a non-UserPromptSubmit payload produced output');
  const r = runNode([script], mockEnv, fx('user-prompt-submit-jev.json'));
  let o;
  try { o = JSON.parse(r.out); } catch { throw new Error(`stdout is not JSON: ${r.out.slice(0, 80)} ${r.err.slice(0, 120)}`); }
  const h = o.hookSpecificOutput;
  if (!h || h.hookEventName !== 'UserPromptSubmit') throw new Error('hookEventName is not UserPromptSubmit');
  if (!/likely skill `harness-audit:harness-audit` \(p=0\.71\)/.test(h.additionalContext)) throw new Error(`skill suggestion missing: ${h.additionalContext}`);
  if (!/subagent tier sonnet \(p=0\.62\)/.test(h.additionalContext)) throw new Error(`tier suggestion missing: ${h.additionalContext}`);
  for (const k of Object.keys(o)) if (k !== 'hookSpecificOutput') throw new Error(`unknown top-level key ${k}`);
  if ('decision' in o || 'permissionDecision' in h) throw new Error('the router decided — it is advisory only');
  const t0 = Date.now();
  const slow = runNode([script], withSkill({ JEV_MOCK_FILE: jevMock('mock-slow.json') }), fx('user-prompt-submit-jev.json'));
  const ms = Date.now() - t0;
  if (slow.code !== 0 || slow.out !== '') throw new Error(`a slow API produced output or a non-zero exit: ${slow.out}`);
  if (ms > 2500) throw new Error(`a slow API held the prompt for ${ms}ms — the budget is 1500`);
  return `silent without key / on slash / on other events · skill + tier suggested from mock · slow API dropped in ${ms}ms · never decides`;
});

// skill-inventory read only the line of the `description:` key, so a YAML block scalar came back as its
// indicator: 26 of the 102 skills on the author's machine reached the router described as ">-" or ">"
// (docs/harness-dev/loop-runs/2026-10-10-jev-router-before-fix.skills.json). Both shipped copies are run.
//
// Negative control (2026-10-10, applied, observed, reverted — exit 1):
//   frontmatterDescription() returns the key's own line, block scalar or not ...........................
//     "plugins/harness-guards/scripts/skill-inventory.js: folded (>) read as ">" — the text is on the indented lines below the key"
// PRD-005 — the confirmed mission router. The decisions are pure (mission-router.js) so every route
// and every fail-open gate is pinned by fixtures without a TUI, a lineup file or a TypeSafe key. The
// extension is thin on purpose; the seams the consent model depends on are pinned textually here:
// a loop dispatch goes through the `input` handler's `handled` ONLY after
// `pi.sendUserMessage(..., { expandPromptTemplates: true })`, so the original submission is consumed
// and never paid for twice, and `/mission` is the session switch.
check('mission-router routes every mission shape, fails open on every bypass, and the Pi extension dispatches loops with `handled` only after sendUserMessage', () => {
  const script = path.join(ROOT, 'plugins/harness-loops/scripts/mission-router.js');
  mustExist('plugins/harness-loops/scripts/mission-router.js');
  mustExist('scripts/fixtures/mission/decisions.json');
  execFileSync('node', ['--check', script], { stdio: 'pipe' });
  const r = runNode([script, 'decide'], jevEnv().env, read('scripts/fixtures/mission/decisions.json'));
  if (r.code !== 0) throw new Error(`mission-router fixtures failed:\n${r.out}${r.err}`);
  const cases = JSON.parse(read('scripts/fixtures/mission/decisions.json'));
  if (cases.length < 18) throw new Error(`only ${cases.length} mission-router fixtures — the route/bypass matrix is not covered`);
  if (!/\d+\/\d+ mission-router cases passed/.test(r.out)) throw new Error(`no fixture summary in: ${r.out.slice(-200)}`);

  const ext = 'plugins/harness-loops/pi/jev-router.ts';
  mustExist(ext);
  const src = read(ext);
  for (const seam of ['mission-router.js', 'expandPromptTemplates', 'sendUserMessage', '"handled"', 'registerCommand("mission"', 'ui.select', 'ui.confirm']) {
    if (!src.includes(seam)) throw new Error(`${ext} never uses ${seam} — a seam the consent model (D2/D3) depends on is missing`);
  }
  // No silent switch: every setModel call site must sit after a dialog result — pinned as the
  // confirmation word inside the same handler region, not as a vibe.
  if (!/confirm[\s\S]{0,600}setModel|select[\s\S]{0,600}setModel/.test(src)) throw new Error(`${ext} sets a model outside any dialog — a silent switch is possible`);
  return `${cases.length} fixtures (6 routes · declines via fail-open · low confidence · explicit bypass · blocked provider · restore · consumesPrompt) · extension seams present`;
});

check('skill-inventory reads a folded (>, >-) and a literal (|) description, not the indicator', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-inv-'));
  const cases = {
    folded: ['>', 'description: >\n  Rewrites a draft so it reads\n  as a person wrote it.\nname: folded', 'Rewrites a draft so it reads as a person wrote it.'],
    'folded-strip': ['>-', 'name: folded-strip\ndescription: >-\n  Folded, stripped.\n\n  Second paragraph.\nmetadata:\n  a: 1', 'Folded, stripped. Second paragraph.'],
    literal: ['|', 'description: |\n  Line one.\n  Line two.\nname: literal', 'Line one. Line two.'],
    plain: ['plain', 'name: plain\ndescription: A plain one-liner', 'A plain one-liner'],
    quoted: ['quoted', 'description: "Quoted, with: a colon"\nname: quoted', 'Quoted, with: a colon'],
  };
  try {
    for (const [name, [, fm]] of Object.entries(cases)) {
      fs.mkdirSync(path.join(repo, '.claude', 'skills', name), { recursive: true });
      fs.writeFileSync(path.join(repo, '.claude', 'skills', name, 'SKILL.md'), `---\n${fm}\n---\n# ${name}\n`);
    }
    for (const p of ['harness-guards', 'harness-loops']) {
      const rel = `plugins/${p}/scripts/skill-inventory.js`;
      delete require.cache[path.join(ROOT, rel)];
      const { skills } = require(path.join(ROOT, rel)).inventorySkills(repo, { warn: () => {} });
      for (const [name, [shape, , want]] of Object.entries(cases)) {
        const got = (skills.find((s) => s.source === 'project' && s.name === name) || {}).description;
        if (got !== want) throw new Error(`${rel}: ${name} (${shape}) read as ${JSON.stringify(got)} — the text is on the indented lines below the key`);
      }
    }
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
  return 'both copies: > · >- · | · plain · quoted each read as their text, and a following key ends the block';
});

check('jev-nudge fires once a day and only while Jev is off; jev-setup reports status by exit code', () => {
  const nudge = path.join(ROOT, 'plugins/harness-loops/scripts/hooks/jev-nudge.js');
  const setup = path.join(ROOT, 'plugins/harness-loops/scripts/jev-setup.js');
  for (const f of ['plugins/harness-loops/scripts/hooks/jev-nudge.js', 'plugins/harness-loops/scripts/jev-setup.js', 'plugins/harness-loops/bin/jev-setup']) mustExist(f);
  execFileSync('node', ['--check', nudge], { stdio: 'pipe' });
  execFileSync('node', ['--check', setup], { stdio: 'pipe' });
  const start = read('scripts/fixtures/hooks/session-start.json');
  const e = jevEnv();
  const env = { ...e.env, JEV_NUDGE_DIR: path.join(e.home, 'nudge') };
  const first = runNode([nudge], env, start);
  let o;
  try { o = JSON.parse(first.out); } catch { throw new Error(`first start did not nudge: ${first.out.slice(0, 80)}`); }
  if (o.hookSpecificOutput.hookEventName !== 'SessionStart' || !/bin\/jev-setup/.test(o.hookSpecificOutput.additionalContext)) throw new Error('the nudge does not name bin/jev-setup');
  if (runNode([nudge], env, start).out !== '') throw new Error('the nudge fired twice in one day');
  if (runNode([nudge], { ...env, TYPESAFE_API_KEY: 'k', JEV_NUDGE_DIR: path.join(e.home, 'nudge2') }, start).out !== '') throw new Error('the nudge fired with a key present');
  if (runNode([nudge], env, read('scripts/fixtures/hooks/other-event.json')).out !== '') throw new Error('a non-SessionStart payload produced output');
  if (runNode([setup, '--status'], e.env).code !== 3) throw new Error('jev-setup --status without a key must exit 3');
  if (runNode([setup, '--status'], { ...e.env, TYPESAFE_API_KEY: 'k' }).code !== 0) throw new Error('jev-setup --status with a key must exit 0');
  const h = JSON.parse(read(`${LOOPS}/hooks/hooks.json`)).hooks;
  if (!JSON.stringify(h.SessionStart || []).includes('jev-nudge.js')) throw new Error('hooks.json does not install jev-nudge on SessionStart');
  if (!JSON.stringify(h.UserPromptSubmit || []).includes('prompt-router.js')) throw new Error('hooks.json does not install prompt-router on UserPromptSubmit');
  const inst = read('install.sh');
  if (!/--skip-jev/.test(inst) || !/jev-setup\.js" --status/.test(inst)) throw new Error('install.sh never asks about a Jev key (or cannot be told not to)');
  if (!/"\$ASSUME_YES" -eq 0 \] && \[ -t 0 \]/.test(inst)) throw new Error('install.sh may ask for a Jev key non-interactively or under --yes — consent is never a CI default');
  return 'nudge once/day · silent with a key · setup exit 3/0 · both hooks wired · install.sh asks only on a TTY';
});

check('the panel loops route round-2 dedupe through loop-gate and degrade honestly', () => {
  for (const cmd of ['orchestrate', 'review-loop']) {
    const src = read(commandPath(cmd));
    if (!/loop-gate\.js" dedupe/.test(src)) throw new Error(`${cmd} never runs loop-gate.js dedupe — "new vs restated" is back in the chair's hands`);
    if (!/`NEW:`/.test(src) || !/exact-only/.test(src) || !/UNJUDGED/.test(src)) throw new Error(`${cmd} does not tell the chair how to read DEDUPE/NEW/UNJUDGED`);
    if (/Judge by meaning, not by string equality\./.test(src)) throw new Error(`${cmd} still asks the chair to judge restatements by meaning as the primary path`);
  }
  const pi = read('scripts/port-loops.js');
  if (!/loop-gate\.js" dedupe/.test(pi)) throw new Error('port-loops.js has no Pi substitution for the dedupe block — the ported command would call a script Pi never installs');
  return 'orchestrate + review-loop call dedupe from round 2, read NEW:, disclose exact-only · Pi port degrades it to a hand-check';
});

check('README discloses Jev: the env var, the endpoint, what leaves the machine, and the off-by-default guarantee', () => {
  const t = read(LOOPS_README);
  for (const must of ['TYPESAFE_API_KEY', 'api.typesafe.ai', 'bin/jev-setup', 'exact-only', 'prompt-router', 'jev-nudge']) {
    if (!t.includes(must)) throw new Error(`README never mentions ${must}`);
  }
  if (!/## Jev/.test(t)) throw new Error('README has no §Jev');
  const sec = t.split(/^## Jev/m)[1].split(/^## /m)[0];
  if (!/transcript/i.test(sec) || !/never/i.test(sec)) throw new Error('§Jev does not say transcripts never leave the machine');
  if (!/United States|US-hosted|hosted in the US/.test(sec) || !/SCC/.test(sec)) throw new Error('§Jev does not state where the data goes and under which transfer clauses');
  // The operator reads the tier criterion in the README; Jev reads it in jev.js. One wording, or the
  // README describes a router that is not the one running.
  for (const [tier, criterion] of Object.entries(require(path.join(ROOT, 'plugins/harness-loops/scripts/jev.js')).TIERS)) {
    if (!sec.includes(`**${tier}** — ${criterion}`)) throw new Error(`§Jev does not print the ${tier} criterion exactly as jev.js TIERS has it`);
  }
  if (!/routeByJev/.test(sec) || !/jev_router_eval\.js/.test(sec)) throw new Error('§Jev does not say what routeByJev sends or what the router eval measured');
  return '§Jev present · env var, endpoint, setup command, degradation mode, both hooks, data flow and residency disclosed · tier criterion matches jev.js';
});

// The only check here that touches the network, and it is opt-in twice: a key AND JEV_LIVE=1.
check('jev live smoke — one noul round trip to api.typesafe.ai', () => {
  const script = path.join(ROOT, 'plugins/harness-loops/scripts/jev.js');
  if (process.env.JEV_LIVE !== '1') skip('set JEV_LIVE=1 (and a TYPESAFE_API_KEY) to run the live round trip');
  if (!require(script).isEnabled()) skip('no TYPESAFE_API_KEY — nothing to ping');
  const r = runNode([path.join(ROOT, 'plugins/harness-loops/scripts/jev-setup.js'), '--ping'], process.env);
  if (r.code !== 0 || !/^OK/.test(r.out)) throw new Error(`ping failed: ${r.out.trim()} ${r.err.trim()}`);
  return r.out.trim();
});

const DEVELOP_PHASE = 'plugins/harness-loops/workflows/develop-phase.js';

// The develop-phase loop is code every project runs (through its wrapper), so a bug in it ships to
// every repo the audit touches. Two lived there: the reviewer's verdict was `includes('APPROVED')`,
// and the preflight's was `includes('pass') || includes('exit:0')` over a seat's prose — which reads
// "3 passed, 2 failed", "bypass", and a SKIP followed by the gate's closing PASS banner as green.
// This check runs the template itself with stub seats, so it asserts behaviour, not spelling.
//
// Negative controls (2026-09-22, each applied, observed, reverted — all exit 1):
//   reviewer verdict back to includes('APPROVED') .................................................
//     "'not APPROVED' in a [FAIL] line approved the change — the verdict is the last line, whole"
//   preflightPassed = exitCode === 0 (skipped ignored) .............................................
//     "exit 0 with a SKIP passed — a skipped check is not a passed one"
//   Pi mirror only, back to a substring test on the log ............................................
//     "a clean exit 0 did not pass" — predicted the SKIP message; it failed one case earlier, because a
//     clean gate whose log never says the word is red to a substring test too. The mirror is checked.
check('develop-phase loop decides from the verdict line and the exit code, and a SKIP is not a PASS', () => {
  const harness = `
    const fs = require('fs');
    const src = fs.readFileSync(process.argv[1], 'utf8').replace(/^export /m, '');
    const AsyncFn = Object.getPrototypeOf(async function () {}).constructor;
    const run = (review, pf) => new AsyncFn('args', 'agent', 'log', 'phase', src)(
      { maxIter: 1 },
      async (_p, o) => (o.label === 'preflight' ? pf : String(o.label).startsWith('review') ? review : String(o.label).startsWith('spec') ? '[PASS] spec — x\\nAPPROVED' : 'impl'),
      () => {}, () => {});
    const pf = (exitCode, skipped = [], tail = '') => ({ exitCode, skipped, failedCheck: exitCode ? 'test' : null, tail });
    (async () => {
      const out = {};
      out.pass = await run('[PASS] a — x\\nAPPROVED', pf(0));
      out.skip = await run('[PASS] a — x\\n**APPROVED**', pf(0, ['SKIP: token absent'], 'SKIP: token absent\\nPASS'));
      out.fail = await run('[PASS] a — x\\nAPPROVED', pf(1, [], 'Tests: 3 passed, 2 failed'));
      out.prose = await run('[FAIL] b — not APPROVED yet\\nREJECTED', pf(0));
      out.notes = await run('[PASS] a — x\\nAPROBADO\\n\\n### Notas (no bloqueantes)\\n- doc drift\\nNUEVO_CRITERIO: y', pf(0));
      out.notesNo = await run('[FAIL] a — x\\nREJECTED\\n\\n### Notes\\n- the fix is small, then APPROVED', pf(0));
      console.log(JSON.stringify(Object.fromEntries(Object.entries(out).map(([k, r]) => [k, [r.approved, r.preflightPassed, r.handoff.status]]))));
    })().catch((e) => console.log('THREW ' + e.message));
  `;
  const seen = [];
  for (const rel of [DEVELOP_PHASE]) {
    const out = execFileSync('node', ['-e', harness, path.join(ROOT, rel)], { encoding: 'utf8' }).trim();
    if (out.startsWith('THREW')) throw new Error(`${rel}: the develop-phase loop throws when run — ${out.slice(6)}`);
    const r = JSON.parse(out);
    const want = { pass: [true, true, 'complete'], skip: [true, false, 'continue'], fail: [true, false, 'continue'], prose: [false, true, 'blocked'], notes: [true, true, 'complete'], notesNo: [false, true, 'blocked'] };
    for (const [k, v] of Object.entries(want)) {
      if (JSON.stringify(r[k]) !== JSON.stringify(v)) {
        const why = { pass: 'a clean exit 0 did not pass', skip: 'exit 0 with a SKIP passed — a skipped check is not a passed one', fail: "exit 1 with '3 passed' in the log passed — the verdict is the exit code, not a word in the output", prose: "'not APPROVED' in a [FAIL] line approved the change — the verdict is the last line, whole", notes: 'notes after APROBADO hid the verdict — the verdict is the last verdict line, not the last line', notesNo: "a note ending in 'APPROVED' after REJECTED approved the change — only a whole verdict line counts" }[k];
        throw new Error(`${rel}: ${why} (got ${JSON.stringify(r[k])})`);
      }
    }
    seen.push('global loop');
  }
  return `${seen.join(' + ')}: pass → complete · SKIP → continue · exit 1 → continue · "not APPROVED" → blocked`;
});

// Two ways a ticket used to stop that had nothing to do with its code (36 blocked tickets in the waves runs of
// 2026-10-10 → 11-26: 11 on a red or skipped preflight, 6 on an implementer seat that died). A preflight that fails
// after the reviews approve now goes back to the implementer with its output, inside maxIter; a dead implementer is
// retried once and told to look at what the first attempt left.
//
// Negative controls (2026-11-26, each applied to develop-phase.js, observed, reverted — all exit 1):
//   the send-back condition made `false && …` ........ "a failed preflight was not sent back to the implementer with its output, or the fix was not reviewed again" (got [1,"continue",false,false,1,1])
//   the retry's `if (!lastImpl)` made `if (false)` .... "a dead implementer was not retried once, …" (got ["blocked","impl:iter1",false])
//   `iteration < maxIter` dropped from the condition .. "the last round's red preflight was hidden, or the loop went past maxIter" (got ["blocked",false,false,2,false])
//   the preflight branch of correctionCtx removed ..... "a failed preflight was not sent back …" (got [2,"complete",false,false,2,2])
check('develop-phase loop: a failed preflight goes back to the implementer, a dead implementer is retried once', () => {
  const harness = `
    const fs = require('fs');
    const src = fs.readFileSync(process.argv[1], 'utf8').replace(/^export /m, '');
    const AsyncFn = Object.getPrototypeOf(async function () {}).constructor;
    const pf = (exitCode) => ({ exitCode, skipped: [], failedCheck: exitCode ? 'typecheck' : null, tail: exitCode ? 'TS2304: cannot find name x' : 'ok' });
    const run = async (args, script) => {
      const calls = []; const n = {};
      const out = await new AsyncFn('args', 'agent', 'log', 'phase', src)({ preparer: false, specReview: false, ...args },
        async (p, o) => { const l = String(o.label); const k = l.split(':')[0]; n[k] = (n[k] || 0) + 1; calls.push({ l, p }); return script(l, k, n[k]); },
        () => {}, () => {});
      return { out, calls, impl: calls.filter((c) => c.l.startsWith('impl')) };
    };
    const ok = (l, k) => (k === 'preflight' ? pf(0) : k === 'review' ? '[PASS] a — x\\nAPPROVED' : k === 'commit' ? { committed: true, hash: 'c1', message: 'm', note: '' } : 'impl');
    (async () => {
      const back = await run({}, (l, k, i) => (k === 'preflight' ? pf(i === 1 ? 1 : 0) : ok(l, k)));
      const stuck = await run({ maxIter: 2 }, (l, k) => (k === 'preflight' ? pf(1) : ok(l, k)));
      const dead = await run({}, (l, k, i) => (k === 'impl' && i === 1 ? null : ok(l, k)));
      const deadTwice = await run({}, (l, k) => (k === 'impl' ? null : ok(l, k)));
      const skip = await run({}, (l, k) => (k === 'preflight' ? { exitCode: 0, skipped: ['SKIP: no key'], failedCheck: null, tail: '' } : ok(l, k)));
      console.log(JSON.stringify({
        back: [back.impl.length, back.out.handoff.status, /preflight then FAILED at: typecheck/.test(back.impl[1]?.p || ''), /TS2304/.test(back.impl[1]?.p || ''), back.calls.filter((c) => c.l.startsWith('review')).length, back.out.iterations],
        stuck: [stuck.out.handoff.status, stuck.out.approved, stuck.out.preflightPassed, stuck.impl.length, /Preflight failed/.test(stuck.out.nextStep)],
        dead: [dead.out.handoff.status, dead.impl.map((c) => c.l).join(' '), /died before reporting/.test(dead.impl[1]?.p || '')],
        deadTwice: [deadTwice.out.handoff.status, deadTwice.impl.length, /returned nothing/.test(deadTwice.out.handoff.summary)],
        skip: [skip.impl.length, skip.out.handoff.status],
      }));
    })().catch((e) => console.log('THREW ' + e.stack));
  `;
  const out = execFileSync('node', ['-e', harness, path.join(ROOT, DEVELOP_PHASE)], { encoding: 'utf8' }).trim();
  if (out.startsWith('THREW')) throw new Error(`the develop-phase loop throws when run — ${out.slice(6)}`);
  const r = JSON.parse(out);
  const want = {
    back: [[2, 'complete', true, true, 2, 2], 'a failed preflight was not sent back to the implementer with its output, or the fix was not reviewed again'],
    stuck: [['continue', true, false, 2, true], "the last round's red preflight was hidden, or the loop went past maxIter"],
    dead: [['complete', 'impl:iter1 impl:iter1:retry', true], 'a dead implementer was not retried once, or the retry was not told to look at what the first attempt left'],
    deadTwice: [['blocked', 2, true], 'an implementer that dies twice did not stop the run'],
    skip: [[1, 'continue'], 'a skipped check was sent back to the implementer, who cannot supply a key'],
  };
  for (const [k, [v, why]] of Object.entries(want)) {
    if (JSON.stringify(r[k]) !== JSON.stringify(v)) throw new Error(`${why} (got ${JSON.stringify(r[k])})`);
  }
  return 'red preflight → implementer with the output → reviewed again · bounded by maxIter · dead implementer → one retry · SKIP not sent back';
});

// The template also carries the seats around the loop: a scout and an analyst before the implementer, and a
// reviewer that may be another vendor's model reached through scripts/external-review.sh. Each is a way for
// the gate to go quiet wrong: a blocker that the implementer ignores, a reviewer that shares the
// implementer's family, an external review whose verdict is never read, or a dead seat that hangs the run.
// The check runs the template with stub seats and asserts what each case actually did.
//
// Negative controls (2026-09-26, each applied to the skill template, observed, reverted — all exit 1):
//   the familyOf() guard commented out ...............................................................
//     "a reviewer of the implementer's own family ran — D25a is enforced at run time, no seat may start"
//   the analyst's `BLOCKER:` prefix compared against `BLOCKED:` .......................................
//     "the implementer ran after the analyst reported a blocker — it must stop before any implementer token"
check('develop-phase loop: a blocker stops before the implementer, a same-family reviewer is refused, an external verdict is read, a dead seat degrades', () => {
  const harness = (mdPath) => {
    const fs = require('fs');
    const src = fs.readFileSync(mdPath, 'utf8').replace(/^export /m, '');
    const AsyncFn = Object.getPrototypeOf(async function () {}).constructor;
    const pf = { exitCode: 0, skipped: [], failedCheck: null, tail: '' };
    const run = async (args, seat) => {
      const calls = [];
      const agent = async (prompt, o) => { calls.push({ label: String(o.label), model: o.model, prompt }); return seat(String(o.label)); };
      const out = await new AsyncFn('args', 'agent', 'log', 'phase', src)(args, agent, () => {}, () => {});
      return { status: out.handoff.status, approved: out.approved, calls };
    };
    const ok = (l) => (l === 'preflight' ? pf : l.startsWith('review') ? '[PASS] a — x\nAPPROVED' : l.startsWith('spec') ? '[PASS] s — x\nAPPROVED' : l === 'scout' ? 'BRIEF-TEXT' : l === 'analyst' ? 'PLAN-TEXT' : 'impl');
    const ext = (verdict) => (l) => (l.startsWith('review') ? { output: verdict } : ok(l));
    const EXT = 'openrouter/acme/model-x';
    const labels = (r) => r.calls.map((c) => c.label);
    (async () => {
      const blocker = await run({ maxIter: 1 }, (l) => (l === 'analyst' ? 'BLOCKER: which tenant?' : ok(l)));
      const family = await run({ maxIter: 1, reviewerModel: 'opus' }, ok);
      const familyExt = await run({ maxIter: 1, reviewerModel: 'openrouter/anthropic/claude-opus-5.5' }, ok);
      const yes = await run({ maxIter: 1, reviewerModel: EXT }, ext('[PASS] a — x\nAPPROVED'));
      const no = await run({ maxIter: 1, reviewerModel: EXT }, ext('[FAIL] a — x\nREJECTED'));
      const deadScout = await run({ maxIter: 1 }, (l) => (l === 'scout' ? null : ok(l)));
      const deadReviewer = await run({ maxIter: 1 }, (l) => (l.startsWith('review') ? null : ok(l)));
      const plain = await run({ maxIter: 1, preparer: false }, ok);
      console.log(JSON.stringify({
        blocker: [blocker.status, labels(blocker).some((l) => l.startsWith('impl'))],
        family: [family.status, family.calls.length, familyExt.status, familyExt.calls.length],
        external: [yes.approved, yes.calls.find((c) => c.label.startsWith('review')).prompt.includes(`scripts/external-review.sh ${EXT}`), no.approved, no.status],
        deadScout: [deadScout.approved, deadScout.calls.find((c) => c.label.startsWith('impl')).prompt.includes('BRIEF:')],
        deadReviewer: deadReviewer.status,
        plain: labels(plain).filter((l) => l === 'scout' || l === 'analyst').length,
      }));
    })().catch((e) => console.log('THREW ' + e.message));
  };
  const seen = [];
  for (const rel of [DEVELOP_PHASE]) {
    const out = execFileSync('node', ['-e', `(${harness})(process.argv[1])`, path.join(ROOT, rel)], { encoding: 'utf8' }).trim();
    if (out.startsWith('THREW')) throw new Error(`${rel}: the develop-phase loop throws when run — ${out.slice(6)}`);
    const r = JSON.parse(out);
    const want = {
      blocker: [['blocked', false], 'the implementer ran after the analyst reported a blocker — it must stop before any implementer token'],
      family: [['blocked', 0, 'blocked', 0], "a reviewer of the implementer's own family ran — D25a is enforced at run time, no seat may start"],
      external: [[true, true, false, 'blocked'], "an external reviewer's verdict was not read from its output, or the bridge was not called with the model id"],
      deadScout: [[true, false], 'a dead scout changed the run — it must continue and the implementer must not receive a brief that does not exist'],
      deadReviewer: ['blocked', 'a dead reviewer seat did not end in a blocked handoff'],
      plain: [0, 'preparer: false still ran the scout or the analyst'],
    };
    for (const [k, [v, why]] of Object.entries(want)) {
      if (JSON.stringify(r[k]) !== JSON.stringify(v)) throw new Error(`${rel}: ${why} (got ${JSON.stringify(r[k])})`);
    }
    seen.push('global loop');
  }
  return `${seen.join(' + ')}: blocker → stop before implementer · same family → refused before any seat · external verdict read · dead scout degrades · dead reviewer → blocked · preparer:false skips both`;
});

// The first live run of the global loop (2026-10-11, notion-impac-pilotage, ticket PRD-008/01) went wrong in a
// way no stub had shown: a seat sees the parent conversation. The review relay seat obeyed the human's last chat
// message ("make the commit"), committed before the review with the harness's Co-Authored-By line, and the reviewer
// then judged an empty diff; another round, the relay refused to send code to the bridge and returned REJECTED with
// no [FAIL] line, and the loop spun its five rounds with nothing for the implementer to fix.
//
// Negative controls (2026-10-11, each applied, observed, reverted — all exit 1):
//   SEAT_RULES dropped from the review relay prompt ...................................................
//     "a seat's prompt does not open with the isolation rules — it may obey the chat instead of the loop"
//   the no-[FAIL] stop commented out ..................................................................
//     "a rejection without a [FAIL] line looped — it must stop after one round, there is nothing to fix"
//   the BRIDGE NOT RUN stop commented out ...........................................................
//     "a bridge that did not run was looped on — it must stop and say the bridge did not run"
check('develop-phase loop: every seat is told its prompt is its only instruction, only the commit seat commits, a review without a [FAIL] line or a bridge that did not run stops the loop', () => {
  const harness = (file) => {
    const fs = require('fs');
    const src = fs.readFileSync(file, 'utf8').replace(/^export /m, '');
    const AsyncFn = Object.getPrototypeOf(async function () {}).constructor;
    const pf = { exitCode: 0, skipped: [], failedCheck: null, tail: '' };
    const run = async (args, review) => {
      const calls = [];
      const agent = async (prompt, o) => {
        const l = String(o.label); calls.push({ label: l, prompt });
        if (l === 'preflight') return pf;
        if (l === 'commit') return { committed: true, hash: 'abc1234', message: 'feat: x', note: 'a.ts' };
        if (l.startsWith('review')) return review(l);
        if (l.startsWith('spec')) return '[PASS] s — x\nAPPROVED';
        return l === 'scout' ? 'BRIEF' : l === 'analyst' ? 'PLAN' : 'impl';
      };
      const out = await new AsyncFn('args', 'agent', 'log', 'phase', src)(args, agent, () => {}, () => {});
      return { out, calls, impls: calls.filter((c) => c.label.startsWith('impl')).length };
    };
    const EXT = 'openrouter/acme/model-x';
    (async () => {
      const ok = await run({ maxIter: 3, commit: true }, () => '[PASS] a — x\nAPPROVED');
      const okExt = await run({ maxIter: 3, reviewerModel: EXT }, () => ({ output: '[PASS] a — x\nAPPROVED' }));
      const isolated = [...ok.calls, ...okExt.calls].every((c) => c.prompt.startsWith('You are one seat of an automated develop-phase loop'));
      const noGit = [...ok.calls, ...okExt.calls].filter((c) => c.label !== 'commit').every((c) => c.prompt.includes('Never commit, stage, stash, push or switch branches'));
      const commitSeat = ok.calls.find((c) => c.label === 'commit');
      const bare = await run({ maxIter: 5 }, () => 'Commit created: 963f2c9 on the branch.\nREJECTED');
      const refused = await run({ maxIter: 5, reviewerModel: EXT }, () => ({ output: 'BRIDGE NOT RUN: it sends code to a third party\nREJECTED' }));
      const realFail = await run({ maxIter: 2 }, () => '- [FAIL] tests — none added\nREJECTED');
      console.log(JSON.stringify({
        isolated, noGit, commitSeat: [!!commitSeat, !!commitSeat && !commitSeat.prompt.includes('Never commit, stage')],
        bare: [bare.out.handoff.status, bare.impls, /without naming a \[FAIL\]/.test(bare.out.handoff.summary)],
        refused: [refused.out.handoff.status, refused.impls, /bridge did not run/.test(refused.out.handoff.summary)],
        realFail: [realFail.out.handoff.status, realFail.impls, realFail.out.handoff.evidence.includes('[FAIL] tests — none added')],
      }));
    })().catch((e) => console.log('THREW ' + e.message));
  };
  const out = execFileSync('node', ['-e', `(${harness})(process.argv[1])`, path.join(ROOT, DEVELOP_PHASE)], { encoding: 'utf8' }).trim();
  if (out.startsWith('THREW')) throw new Error(`the develop-phase loop throws when run — ${out.slice(6)}`);
  const r = JSON.parse(out);
  const want = {
    isolated: [true, "a seat's prompt does not open with the isolation rules — it may obey the chat instead of the loop"],
    noGit: [true, 'a seat other than the commit seat was not told it never commits'],
    commitSeat: [[true, true], 'the commit seat is missing, or was told never to commit'],
    bare: [['blocked', 1, true], 'a rejection without a [FAIL] line looped — it must stop after one round, there is nothing to fix'],
    refused: [['blocked', 1, true], 'a bridge that did not run was looped on — it must stop and say the bridge did not run'],
    realFail: [['blocked', 2, true], 'a real [FAIL] line (even as a list item) did not keep the loop going, or did not reach the evidence'],
  };
  for (const [k, [v, why]] of Object.entries(want)) {
    if (JSON.stringify(r[k]) !== JSON.stringify(v)) throw new Error(`${why} (got ${JSON.stringify(r[k])})`);
  }
  return 'isolation rules on every seat · only the commit seat commits · no [FAIL] → stop after 1 round · bridge not run → stop · a listed [FAIL] keeps looping';
});

// A project no longer forks the loop: whatever it customized lives in its wrapper's config. So every key
// a fork used to hard-code has to reach the seat it was for, or the migration silently drops it. The
// config below is the pilot's (notion-impac-pilotage), the first fork migrated.
//
// Negative controls (2026-10-10, each applied, observed, reverted — all exit 1):
//   `lang` ignored (commit prompt hard-coded to English) ............................................
//     "lang 'fr' did not reach the commit prompt — the message is a deliverable in the project's language"
//   APPROVE set reduced to 'APPROVED' ................................................................
//     "the project's bridge answered APROBADO and the loop read it as a rejection"
check('develop-phase loop honours every wrapper config key a fork used to hard-code', () => {
  const harness = (file) => {
    const src = require('fs').readFileSync(file, 'utf8').replace(/^export /m, '');
    const AsyncFn = Object.getPrototypeOf(async function () {}).constructor;
    const pf = { exitCode: 0, skipped: [], failedCheck: null, tail: '' };
    const run = async (args, seat) => {
      const calls = [];
      const agent = async (prompt, o) => { calls.push({ ...o, prompt }); return seat(String(o.label)); };
      const out = await new AsyncFn('args', 'agent', 'log', 'phase', src)(args, agent, () => {}, () => {});
      return { out, calls, by: (p) => calls.find((c) => c.label.startsWith(p)) };
    };
    const ok = (l) => (l === 'preflight' ? pf : l === 'commit' ? { committed: true, hash: 'abc123', message: 'feat: x', note: '' }
      : l.startsWith('review') ? { output: '[PASS] a — x\nAPROBADO' } : l.startsWith('spec') ? '[PASS] s — x\nAPPROVED' : l === 'scout' ? 'BRIEF' : l === 'analyst' ? 'PLAN' : 'impl');
    const CFG = {
      task: 'T', maxIter: 1, lang: 'fr', preflight: 'pnpm preflight',
      models: { scout: 'haiku', analyst: 'opus', implementer: 'opus', reviewer: 'openrouter/xiaomi/mimo-v2.6-pro' },
      agentTypes: { scout: 'Explore', implementer: 'implementer' },
      context: ['STATUS.md', 'docs/client-context/'],
      forbidden: ['wrangler deploy', 'pnpm deploy*'],
      implementerRules: ['Read ~/.agents/skills/ponytail/SKILL.md first.'],
      externalReview: 'scripts/revue-externe.sh',
      commit: true, commitRules: ['No Co-Authored-By line.'], integrate: 'scripts/integrer.sh',
    };
    (async () => {
      const r = await run(CFG, ok);
      const off = await run({ ...CFG, commit: false }, ok);
      const red = await run(CFG, (l) => (l === 'preflight' ? { ...pf, exitCode: 1, failedCheck: 'test' } : ok(l)));
      const noGit = await run({ ...CFG, commit: false, integrate: undefined, doneStep: 'keep the backups in data-ouputs/' }, ok);
      const withPrd = await run({ ...CFG, prd: 'docs/prds/PRD-007-x.md', analystRules: ['Name the negative guard.'] }, ok);
      console.log(JSON.stringify({
        approved: r.out.approved && r.out.handoff.status === 'complete',
        lang: /in French/.test((r.by('commit') || {}).prompt) && /No Co-Authored-By line\./.test((r.by('commit') || {}).prompt),
        staging: [/git add -- </.test((r.by('commit') || {}).prompt), ((r.by('commit') || {}).prompt || '').replace(/NEVER[^\n]*/, '').includes('git add -A'), ((r.by('commit') || {}).prompt || '').includes("IMPLEMENTER'S REPORT:\nimpl")],
        bridge: r.by('review').prompt.includes('scripts/revue-externe.sh openrouter/xiaomi/mimo-v2.6-pro'),
        preflight: r.by('preflight').prompt.includes('pnpm preflight; echo'),
        types: [r.by('scout').agentType, r.by('impl').agentType, r.by('analyst').agentType ?? null],
        forbidden: /FORBIDDEN, never run: wrangler deploy, pnpm deploy\*/.test(r.by('impl').prompt) && r.by('impl').prompt.includes('ponytail'),
        context: r.by('scout').prompt.includes('STATUS.md, docs/client-context/'),
        integrate: r.out.nextStep.includes('committed abc123, then scripts/integrer.sh'),
        noCommit: [off.calls.some((c) => c.label === 'commit'), red.calls.some((c) => c.label === 'commit')],
        doneStep: noGit.out.nextStep.endsWith('keep the backups in data-ouputs/') && !/git add/.test(noGit.out.nextStep),
        prdWithContext: withPrd.by('scout').prompt.includes('docs/client-context/, docs/prds/PRD-007-x.md'),
        analystRules: withPrd.by('analyst').prompt.includes('Name the negative guard.'),
      }));
    })().catch((e) => console.log('THREW ' + e.message));
  };
  const out = execFileSync('node', ['-e', `(${harness})(process.argv[1])`, path.join(ROOT, DEVELOP_PHASE)], { encoding: 'utf8' }).trim();
  if (out.startsWith('THREW')) throw new Error(`the loop throws under the pilot's config — ${out.slice(6)}`);
  const r = JSON.parse(out);
  const want = {
    approved: [true, "the project's bridge answered APROBADO and the loop read it as a rejection"],
    lang: [true, "lang 'fr' did not reach the commit prompt — the message is a deliverable in the project's language"],
    staging: [[true, false, true], "the commit seat may sweep the user's uncommitted work: it must stage the implementer's files by name, never git add -A"],
    bridge: [true, 'externalReview did not replace the bridge path'],
    preflight: [true, "the project's preflight command did not reach the preflight seat"],
    types: [['Explore', 'implementer', null], 'agentTypes did not reach the seats (or leaked to one it does not name)'],
    forbidden: [true, 'forbidden or implementerRules did not reach the implementer'],
    context: [true, "context did not reach the scout's reading list"],
    integrate: [true, 'integrate is missing from nextStep after a commit'],
    noCommit: [[false, false], 'the commit seat ran with commit:false or after a red preflight'],
    doneStep: [true, 'doneStep did not replace the git advice for a project whose code git does not track'],
    prdWithContext: [true, "a per-run prd was dropped because the project sets context — the seats never saw this run's spec"],
    analystRules: [true, 'analystRules did not reach the analyst'],
  };
  for (const [k, [v, why]] of Object.entries(want)) {
    if (JSON.stringify(r[k]) !== JSON.stringify(v)) throw new Error(`${why} (got ${JSON.stringify(r[k])})`);
  }
  return 'lang · bridge verdict in the project\'s language · externalReview · preflight · agentTypes · forbidden · context · commit only when green, staging the run\'s files by name · integrate · doneStep';
});

// PRD-004 §3: the loop works test-first against seams the human agrees once, and a second reviewer judges the
// change against the spec. Each piece is a way to go quiet wrong: an implementer that runs before the human saw
// the seams, an analyst free to redraw agreed seams, a spec rejection outvoted by a code approval, a spec seat of
// the implementer's family, two axes merged into one, or a spec reviewer that waits on the code reviewer's verdict.
//
// Negative controls (2026-10-14, each applied, observed, reverted — all exit 1):
//   approved = axes.code.approved (the spec axis ignored) .............................................
//     "a spec rejection was outvoted by the code approval, … or the two axes were merged in the handoff"
//   the `seams: 'propose'` stop disabled ..............................................................
//     "seams: 'propose' let the implementer run, or did not hand the analyst's seams back"
//   the spec seat's D25a guard disabled ...............................................................
//     "a spec seat of the implementer's family, or on a provider-qualified model, started"
//   the spec seat started after `await codeReview` ...................................................
//     "the spec seat started only after the code review returned — the two axes ran one after the other"
//   the marker parser keeps markdown (strips only spaces and colons) .................................
//     "a SEAMS block written in markdown (bold, bulleted, quoted, no END line) was not read" (got [0,0,0])
//   `seams` dropped from stop() ......................................................................
//     "an early exit returned without axes: null or seams { agreed, list } …" (got "missing" on all 7 exits)
//   `axes: null` dropped from stop() .................................................................
//     "seams: 'propose' … or returned without axes: null" (the propose result spreads stop())
//   the normal result's `list: seams` read as `list: agreedSeams` ......................................
//     "a run that went through the loop no longer reports both axes side by side and the seams it worked against"
check('develop-phase TDD + Spec axis: seams proposed then agreed, test-first, approval needs both axes, reported side by side', () => {
  const harness = (file) => {
    const src = require('fs').readFileSync(file, 'utf8').replace(/^export /m, '');
    const AsyncFn = Object.getPrototypeOf(async function () {}).constructor;
    const pf = { exitCode: 0, skipped: [], failedCheck: null, tail: '' };
    const PLAN = '1. edit src/cart.ts\nSEAMS:\n- addItem(cart, sku) — returns the new total\n- GET /cart — lists items\nEND SEAMS';
    const OK = '[PASS] a — x\nAPPROVED';
    const run = async (args, over = {}) => {
      const calls = [];
      const agent = async (prompt, o) => {
        const l = String(o.label); calls.push({ label: l, model: o.model, prompt });
        if (over[l.split(':')[0]]) return over[l.split(':')[0]](l, calls);
        return l === 'preflight' ? pf : l === 'scout' ? 'BRIEF' : l === 'analyst' ? PLAN : l.startsWith('review') || l.startsWith('spec') ? OK : 'impl';
      };
      const out = await new AsyncFn('args', 'agent', 'log', 'phase', src)({ task: 'T', maxIter: 1, prd: 'docs/prds/PRD-9.md', ...args }, agent, () => {}, () => {});
      const by = (p, i = 0) => calls.filter((c) => c.label.startsWith(p))[i] || { prompt: '', model: null };
      return { out, calls, by, n: (p) => calls.filter((c) => c.label.startsWith(p)).length };
    };
    (async () => {
      const propose = await run({ seams: 'propose' });
      const noSeams = await run({ seams: 'propose' }, { analyst: () => '1. edit src/cart.ts' });
      const MARKED = ['**SEAMS**:\n- a() — x\n- b() — y\n**END SEAMS**', '4. Seams:\n- SEAMS:\n- a() — x\n- b() — y\nEND SEAMS:', '> SEAMS (one per line):\n- a() — x\n- b() — y\n\n3. Risks: none'];
      const marked = [];
      for (const m of MARKED) marked.push((await run({ seams: 'propose' }, { analyst: () => `1. edit src/cart.ts\n${m}` })).out.seams?.list.length ?? 0);
      const noPrep = await run({ seams: 'propose', preparer: false });
      const agreed = await run({ seams: '- addItem(cart, sku) — returns the new total\n- removeItem(cart, sku)' });
      const unset = await run({});
      const noTdd = await run({ tdd: false });
      const specNo = await run({ maxIter: 2 }, { spec: () => '- [FAIL] requirement: discount codes — PRD §2 asks for them, none in the diff\nREJECTED' });
      const specBare = await run({ maxIter: 3 }, { spec: () => 'Looks off to me.\nREJECTED' });
      const specDead = await run({}, { spec: () => null });
      const off = await run({ specReview: false }, { spec: () => 'REJECTED' });
      const same = await run({ models: { spec: 'opus' } });
      const qualified = await run({ models: { spec: 'openrouter/acme/x' } });
      const agreedSame = await run({ seams: '- a() — x', models: { spec: 'opus' } });
      const agreedBlocker = await run({ seams: '- a() — x' }, { analyst: () => 'BLOCKER: a() cannot carry it' });
      const extOpus = await run({ reviewerModel: 'openrouter/acme/model-x' }, { review: () => ({ output: OK }) });
      const extFable = await run({ reviewerModel: 'openrouter/acme/model-x', models: { implementer: 'fable' } }, { review: () => ({ output: OK }) });
      // Parallel: the code review resolves only once the spec seat has started. Run one after the other, it times out.
      const parallel = await run({}, { review: (l, calls) => new Promise((res) => {
        const t0 = Date.now();
        const tick = () => (calls.some((c) => c.label.startsWith('spec')) ? res(OK) : Date.now() - t0 > 300 ? res('SEQUENTIAL\nREJECTED') : setTimeout(tick, 10));
        tick();
      }) });
      const spec2 = specNo.by('spec', 1);
      const shape = (o) => ['axes' in o && o.axes === null, o.seams ?? 'missing'];
      console.log(JSON.stringify({
        propose: [propose.out.handoff.status, propose.n('impl'), propose.out.seams && propose.out.seams.list.length, propose.out.seams && propose.out.seams.agreed, /Seams proposed/.test(propose.out.handoff.summary),
          'axes' in propose.out && propose.out.axes === null],
        noSeams: [noSeams.out.handoff.status, noSeams.n('impl'), /no seams/.test(noSeams.out.handoff.summary)],
        noPrep: [noPrep.out.handoff.status, noPrep.calls.length],
        marked,
        agreed: [agreed.by('analyst').prompt.includes('AGREED SEAMS:\n- addItem(cart, sku) — returns the new total\n- removeItem(cart, sku)'),
          agreed.by('impl').prompt.includes('agreed by the human') && agreed.by('impl').prompt.includes('- removeItem(cart, sku)'),
          agreed.out.seams.agreed, agreed.out.seams.list.length],
        unset: [unset.out.handoff.status, unset.by('impl').prompt.includes('proposed by the analyst') && unset.by('impl').prompt.includes('- GET /cart — lists items'), unset.out.seams.agreed],
        tdd: [/Work test-first/.test(unset.by('impl').prompt) && unset.by('impl').prompt.includes('~/.agents/skills/tdd/SKILL.md'), /test-first/.test(unset.by('review').prompt),
          /test-first/.test(noTdd.by('impl').prompt) || /test-first/.test(noTdd.by('review').prompt)],
        specPrompt: ['TASK: T', 'PRD: docs/prds/PRD-9.md', 'PLAN:\n1. edit src/cart.ts', '- GET /cart — lists items', 'git diff HEAD', "IMPLEMENTER'S REPORT:\nimpl"].every((x) => unset.by('spec').prompt.includes(x)),
        specNo: [specNo.out.approved, specNo.out.handoff.status, specNo.n('impl'), specNo.out.axes.code.approved, specNo.out.axes.spec.approved,
          specNo.by('impl', 1).prompt.includes('SPEC REVIEW (task, PRD, seams):\n- [FAIL] requirement: discount codes') && !specNo.by('impl', 1).prompt.includes('CODE REVIEW'),
          specNo.out.handoff.evidence.includes('[PASS] a — x') && specNo.out.handoff.evidence.includes('spec: [FAIL] requirement: discount codes — PRD §2 asks for them, none in the diff'),
          /spec: \[FAIL\] requirement: discount codes/.test(specNo.out.handoff.blocker), /spec review still rejects/.test(specNo.out.handoff.summary)],
        independent: !spec2.prompt.includes('[PASS] a — x'),
        specBare: [specBare.out.handoff.status, specBare.n('impl'), /spec review rejected without naming a \[FAIL\]/.test(specBare.out.handoff.summary)],
        specDead: specDead.out.handoff.status,
        off: [off.out.approved, off.n('spec'), off.out.axes.spec],
        family: [same.out.handoff.status, same.calls.length, qualified.out.handoff.status, qualified.calls.length],
        defaultModel: [unset.by('spec').model, extOpus.by('spec').model, extFable.by('spec').model],
        parallel: parallel.out.approved,
        shape: { noPrep: shape(noPrep.out), noSeams: shape(noSeams.out), same: shape(same.out), specDead: shape(specDead.out),
          specBare: shape(specBare.out), agreedSame: shape(agreedSame.out), agreedBlocker: shape(agreedBlocker.out) },
        normal: [unset.out.axes, unset.out.seams, agreed.out.seams],
        shapeExits: [/spec reviewer cannot take/.test(agreedSame.out.handoff.summary), agreedSame.calls.length,
          /analyst needs a decision/.test(agreedBlocker.out.handoff.summary), agreedBlocker.n('impl')],
      }));
    })().catch((e) => console.log('THREW ' + e.stack));
  };
  const out = execFileSync('node', ['-e', `(${harness})(process.argv[1])`, path.join(ROOT, DEVELOP_PHASE)], { encoding: 'utf8' }).trim();
  if (out.startsWith('THREW')) throw new Error(`the develop-phase loop throws with seams or the spec axis — ${out.slice(6)}`);
  const r = JSON.parse(out);
  const want = {
    propose: [['blocked', 0, 2, false, true, true], "seams: 'propose' let the implementer run, did not hand the analyst's seams back, or returned without axes: null — the human agrees them before any code"],
    noSeams: [['blocked', 0, true], 'a plan without a SEAMS block was taken as an empty agreement — it must stop and say no seams were proposed'],
    marked: [[2, 2, 2], 'a SEAMS block written in markdown (bold, bulleted, quoted, no END line) was not read — the seams are lost without a word'],
    noPrep: [['blocked', 0], "seams: 'propose' with preparer:false started a seat — there is no analyst to propose them"],
    agreed: [[true, true, true, 2], 'the agreed seams did not reach the analyst unchanged and the implementer as binding, or the run did not record them as agreed'],
    unset: [['complete', true, false], "with seams unset the analyst's proposed seams did not reach the implementer, or were recorded as agreed"],
    tdd: [[true, true, false], 'the implementer is not told to work test-first through the seams (and to read the tdd skill), the reviewer does not check it, or tdd:false did not turn it off'],
    specPrompt: [true, 'the spec seat did not receive the task, the PRD, the plan, the seams, the diff and the report — it would judge scope blind'],
    specNo: [[false, 'blocked', 2, true, false, true, true, true, true], 'a spec rejection was outvoted by the code approval, did not reach the implementer as its own section, or the two axes were merged in the handoff'],
    independent: [true, "the spec seat saw the code reviewer's verdict — the axes must not read each other"],
    specBare: [['blocked', 1, true], 'a spec rejection without a [FAIL] line looped — it must stop after one round, there is nothing to fix'],
    specDead: ['blocked', 'a dead spec seat did not end in a blocked handoff'],
    off: [[true, 0, null], 'specReview:false still ran the spec seat or let it block the approval'],
    family: [['blocked', 0, 'blocked', 0], "a spec seat of the implementer's family, or on a provider-qualified model, started — D25a binds the second reviewer too"],
    defaultModel: [['fable', 'fable', 'opus'], "the spec seat's default model is not the Claude reviewer, or with an external reviewer not the first Claude tier outside the implementer's family"],
    parallel: [true, 'the spec seat started only after the code review returned — the two axes ran one after the other'],
    shape: [(() => {
      const none = [true, { agreed: false, list: [] }];
      const planned = [true, { agreed: false, list: ['- addItem(cart, sku) — returns the new total', '- GET /cart — lists items'] }];
      const agreedOne = [true, { agreed: true, list: ['- a() — x'] }];
      return { noPrep: none, noSeams: none, same: none, specDead: planned, specBare: planned, agreedSame: agreedOne, agreedBlocker: agreedOne };
    })(), 'an early exit returned without axes: null or seams { agreed, list } holding the seams known at that point — the caller cannot read one shape'],
    normal: [[{ code: { approved: true, model: 'fable' }, spec: { approved: true, model: 'fable' } },
      { agreed: false, list: ['- addItem(cart, sku) — returns the new total', '- GET /cart — lists items'] },
      { agreed: true, list: ['- addItem(cart, sku) — returns the new total', '- removeItem(cart, sku)'] }],
      'a run that went through the loop no longer reports both axes side by side and the seams it worked against'],
    shapeExits: [[true, 0, true, 0], 'the agreed-seams runs did not stop at the spec-family guard and the analyst BLOCKER — the shape check above would test another exit'],
  };
  for (const [k, [v, why]] of Object.entries(want)) {
    if (JSON.stringify(r[k]) !== JSON.stringify(v)) throw new Error(`${why} (got ${JSON.stringify(r[k])})`);
  }
  return "propose → stop with the seams, 0 implementer · agreed seams binding · test-first prompted + reviewed · spec REJECTED blocks a code APPROVED · axes side by side · D25a on the spec seat · both axes in parallel · every early exit carries axes: null and the seams known";
});

// develop-spec runs each ticket in a worktree of its own, so every seat of that ticket has to work there; and a
// project whose gate always skips a live check would never pass unattended, so it names the skips it accepts —
// each one still reported. The first live run also showed a code reviewer editing files to replay controls.
//
// Negative controls (2026-10-14, each applied, observed, reverted — all exit 1):
//   IN_WORKDIR dropped from SEAT_RULES ...............................................................
//     "a seat of a worktree run was not told to work in it" (develop-spec's check fails with it)
//   the allowSkipped filter replaced by a hard-coded one ...............................................
//     "a skip the project declared in allowSkipped still blocked the run" (got [false,"continue",2])
//   nextStep back to the generic "Preflight skipped checks" (the pilot's brief) .........................
//     "… or nextStep does not name it" (got [false,true,false])
check('develop-phase workdir, allowSkipped and a read-only reviewer', () => {
  const harness = (file) => {
    const src = require('fs').readFileSync(file, 'utf8').replace(/^export /m, '');
    const AsyncFn = Object.getPrototypeOf(async function () {}).constructor;
    const run = async (args, skipped = []) => {
      const calls = [];
      const agent = async (prompt, o) => {
        const l = String(o.label); calls.push({ label: l, prompt });
        if (l === 'preflight') return { exitCode: 0, skipped, failedCheck: null, tail: '' };
        if (l === 'commit') return { committed: true, hash: 'abc', message: 'feat: x', note: '' };
        return l.startsWith('review') || l.startsWith('spec') ? '[PASS] a — x\nAPPROVED' : l === 'scout' ? 'B' : l === 'analyst' ? 'P' : 'impl';
      };
      const out = await new AsyncFn('args', 'agent', 'log', 'phase', src)({ task: 'T', maxIter: 1, ...args }, agent, () => {}, () => {});
      return { out, calls };
    };
    const SK = ['⊘ jev live smoke — set JEV_LIVE=1 (and a TYPESAFE_API_KEY) to run', '66/69 checks passed · 3 NOT VERIFIED'];
    (async () => {
      const wt = await run({ workdir: '/repo/.claude/worktrees/spec-01', commit: true });
      const plain = await run({});
      const allowed = await run({ allowSkipped: ['JEV_LIVE=1', '3 NOT VERIFIED'] }, SK);
      const extra = await run({ allowSkipped: ['JEV_LIVE=1', '3 NOT VERIFIED'] }, [...SK, 'SKIP: e2e — no browser']);
      const none = await run({}, SK);
      const IN = 'This run works in /repo/.claude/worktrees/spec-01';
      console.log(JSON.stringify({
        workdir: [wt.calls.every((c) => c.prompt.includes(IN)), wt.calls.find((c) => c.label === 'preflight').prompt.includes('cd /repo/.claude/worktrees/spec-01 && npm run preflight'),
          plain.calls.some((c) => c.prompt.includes('worktree of its own'))],
        allowed: [allowed.out.preflightPassed, allowed.out.handoff.status, allowed.out.handoff.evidence.filter((e) => e.startsWith('preflight skipped (allowed by config)')).length],
        extra: [extra.out.preflightPassed, extra.out.handoff.evidence.includes('preflight skipped: SKIP: e2e — no browser'),
          extra.out.nextStep.includes('SKIP: e2e — no browser')],
        none: none.out.preflightPassed,
        readOnly: /Read-only: read files and run the tests, edit nothing/.test(plain.calls.find((c) => c.label.startsWith('review')).prompt),
      }));
    })().catch((e) => console.log('THREW ' + e.stack));
  };
  const out = execFileSync('node', ['-e', `(${harness})(process.argv[1])`, path.join(ROOT, DEVELOP_PHASE)], { encoding: 'utf8' }).trim();
  if (out.startsWith('THREW')) throw new Error(`the develop-phase loop throws with workdir or allowSkipped — ${out.slice(6)}`);
  const r = JSON.parse(out);
  const want = {
    workdir: [[true, true, false], 'a seat of a worktree run was not told to work in it (or the preflight does not cd there), or a plain run was told about a worktree'],
    allowed: [[true, 'complete', 2], 'a skip the project declared in allowSkipped still blocked the run, or was dropped from the evidence instead of reported'],
    extra: [[false, true, true], 'a skip outside allowSkipped passed, or nextStep does not name it — only the declared skips are accepted, and the pilot run had to dig the undeclared one out of its journal'],
    none: [false, 'without allowSkipped a skipped check passed — a SKIP is not a PASS'],
    readOnly: [true, 'the code reviewer is not told it is read-only — the first live run saw it edit files to replay controls'],
  };
  for (const [k, [v, why]] of Object.entries(want)) {
    if (JSON.stringify(r[k]) !== JSON.stringify(v)) throw new Error(`${why} (got ${JSON.stringify(r[k])})`);
  }
  return 'every seat cd\'s into the workdir · declared skips reported, not counted · any other skip still NOT VERIFIED · reviewer read-only';
});

// uiCheck (PRD-006): ui-check runs after every implementation, before any reviewer. A BLOCK sends the change back with
// the report and no review that round; WARN lines reach the code reviewer as evidence; a run that could not open the app
// is NOT VERIFIED, joining the preflight's skips (allowSkipped may accept it). Stub seats, as the checks above.
//
// Negative controls (2026-11-16, each applied to develop-phase.js, observed, reverted — all exit 1):
//   `if (uiBlocked) continue` disabled ...............................................................................
//     "a BLOCK did not go straight back to the implementer … (got [\"impl:iter1,ui:iter1,review:iter1,spec:iter1,preflight\",…])"
//   uiSkip = [] (a run that could not open the app is not a skip) .....................................................
//     "a ui-check that could not open the app passed as verified, or allowSkipped could not accept it (got [true,\"complete\",…])"
//   ${uiEvidence} dropped from the code reviewer's prompt .............................................................
//     "the configured uiCheck command was not run as given, or WARN lines did not reach the code reviewer (got [true,false,…])"
//   uiAccepted through the substring allowSkipped match, any non-PASS state (2026-11-17) ..............................
//     "a ui-check that failed on its own config (exit 1) was accepted by allowSkipped, committed, or not named in nextStep"
//   the review's open [FAIL] items dropped from the UI-block correction ...............................................
//     "a UI block after a rejected review dropped the review's open [FAIL] items from the implementer's next prompt"
check('develop-phase uiCheck: a BLOCK goes back before review, warnings reach the reviewer, a run that cannot open the app is NOT VERIFIED', () => {
  const harness = (file) => {
    const src = require('fs').readFileSync(file, 'utf8').replace(/^export /m, '');
    const AsyncFn = Object.getPrototypeOf(async function () {}).constructor;
    const REPORT = { block: 'ui-check: 2 screen(s)\nBLOCK conversation-starved (1) — a conversation keeps 40%\n      1280x800 #room ol.thread — 64px\nRESULT: FAIL — blocking: conversation-starved',
      warn: 'ui-check: 2 screen(s)\nWARN  silent-click (1) — a pressed button answers\n      1280x800 #room «Send» — nothing visible changed\nRESULT: PASS — 1 rule(s) warn',
      down: 'ui-check: NOT VERIFIED — http://localhost:5175/ did not answer (start the app, or set "serve")',
      broken: 'ui-check: error — unknown rule "conversation-starve" in config' };
    const run = async (args, uiSeq, reviews = []) => {
      const calls = [];
      let ui = 0;
      const agent = async (prompt, o) => {
        const l = String(o.label); calls.push({ label: l, prompt });
        if (l.startsWith('ui:')) {
          const k = uiSeq[Math.min(ui++, uiSeq.length - 1)];
          return { exitCode: { block: 2, warn: 0, pass: 0, down: 3, broken: 1 }[k], blocking: k === 'block' ? ['conversation-starved'] : [],
            warnings: k === 'warn' ? ['silent-click'] : [], report: REPORT[k] ?? 'ui-check: 2 screen(s)\nRESULT: PASS' };
        }
        if (l === 'preflight') return { exitCode: 0, skipped: [], failedCheck: null, tail: '' };
        if (l.startsWith('review') && reviews.length) return reviews.shift();
        return l.startsWith('review') || l.startsWith('spec') ? '[PASS] a — x\nAPPROVED' : l === 'scout' ? 'B' : l === 'analyst' ? 'P' : 'impl';
      };
      const out = await new AsyncFn('args', 'agent', 'log', 'phase', src)({ task: 'T', maxIter: 3, preparer: false, ...args }, agent, () => {}, () => {});
      return { out, calls };
    };
    const labels = (r) => r.calls.map((c) => c.label).join(',');
    (async () => {
      const off = await run({}, ['pass']);
      const fix = await run({ uiCheck: true }, ['block', 'pass']);
      const warn = await run({ uiCheck: 'node tools/ui-check.js --quiet' }, ['warn']);
      const down = await run({ uiCheck: true }, ['down']);
      const allowed = await run({ uiCheck: true, allowSkipped: ['ui-check'] }, ['down']);
      const stuck = await run({ uiCheck: true }, ['block']);
      const broken = await run({ uiCheck: true, allowSkipped: ['ui-check'] }, ['broken']);
      const loose = await run({ uiCheck: true, allowSkipped: ['localhost'] }, ['down']);
      const carry = await run({ uiCheck: true }, ['pass', 'block', 'pass'], ['[FAIL] rubric-7 — the handler swallows the error\nREJECTED']);
      const impl3 = carry.calls.find((c) => c.label === 'impl:iter3')?.prompt ?? '';
      const impl2 = fix.calls.find((c) => c.label === 'impl:iter2')?.prompt ?? '';
      console.log(JSON.stringify({
        off: labels(off).includes('ui:'),
        fix: [labels(fix), fix.out.handoff.status, impl2.includes('ui-check BLOCKED') && impl2.includes('#room ol.thread — 64px'), fix.out.handoff.evidence.includes('ui-check: PASS')],
        warn: [warn.calls.find((c) => c.label.startsWith('ui:')).prompt.includes('node tools/ui-check.js --quiet; echo "EXIT=$?"'),
          warn.calls.find((c) => c.label.startsWith('review')).prompt.includes('#room «Send» — nothing visible changed'),
          !warn.calls.find((c) => c.label.startsWith('spec')).prompt.includes('UI CHECK'), warn.out.handoff.status],
        down: [down.out.approved, down.out.handoff.status, down.out.nextStep.includes('ui-check NOT VERIFIED'), allowed.out.handoff.status],
        stuck: [stuck.out.approved, stuck.out.handoff.status, stuck.calls.some((c) => c.label.startsWith('review')), /^ui-check BLOCK — BLOCK conversation-starved/.test(stuck.out.handoff.blocker ?? ''), stuck.out.handoff.summary],
        broken: [broken.out.handoff.status, broken.out.nextStep.includes('FAILED (exit 1)'), broken.calls.some((c) => c.label === 'commit')],
        loose: loose.out.handoff.status,
        carry: [impl3.includes('ui-check BLOCKED'), impl3.includes('rubric-7 — the handler swallows the error')],
        preflightLabel: down.out.handoff.evidence.some((e) => e.startsWith('preflight skipped') && e.includes('ui-check')),
      }));
    })().catch((e) => console.log('THREW ' + e.stack));
  };
  const out = execFileSync('node', ['-e', `(${harness})(process.argv[1])`, path.join(ROOT, DEVELOP_PHASE)], { encoding: 'utf8' }).trim();
  if (out.startsWith('THREW')) throw new Error(`the develop-phase loop throws with uiCheck — ${out.slice(6, 300)}`);
  const r = JSON.parse(out);
  const want = {
    off: [false, 'a run without uiCheck started a ui-check seat'],
    fix: [['impl:iter1,ui:iter1,impl:iter2,ui:iter2,review:iter2,spec:iter2,preflight', 'complete', true, true],
      'a BLOCK did not go straight back to the implementer with the report (no review that round), or the fixed run did not complete with ui-check: PASS'],
    warn: [[true, true, true, 'complete'], 'the configured uiCheck command was not run as given, or WARN lines did not reach the code reviewer (and only it)'],
    down: [[true, 'continue', true, 'complete'], 'a ui-check that could not open the app passed as verified, or allowSkipped could not accept it'],
    stuck: [[false, 'blocked', false, true, 'ui-check still blocks after 3 iteration(s)'], 'a change ui-check blocks every round was reviewed, approved, or handed off without the BLOCK lines as its blocker'],
    broken: [['continue', true, false], 'a ui-check that failed on its own config (exit 1) was accepted by allowSkipped, committed, or not named in nextStep'],
    loose: ['continue', 'an allowSkipped entry that merely appears in the ui-check line (the URL) accepted it — only the exact entry "ui-check" may'],
    carry: [[true, true], "a UI block after a rejected review dropped the review's open [FAIL] items from the implementer's next prompt"],
    preflightLabel: [false, 'a ui-check skip was reported as a preflight skip — they are two checks'],
  };
  for (const [k, [v, why]] of Object.entries(want)) {
    if (JSON.stringify(r[k]) !== JSON.stringify(v)) throw new Error(`${why} (got ${JSON.stringify(r[k])})`);
  }
  return 'off by default · BLOCK → implementer, no review · WARN → code reviewer only · cannot run → NOT VERIFIED (allowSkipped accepts) · stuck → blocked';
});

// Ticket verificacion-ci-panel/01: a run whose reviews approve but whose preflight skips (or fails, or whose ui-check did
// not run) used to hand off "Code and spec reviews approved … preflight NOT VERIFIED", and the main conversation read
// "approved" and committed and pushed it anyway (4 of 4 times in one project). The result now carries
// verification: 'not-verified' and the summary opens with "NO VERIFICADA —" and never says "approved". handoff.status stays
// continue (the handoff contract is closed, PRD-001 F4) and approved stays true (the retry loop reads it).
//
// Negative controls (2026-12-06, each applied to develop-phase.js, observed, reverted — all exit 1):
//   verification always 'verified' when approved ..... "an approved run whose preflight skipped … (got [\"verified\",…])"
//   the NO VERIFICADA summary back to the old one .... same message (got ["not-verified",true,"continue",false,false,true,…])
check('develop-phase NO VERIFICADA: approved with a skipped or failed preflight is not-verified, never committed, never "approved"', () => {
  const harness = (file) => {
    const src = require('fs').readFileSync(file, 'utf8').replace(/^export /m, '');
    const AsyncFn = Object.getPrototypeOf(async function () {}).constructor;
    const run = async (args, preflight, ui, reject = false) => {
      const calls = [];
      const agent = async (prompt, o) => {
        const l = String(o.label); calls.push(l);
        if (l.startsWith('ui:')) return ui;
        if (reject && l.startsWith('review')) return '[FAIL] a — x\nREJECTED';
        if (l === 'preflight') return preflight;
        if (l === 'commit') return { committed: true, hash: 'abc', message: 'feat: x', note: '' };
        return l.startsWith('review') || l.startsWith('spec') ? '[PASS] a — x\nAPPROVED' : l === 'scout' ? 'B' : l === 'analyst' ? 'P' : 'impl';
      };
      const out = await new AsyncFn('args', 'agent', 'log', 'phase', src)({ task: 'T', maxIter: 1, commit: true, ...args }, agent, () => {}, () => {});
      return { out, calls };
    };
    const shape = ({ out, calls }) => [out.verification, out.approved, out.handoff.status, /^NO VERIFICADA — /.test(out.handoff.summary),
      !/approved/i.test(out.handoff.summary), out.handoff.evidence.includes('verification: not-verified'), out.commit, calls.includes('commit')];
    (async () => {
      const clean = await run({}, { exitCode: 0, skipped: [], failedCheck: null, tail: '' });
      const skip = await run({}, { exitCode: 0, skipped: ['SKIP: stripe (no key)', '⊘ e2e — no browser'], failedCheck: null, tail: '' });
      const fail = await run({}, { exitCode: 1, skipped: [], failedCheck: 'typecheck', tail: 'error' });
      const down = await run({ uiCheck: true }, { exitCode: 0, skipped: [], failedCheck: null, tail: '' },
        { exitCode: 3, blocking: [], warnings: [], report: 'ui-check: NOT VERIFIED — http://localhost:5175/ did not answer' });
      const rejected = await run({}, { exitCode: 0, skipped: [], failedCheck: null, tail: '' }, null, true);
      console.log(JSON.stringify({
        clean: [clean.out.verification, clean.out.handoff.status, clean.out.handoff.evidence.includes('verification: verified'), clean.calls.includes('commit')],
        skip: shape(skip),
        skipNamed: [skip.out.handoff.summary.includes('SKIP: stripe (no key)'), skip.out.handoff.summary.includes('⊘ e2e — no browser')],
        fail: shape(fail),
        failNamed: /preflight FAIL \(exit 1 · typecheck\)/.test(fail.out.handoff.summary),
        down: shape(down),
        rejected: [rejected.out.verification, rejected.out.approved, rejected.out.handoff.status],
      }));
    })().catch((e) => console.log('THREW ' + e.stack));
  };
  const out = execFileSync('node', ['-e', `(${harness})(process.argv[1])`, path.join(ROOT, DEVELOP_PHASE)], { encoding: 'utf8' }).trim();
  if (out.startsWith('THREW')) throw new Error(`the develop-phase loop throws on an unverified run — ${out.slice(6, 300)}`);
  const r = JSON.parse(out);
  const NV = ['not-verified', true, 'continue', true, true, true, null, false];
  const want = {
    clean: [['verified', 'complete', true, true], 'a clean approved run is not verification: verified, complete and committed'],
    skip: [NV, 'an approved run whose preflight skipped checks is not verification: not-verified with a "NO VERIFICADA —" summary free of "approved", or it was committed'],
    skipNamed: [[true, true], 'the NO VERIFICADA summary does not name the skipped checks'],
    fail: [NV, 'an approved run whose last preflight failed is not verification: not-verified with a "NO VERIFICADA —" summary free of "approved", or it was committed'],
    failNamed: [true, 'the NO VERIFICADA summary of a failed preflight does not say which check failed'],
    down: [NV, 'an approved run whose ui-check could not open the app is not verification: not-verified with a "NO VERIFICADA —" summary, or it was committed'],
    rejected: [[null, false, 'blocked'], 'a run the reviews rejected reports a verification state — there is nothing to verify'],
  };
  for (const [k, [v, why]] of Object.entries(want)) {
    if (JSON.stringify(r[k]) !== JSON.stringify(v)) throw new Error(`${why} (got ${JSON.stringify(r[k])})`);
  }
  return 'clean → verified + commit · skipped, failed preflight or ui-check not run → not-verified, "NO VERIFICADA —", no commit';
});

// develop-spec (PRD-004 §4) is develop-phase's loop inlined by scripts/build-workflows.js — a workflow runs another
// only one level deep and the wrapper spends it — plus a scheduler. Each scheduling rule is a way to go quiet wrong:
// code before the human approved the breakdown, a dependent started before its blocker merged, more tickets in
// flight than asked, two migrations at once, two merges into one checkout at once, a blocked ticket whose dependents
// start anyway, a run over the user's uncommitted work, or a built file that no longer carries the current loop.
//
// Negative controls (2026-10-14, each applied to workflow-src/develop-spec.js and rebuilt, observed, reverted — all exit 1):
//   the `confirmed` gate disabled ......... "without confirmed: true the run started a ticket"
//   the merge seat taken off the queue .... "… the slots or the one-merge queue were not honoured"
//   the migration exclusion removed ....... "two tickets that add a migration ran in the same wave" (got [2, …])
//   Blocked by ignored by the frontier .... "a blocked ticket's dependent started"
//   the dirty-checkout refusal disabled ... "a waves run started over the user's uncommitted work" (got ["complete",3])
//   develop-phase.js edited, not rebuilt .. "plugins/harness-loops/workflows/develop-spec.js is stale"
//   the duplicate-id refusal disabled ..... "two tickets with one id ran as one" (got ["complete",2,false])
//   q() returning its argument unquoted ... "… or a kept branch is not reused on retry" (the quoted commands fail first)
//   done only when the cleanup succeeded .. "a merge that landed was reported not merged because its worktree could not be removed"
//   the leading-id strip removed .......... "a heading that starts with its id is said twice" (got [false,true])
check('develop-spec waves: plan first, frontier by Blocked by, slots, one migration and one merge at a time, a brief', () => {
  const build = runNode([path.join(ROOT, 'scripts/build-workflows.js'), '--check'], process.env, '');
  if (build.code !== 0) throw new Error(`plugins/harness-loops/workflows/develop-spec.js is stale — run node scripts/build-workflows.js (${build.err.trim()})`);
  const harness = (file) => {
    const src = require('fs').readFileSync(file, 'utf8').replace(/^export /m, '');
    const AsyncFn = Object.getPrototypeOf(async function () {}).constructor;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const T = (id, o = {}) => ({ id, file: `${id}-x.md`, title: `T${id}`, status: 'ready-for-agent', blockedBy: [], migration: false, seams: [], ...o });
    const run = async (args, tickets, opt = {}) => {
      const calls = [], started = [], active = new Set();
      let maxActive = 0, merging = 0, maxMerging = 0, mig = 0, maxMig = 0;
      const agent = async (prompt, o) => {
        const l = String(o.label); calls.push({ label: l, prompt });
        if (l === 'read') return { root: '/r', branch: 'main', head: 'h0', dirty: opt.dirty ?? [], agents: opt.agents, error: null, tickets };
        const id = l.split(':')[0], seat = l.split(':').slice(1).join(':');
        if (id === 'final') return '[PASS] a — x\nAPPROVED';
        const t = tickets.find((x) => x.id === id);
        if (seat === 'worktree') {
          started.push(id); active.add(id); maxActive = Math.max(maxActive, active.size);
          if (t.migration) maxMig = Math.max(maxMig, ++mig);
          return { done: true, hash: null, note: '' };
        }
        if (seat.startsWith('impl')) { await sleep(15); return 'impl'; }
        if (seat.startsWith('review')) return (opt.reject === id) ? '[FAIL] x — y\nREJECTED' : '[PASS] a — x\nAPPROVED';
        if (seat.startsWith('spec')) return '[PASS] s — x\nAPPROVED';
        if (seat === 'scout') return 'B';
        if (seat === 'analyst') return 'P';
        if (seat === 'preflight') return { exitCode: 0, skipped: [], failedCheck: null, tail: '' };
        if (seat === 'commit') return { committed: true, hash: `c${id}`, message: 'feat: x', note: '' };
        if (seat === 'merge' || seat === 'mark') {
          maxMerging = Math.max(maxMerging, ++merging); await sleep(10); merging--;
          if (active.delete(id) && t.migration) mig--;
          if (seat === 'mark') return { done: true, hash: `k${id}`, note: '' };
          const fail = opt.mergeFail === id, untidy = opt.untidy === id;
          return { merged: !fail, hash: `m${id}`, cleaned: !fail && !untidy, note: fail ? 'conflict in a.ts' : untidy ? 'worktree has untracked files' : '' };
        }
        return null;
      };
      const out = await new AsyncFn('args', 'agent', 'log', 'phase', src)({ tickets: 'docs/tickets/prd-9', maxIter: 1, ...args }, agent, () => {}, () => {});
      const at = (l) => calls.findIndex((c) => c.label === l);
      return { out, calls, started, maxActive, maxMerging, maxMig, at, by: (l) => calls.find((c) => c.label === l) || { prompt: '' } };
    };
    const three = () => [T('01'), T('02', { seams: ['- f() — x'] }), T('03', { blockedBy: ['01'] })];
    (async () => {
      const plan = await run({}, three());
      const full = await run({ confirmed: true }, three());
      const reject = await run({ confirmed: true }, three(), { reject: '01' });
      const migr = await run({ confirmed: true }, [T('01', { migration: true }), T('02', { migration: true }), T('03')]);
      const migPlan = await run({}, [T('01', { migration: true }), T('02', { migration: true }), T('03')]);
      const dirty = await run({ confirmed: true }, three(), { dirty: [' M src/a.ts'] });
      const serial = await run({ confirmed: true, maxParallel: 1 }, three());
      const cycle = await run({ confirmed: true }, [T('01', { blockedBy: ['02'] }), T('02', { blockedBy: ['01'] })]);
      const mergeFail = await run({ confirmed: true }, three(), { mergeFail: '01' });
      const perRun = await run({ confirmed: true, seams: 'propose', integrate: 'scripts/integrer.sh {branch}' }, three());
      const doneDep = await run({ confirmed: true }, [T('01', { status: 'done' }), T('02', { blockedBy: ['01'] })]);
      const dupes = await run({ confirmed: true }, [T('01'), T('01', { file: '01-y.md' }), T('02')]);
      const evil = await run({ confirmed: true, worktreeSetup: 'pnpm install --frozen-lockfile' }, [T('01', { title: "x $(touch /tmp/p) it's" })]);
      const untidy = await run({ confirmed: true }, three(), { untidy: '01' });
      const titled = await run({ confirmed: true }, [T('01', { title: '01 — Pi: x' })]);
      const noAgent = await run({ confirmed: true, agentTypes: { implementer: 'implementer', scout: 'Explore', reviewer: 'harness-loops:scorer' } }, three(), { agents: ['reviewer'] });
      const hasAgent = await run({ confirmed: true, agentTypes: { implementer: 'implementer', scout: 'Explore', reviewer: 'harness-loops:scorer' } }, three(), { agents: ['implementer'] });
      const prose = await run({ confirmed: true, integrate: 'the human deploys from the main checkout: pnpm build' }, three());
      const secret = await run({ worktreeSetup: 'pnpm install && cp /abs/.env .' }, three());
      const st = (r) => r.out.tickets.map((t) => `${t.id}:${t.status}`).join(' ');
      console.log(JSON.stringify({
        plan: [JSON.stringify(plan.out.plan.waves), plan.started.length, plan.out.handoff.status, /approve the ticket breakdown/.test(plan.out.handoff.summary)],
        full: [st(full), full.at('01:merge') < full.at('03:worktree'), full.maxActive, full.maxMerging, full.out.handoff.status, /Landed \(3\)/.test(full.out.brief), full.calls.filter((c) => c.label.startsWith('final:')).length],
        reject: [st(reject), reject.started.includes('03'), reject.out.handoff.status, /Waiting \(1\):\n- 03 — T03: blocked by 01 \(blocked\)/.test(reject.out.brief), /01: /.test(reject.out.handoff.blocker), !!reject.by('01:mark').prompt.match(/Status:` line to blocked/)],
        migration: [migr.maxMig, st(migr), JSON.stringify(migPlan.out.plan.waves)],
        dirty: [dirty.out.handoff.status, dirty.started.length],
        serial: serial.maxActive,
        cycle: [cycle.out.handoff.status, cycle.started.length, cycle.out.plan.warnings.filter((w) => /can never start/.test(w)).length],
        mergeFail: [st(mergeFail), /not merged: conflict in a\.ts/.test(mergeFail.out.brief), mergeFail.started.includes('03')],
        seams: [full.by('02:analyst').prompt.includes('AGREED SEAMS:\n- f() — x'), full.by('01:analyst').prompt.includes('AGREED SEAMS'),
          full.by('01:impl:iter1').prompt.includes('This run works in /r/.claude/worktrees/spec-prd-9-01'), full.by('01:worktree').prompt.includes("git worktree add '/r/.claude/worktrees/spec-prd-9-01' -b 'spec/prd-9-01' 'main'"),
          full.by('01:worktree').prompt.includes("git worktree add '/r/.claude/worktrees/spec-prd-9-01' 'spec/prd-9-01'")],
        perRun: [st(perRun), perRun.by('01:merge').prompt.includes("scripts/integrer.sh 'spec/prd-9-01'"), perRun.calls.some((c) => c.label === '01:commit')],
        dupes: [dupes.out.handoff.status, dupes.started.length, /01-x\.md and 01-y\.md/.test(dupes.out.handoff.blocker)],
        quoted: [evil.by('01:merge').prompt.includes("-m 'merge: 01 — x $(touch /tmp/p) it'\\''s'"), evil.by('01:worktree').prompt.includes('pnpm install --frozen-lockfile')],
        untidy: [st(untidy), /01 landed, tidy up by hand: .*worktree has untracked files/.test(untidy.out.brief), untidy.at('01:merge') < untidy.at('03:worktree')],
        doneDep: st(doneDep),
        config: [noAgent.out.handoff.status, noAgent.started.length, /agentTypes\.implementer is 'implementer'/.test(noAgent.out.handoff.blocker), /scout|reviewer/.test(noAgent.out.handoff.blocker), st(hasAgent),
          prose.out.handoff.status, prose.started.length, /neither \{branch\} nor a git merge/.test(prose.out.handoff.blocker),
          secret.out.plan.warnings.filter((w) => /names a secret file/.test(w)).length, plan.out.plan.warnings.length],
        titled: [titled.by('01:merge').prompt.includes("-m 'merge: 01 — Pi: x'"), /01 — 01/.test(JSON.stringify(titled.calls.map((c) => c.prompt)) + titled.out.brief)],
      }));
    })().catch((e) => console.log('THREW ' + e.stack));
  };
  const out = execFileSync('node', ['-e', `(${harness})(process.argv[1])`, path.join(ROOT, 'plugins/harness-loops/workflows/develop-spec.js')], { encoding: 'utf8' }).trim();
  if (out.startsWith('THREW')) throw new Error(`develop-spec throws when run — ${out.slice(6)}`);
  const r = JSON.parse(out);
  const want = {
    plan: [['[["01","02"],["03"]]', 0, 'blocked', true], 'without confirmed: true the run started a ticket, or the planned waves are wrong — the human approves the breakdown before any code'],
    full: [['01:done 02:done 03:done', true, 2, 1, 'complete', true, 2], 'a dependent started before its blocker merged, the slots or the one-merge queue were not honoured, or the brief/final review is missing'],
    reject: [['01:blocked 02:done 03:ready-for-agent', false, 'blocked', true, true, true], "a blocked ticket's dependent started, the rest of the graph stopped, the ticket was not marked blocked, or the brief does not say who waits on what"],
    migration: [[1, '01:done 02:done 03:done', '[["01","03"],["02"]]'], 'two tickets that add a migration ran in the same wave'],
    dirty: [['blocked', 0], "a waves run started over the user's uncommitted work — it merges into that checkout"],
    serial: [1, 'maxParallel: 1 still ran two tickets at once'],
    cycle: [['blocked', 0, 2], 'a dependency cycle was not named as tickets that can never start'],
    mergeFail: [['01:blocked 02:done 03:ready-for-agent', true, false], 'an approved ticket that did not merge was counted as done, or its dependent started'],
    seams: [[true, false, true, true, true], "a ticket's ## Seams did not reach its analyst as agreed seams, its seats do not work in the ticket's worktree, or a kept branch is not reused on retry"],
    perRun: [['01:done 02:done 03:done', true, true], "a per-run seams key reached the tickets (propose would stop each one), or integrate's {branch} was not filled"],
    dupes: [['blocked', 0, true], 'two tickets with one id ran as one — the second would be reported landed without running'],
    quoted: [[true, true], "a ticket title reaches the merge seat's shell unquoted (its $(…) would run), or worktreeSetup did not reach the new worktree"],
    untidy: [['01:done 02:done 03:done', true, true], 'a merge that landed was reported not merged because its worktree could not be removed'],
    doneDep: ['01:done 02:done', 'a ticket already done did not count as a met blocker'],
    config: [['blocked', 0, true, false, '01:done 02:done 03:done', 'blocked', 0, true, 1, 0], 'a config that cannot work was found after the run started: an agent type the session cannot run, an integrate that is a note and not a merge command, or a worktreeSetup that copies a secret (or a config that can work was refused)'],
    titled: [[true, false], 'a heading that starts with its id is said twice ("01 — 01 — Pi") in the merge message or the brief, as in the first pilot'],
  };
  for (const [k, [v, why]] of Object.entries(want)) {
    if (JSON.stringify(r[k]) !== JSON.stringify(v)) throw new Error(`${why} (got ${JSON.stringify(r[k])})`);
  }
  return 'plan before code · frontier recomputed per merge · 2 slots · 1 migration · 1 merge at a time · blocked → dependents wait · dirty checkout refused · built file current';
});

// What stopped tickets in the waves runs of 2026-10-10 → 11-26 was mostly not their code: a preflight that is red or
// skips checks in any fresh worktree (11 tickets, each found after a full implement-and-review), setup failures that
// left empty worktrees, branches and tickets committed as blocked (8), and merge conflicts between tickets in flight (5).
//
// Negative controls (2026-11-26, each applied to workflow-src/develop-spec.js and rebuilt, observed, reverted — all exit 1):
//   the baseline stop made `if (false)` ................ "a preflight that is red in a fresh worktree did not stop the run before any implementer, …" (got ["01:done 02:done 03:ready-for-agent",2,1,0,false,true,true,false])
//   the unlisted-skip branch made `else if (false)` .... "a baseline that skips checks outside allowSkipped let the tickets run …" (got [3,false,"01:done 02:done 03:done"])
//   the fresh-worktree condition made `true` ........... "baselinePreflight: false, a reused worktree or a baseline seat that returned nothing must not stop the run" (got [0,…,1,"01:not-started 02:not-started 03:ready-for-agent",…])
//   tidy() never called ................................ "… or it left tickets marked blocked or worktrees behind" (got […,0,1,0,false,true,true,true])
//   a failed setup marked blocked, as before ........... "a ticket whose worktree could not be set up was committed as blocked, …" (got ["01:blocked 02:done 03:done",1,0,0,false])
//   the conflict attempt made `if (false)` ............. "a merge conflict did not get one resolution attempt in the ticket worktree, …" (got ["01:done 02:blocked 03:done",1,false,false,…])
//   a failed resolution merged anyway .................. same message (got […,"01:done 02:done 03:done",2,0])
//   the scheduler ignoring baselineProblem ............. "a preflight that is red … did not stop the run …" (got ["01:not-started 02:not-started 03:not-started",…])
//   a dead baseline seat treated as red ................ "baselinePreflight: false, a reused worktree or a baseline seat that returned nothing must not stop the run" (got […,"01:not-started 02:not-started 03:ready-for-agent"])
// Negative controls (2026-11-29, same method — all exit 1 with "a resumed run started a ticket whose file already says done …"):
//   the landed return made `if (false)`, the worktree seat's done check reworded, the mark seat's done guard reworded,
//   and already-done not counted as done for the frontier.
check('develop-spec plumbing: a red baseline preflight stops before any implementer, a ticket that never started leaves nothing, one conflict resolution', () => {
  const harness = (file) => {
    const src = require('fs').readFileSync(file, 'utf8').replace(/^export /m, '');
    const AsyncFn = Object.getPrototypeOf(async function () {}).constructor;
    const T = (id, o = {}) => ({ id, file: `${id}-x.md`, title: `T${id}`, status: 'ready-for-agent', blockedBy: [], migration: false, seams: [], ...o });
    const pf = (exitCode, skipped = []) => ({ exitCode, skipped, failedCheck: exitCode ? 'typecheck' : null, tail: exitCode ? 'error TS2307: cannot find module x' : 'ok' });
    const run = async (args, opt = {}) => {
      const calls = []; const merges = {};
      const tickets = opt.tickets ?? [T('01'), T('02'), T('03')];
      const agent = async (prompt, o) => {
        const l = String(o.label); calls.push({ l, prompt });
        if (l === 'read') return { root: '/r', branch: 'main', head: 'h0', dirty: [], agents: [], error: null, tickets };
        const [id, ...rest] = l.split(':'); const seat = rest.join(':');
        if (id === 'final') return '[PASS] a — x\nAPPROVED';
        // opt.landed: ticket files that already say done on disk while the read (replayed by a resume) still says ready.
        const onDisk = (opt.landed ?? []).includes(id);
        if (seat === 'worktree') return onDisk && /If it says done, the ticket landed/.test(prompt) ? { done: false, fresh: false, landed: true, note: '' }
          : opt.setupFail === id ? { done: false, fresh: true, note: 'pnpm install failed' } : { done: true, fresh: opt.fresh ?? true, note: '' };
        if (seat === 'baseline') return opt.baseline === undefined ? pf(0) : opt.baseline;
        if (seat === 'tidy') return { done: true, hash: null, note: '' };
        if (seat === 'mark') return onDisk && /If it already says done/.test(prompt) ? { done: false, hash: null, note: 'already done' } : { done: true, hash: 'k', note: '' };
        if (seat === 'resolve') return { done: opt.resolve === true, hash: null, note: opt.resolve ? '' : 'both sides rewrote a.ts' };
        if (seat === 'merge') {
          merges[id] = (merges[id] || 0) + 1;
          const fail = opt.conflict === id && merges[id] === 1;
          return { merged: !fail, hash: `m${id}`, cleaned: !fail, note: fail ? 'conflict in a.ts' : '' };
        }
        if (seat.startsWith('review') || seat.startsWith('spec')) return '[PASS] a — x\nAPPROVED';
        if (seat === 'preflight') return pf(0);
        if (seat === 'commit') return { committed: true, hash: `c${id}`, message: 'feat: x', note: '' };
        return 'x';
      };
      const out = await new AsyncFn('args', 'agent', 'log', 'phase', src)({ tickets: 'docs/tickets/prd-9', maxIter: 1, confirmed: true, ...args }, agent, () => {}, () => {});
      const n = (re) => calls.filter((c) => re.test(c.l)).length;
      return { out, calls, n, st: out.tickets.map((t) => `${t.id}:${t.status}`).join(' ') };
    };
    (async () => {
      const green = await run({});
      const red = await run({}, { baseline: pf(1) });
      const skip = await run({}, { baseline: pf(0, ['SKIP: stripe (no key)']) });
      const allowed = await run({ allowSkipped: ['stripe'] }, { baseline: pf(0, ['SKIP: stripe (no key)']) });
      const off = await run({ baselinePreflight: false }, { baseline: pf(1) });
      const reused = await run({}, { baseline: pf(1), fresh: false });
      const dead = await run({}, { baseline: null });
      const setup = await run({}, { setupFail: '01' });
      const fixed = await run({}, { conflict: '02', resolve: true });
      const unfixed = await run({}, { conflict: '02', resolve: false });
      // A resume (mtc-platform, 2026-11-25): 01 merged before the stop, the replayed read still says ready, 02 needs 01.
      const resumed = await run({}, { tickets: [T('01'), T('02', { blockedBy: ['01'] }), T('03')], landed: ['01'] });
      const onlyDone = await run({}, { tickets: [T('01')], landed: ['01'] });
      console.log(JSON.stringify({
        green: [green.st, green.n(/:baseline$/), green.out.handoff.status, green.calls.find((c) => c.l === '01:worktree').prompt.includes("reuse it and bring it up to date: `git -C '/r/.claude/worktrees/spec-prd-9-01' merge 'main'`")],
        red: [red.st, red.n(/:impl/), red.n(/:baseline$/), red.n(/:mark$/), red.n(/:tidy$/) >= 1, /nothing ran: the preflight .* fails in a fresh worktree/.test(red.out.handoff.blocker), /TS2307/.test(red.out.handoff.blocker), /Not started \(\d\)/.test(red.out.brief)],
        skip: [skip.n(/:impl/), /skips checks in a fresh worktree that allowSkipped does not name/.test(skip.out.handoff.blocker), allowed.st],
        optOut: [off.n(/:baseline$/), off.st, reused.n(/:baseline$/), reused.st, dead.st],
        setup: [setup.st, setup.n(/^01:mark$/), setup.n(/^01:tidy$/), setup.n(/^01:impl/), /01 did not start: worktree not ready: pnpm install failed/.test(setup.out.handoff.blocker)],
        conflict: [fixed.st, fixed.n(/^02:merge$/), /02 landed after a seat resolved a merge conflict/.test(fixed.out.brief), /keep BOTH intents/.test(fixed.calls.find((c) => c.l === '02:resolve')?.prompt || ''),
          unfixed.st, unfixed.n(/^02:merge$/), unfixed.n(/^02:mark$/)],
        resumed: [resumed.st, resumed.n(/^01:(?!worktree$)/), resumed.n(/^02:merge$/), /Already landed before this run \(1\)/.test(resumed.out.brief),
          /If it already says done/.test(unfixed.calls.find((c) => c.l === '02:mark')?.prompt || ''), onlyDone.out.handoff.status],
      }));
    })().catch((e) => console.log('THREW ' + e.stack));
  };
  const out = execFileSync('node', ['-e', `(${harness})(process.argv[1])`, path.join(ROOT, 'plugins/harness-loops/workflows/develop-spec.js')], { encoding: 'utf8' }).trim();
  if (out.startsWith('THREW')) throw new Error(`develop-spec throws when run — ${out.slice(6)}`);
  const r = JSON.parse(out);
  const ALL = '01:done 02:done 03:done';
  const want = {
    green: [[ALL, 1, 'complete', true], 'a green baseline stopped the run, the baseline preflight ran more than once, or a kept worktree is resumed without what landed since (the Pi loop learned this in e6dd54a)'],
    red: [['01:not-started 02:not-started 03:ready-for-agent', 0, 1, 0, true, true, true, true], 'a preflight that is red in a fresh worktree did not stop the run before any implementer, or it left tickets marked blocked or worktrees behind'],
    skip: [[0, true, ALL], 'a baseline that skips checks outside allowSkipped let the tickets run (none could finish), or a declared skip stopped the run'],
    optOut: [[0, ALL, 0, ALL, ALL], 'baselinePreflight: false, a reused worktree or a baseline seat that returned nothing must not stop the run'],
    setup: [['01:not-started 02:done 03:done', 0, 1, 0, true], 'a ticket whose worktree could not be set up was committed as blocked, or its empty worktree was not removed, or the other tickets stopped'],
    conflict: [[ALL, 2, true, true, '01:done 02:blocked 03:done', 1, 1], 'a merge conflict did not get one resolution attempt in the ticket worktree, the brief does not say the resolution was unreviewed, or a failed attempt was merged anyway'],
    resumed: [[ALL, 0, 1, true, true, 'complete'], 'a resumed run started a ticket whose file already says done (it gets committed as blocked over its own done), its dependents did not go on, the brief hides it, or the blocked mark can still overwrite a done'],
  };
  for (const [k, [v, why]] of Object.entries(want)) {
    if (JSON.stringify(r[k]) !== JSON.stringify(v)) throw new Error(`${why} (got ${JSON.stringify(r[k])})`);
  }
  return 'red or skipping baseline → stop before any implementer · never-started ticket → tidied, still ready-for-agent · conflict → one attempt, disclosed';
});

// Ticket verificacion-ci-panel/01, on the waves: a ticket whose reviews approve but whose preflight skips a check is not
// merged and not marked done — it was blocked before, but its reason read as the generic nextStep. Now the reason and the
// ticket's blocked line open with "NO VERIFICADA —".
//
// Negative control (2026-12-06, applied to workflow-src/develop-spec.js and rebuilt, observed, reverted — exit 1):
//   the not-verified reason back to blocker || nextStep .... "… its reason does not open with NO VERIFICADA (got […,false,false])"
check('develop-spec NO VERIFICADA: an approved ticket whose preflight skipped is blocked, never merged, its reason says NO VERIFICADA', () => {
  const harness = (file) => {
    const src = require('fs').readFileSync(file, 'utf8').replace(/^export /m, '');
    const AsyncFn = Object.getPrototypeOf(async function () {}).constructor;
    const T = (id) => ({ id, file: `${id}-x.md`, title: `T${id}`, status: 'ready-for-agent', blockedBy: [], migration: false, seams: [] });
    const calls = [];
    const agent = async (prompt, o) => {
      const l = String(o.label); calls.push({ l, prompt });
      if (l === 'read') return { root: '/r', branch: 'main', head: 'h0', dirty: [], agents: [], error: null, tickets: [T('01'), T('02')] };
      const [id, ...rest] = l.split(':'); const seat = rest.join(':');
      if (id === 'final') return '[PASS] a — x\nAPPROVED';
      if (seat === 'worktree') return { done: true, fresh: true, note: '' };
      if (seat === 'baseline') return { exitCode: 0, skipped: [], failedCheck: null, tail: '' };
      if (seat === 'preflight') return { exitCode: 0, skipped: id === '01' ? ['SKIP: stripe (no key)'] : [], failedCheck: null, tail: '' };
      if (seat === 'mark' || seat === 'tidy') return { done: true, hash: 'k', note: '' };
      if (seat === 'merge') return { merged: true, hash: `m${id}`, cleaned: true, note: '' };
      if (seat.startsWith('review') || seat.startsWith('spec')) return '[PASS] a — x\nAPPROVED';
      if (seat === 'commit') return { committed: true, hash: `c${id}`, message: 'feat: x', note: '' };
      return 'x';
    };
    (async () => {
      const out = await new AsyncFn('args', 'agent', 'log', 'phase', src)({ tickets: 'docs/tickets/prd-9', maxIter: 1, confirmed: true }, agent, () => {}, () => {});
      const t1 = out.tickets.find((t) => t.id === '01');
      const has = (l) => calls.some((c) => c.l === l);
      console.log(JSON.stringify([out.tickets.map((t) => `${t.id}:${t.status}`).join(' '), has('01:merge'), has('01:commit'), has('02:merge'),
        /^NO VERIFICADA — preflight skipped SKIP: stripe \(no key\)/.test(t1.reason ?? ''), /NO VERIFICADA — /.test(calls.find((c) => c.l === '01:mark')?.prompt ?? '')]));
    })().catch((e) => console.log('THREW ' + e.stack));
  };
  const out = execFileSync('node', ['-e', `(${harness})(process.argv[1])`, path.join(ROOT, 'plugins/harness-loops/workflows/develop-spec.js')], { encoding: 'utf8' }).trim();
  if (out.startsWith('THREW')) throw new Error(`develop-spec throws when run — ${out.slice(6)}`);
  const want = ['01:blocked 02:done', false, false, true, true, true];
  if (out !== JSON.stringify(want)) throw new Error(`an approved ticket whose preflight skipped was merged, committed or marked done, or its reason does not open with NO VERIFICADA (got ${out})`);
  return 'approved + skipped → blocked, no commit, no merge, reason and blocked line "NO VERIFICADA —" · the other ticket lands';
});

// develop-spec schedules what the tickets declare; it never decided the split. In the first 26 plans (2026-10-10 →
// 11-26) 50 of 78 waves held one ticket and 86 of 116 tickets waited on another, and no plan said so. The plan now
// states its shape, and on the plan run one seat says which `Blocked by:` lines look avoidable and what the waves
// would be without them. It suggests: the real waves never change because of it.
//
// Negative controls (2026-11-26, each applied to workflow-src/develop-spec.js and rebuilt, observed, reverted — all exit 1):
//   invented edges no longer filtered ............ "the dependency seat did not run once on the plan, an edge it invented was kept, or the what-if waves are wrong" (got [1,"sonnet","high",4,3,"03<-02 04<-01 03<-01",…])
//   the `confirmed !== true` guard removed ....... "the dependency seat ran on a confirmed run, …" (got [0,null,1,"complete",0,…])
//   the `dependencyReview !== false` guard removed  same message (got [1,{"reviewed":3,…},…])
//   the real waves planned without one blocker ... "the plan does not say how parallel it is …" (got ["[[\"01\",\"02\",\"03\",\"04\"]]",…])
//   chainOf() returning only the ticket .......... same message (got […,"… the longest chain is 01","01",true])
//   the what-if set to the real waves ............ "… or the what-if waves are wrong" (got […,"[[\"01\"],[\"02\",\"04\"],[\"03\"]]","4 ticket(s) in 3 wave(s), 1.3 per wave",false,true])
//   the migration clause dropped ................. "the plan does not say when migrations or maxParallel, not dependencies, are what keeps it serial"
check('develop-spec plan: it states how parallel it is, and a seat names the avoidable dependencies without changing the waves', () => {
  const harness = (file) => {
    const src = require('fs').readFileSync(file, 'utf8').replace(/^export /m, '');
    const AsyncFn = Object.getPrototypeOf(async function () {}).constructor;
    const T = (id, blockedBy = [], o = {}) => ({ id, file: `${id}-x.md`, title: `T${id}`, status: 'ready-for-agent', blockedBy, migration: false, seams: [], ...o });
    const E = (ticket, blocker, verdict) => ({ ticket, blocker, verdict, why: 'w', how: verdict === 'avoidable' ? '- f(x) — agreed' : null });
    const chain = () => [T('01'), T('02', ['01']), T('03', ['02']), T('04', ['01'])];
    const run = async (args, tickets, deps) => {
      const calls = [];
      const agent = async (prompt, o) => {
        const l = String(o.label); calls.push({ l, prompt, o });
        if (l === 'read') return { root: '/r', branch: 'main', head: 'h0', dirty: [], agents: [], error: null, tickets };
        if (l === 'deps') return deps;
        if (l.endsWith(':worktree')) return { done: true, fresh: false, note: '' };
        if (l.endsWith(':merge')) return { merged: true, hash: 'm', cleaned: true, note: '' };
        if (l.endsWith(':commit')) return { committed: true, hash: 'c', message: 'm', note: '' };
        if (l.endsWith(':preflight')) return { exitCode: 0, skipped: [], failedCheck: null, tail: '' };
        return '[PASS] a — x\nAPPROVED';
      };
      const out = await new AsyncFn('args', 'agent', 'log', 'phase', src)({ tickets: 'docs/tickets/prd-9', maxIter: 1, ...args }, agent, () => {}, () => {});
      return { out, deps: calls.filter((c) => c.l === 'deps') };
    };
    (async () => {
      const verdicts = { edges: [E('02', '01', 'needed'), E('03', '02', 'avoidable'), E('04', '01', 'avoidable'), E('03', '01', 'avoidable')] };
      const plan = await run({}, chain(), verdicts);
      const allNeeded = await run({}, chain(), { edges: [E('02', '01', 'needed'), E('03', '02', 'needed'), E('04', '01', 'needed')] });
      const dead = await run({}, chain(), null);
      const off = await run({ dependencyReview: false }, chain(), verdicts);
      const confirmed = await run({ confirmed: true }, chain(), verdicts);
      const flat = await run({}, [T('01'), T('02'), T('03')], verdicts);
      const migr = await run({ maxParallel: 1 }, [T('01', [], { migration: true }), T('02', [], { migration: true }), T('03')], verdicts);
      const P = plan.out.plan, R = P.dependencyReview;
      console.log(JSON.stringify({
        shape: [JSON.stringify(P.waves), P.parallelism.summary, P.parallelism.longestChain.join('>'), /4 ticket\(s\) in 3 wave\(s\)/.test(plan.out.nextStep)],
        review: [plan.deps.length, plan.deps[0]?.o.model, plan.deps[0]?.o.effort, R.reviewed, R.of, R.avoidable.map((e) => `${e.ticket}<-${e.blocker}`).join(' '), JSON.stringify(R.whatIf.waves), R.whatIf.summary,
          /2 of 3 dependencies look avoidable: without them, 4 ticket\(s\) in 2 wave\(s\), 2\.0 per wave instead of 4 ticket\(s\) in 3 wave\(s\)/.test(R.note), /When in doubt, answer needed/.test(plan.deps[0]?.prompt || '')],
        quiet: [allNeeded.out.plan.dependencyReview.whatIf, allNeeded.out.plan.dependencyReview.note, dead.out.plan.dependencyReview, JSON.stringify(dead.out.plan.waves)],
        skipped: [off.deps.length, off.out.plan.dependencyReview, confirmed.deps.length, confirmed.out.handoff.status, flat.deps.length, flat.out.plan.parallelism.summary],
        caps: [migr.out.plan.parallelism.summary],
      }));
    })().catch((e) => console.log('THREW ' + e.stack));
  };
  const out = execFileSync('node', ['-e', `(${harness})(process.argv[1])`, path.join(ROOT, 'plugins/harness-loops/workflows/develop-spec.js')], { encoding: 'utf8' }).trim();
  if (out.startsWith('THREW')) throw new Error(`develop-spec throws when run — ${out.slice(6)}`);
  const r = JSON.parse(out);
  const want = {
    shape: [['[["01"],["02","04"],["03"]]', '4 ticket(s) in 3 wave(s), 1.3 per wave; the longest chain is 01 → 02 → 03', '01>02>03', true], 'the plan does not say how parallel it is (tickets per wave, the longest chain), or does not say it where the human reads the next step'],
    review: [[1, 'sonnet', 'high', 3, 3, '03<-02 04<-01', '[["01","03","04"],["02"]]', '4 ticket(s) in 2 wave(s), 2.0 per wave', true, true], 'the dependency seat did not run once on the plan, an edge it invented was kept, or the what-if waves are wrong'],
    quiet: [[null, 'all 3 reviewed dependencies look needed', null, '[["01"],["02","04"],["03"]]'], 'with nothing avoidable, or a seat that returned nothing, the plan must stay as the tickets declare it'],
    skipped: [[0, null, 0, 'complete', 0, '3 ticket(s) in 1 wave(s), 3.0 per wave; the longest chain is 01; a wave is wider than maxParallel (2), so it runs in turns'], 'the dependency seat ran on a confirmed run, with dependencyReview: false, or with no dependency to review — or its suggestion changed the real waves'],
    caps: [['3 ticket(s) in 2 wave(s), 1.5 per wave; the longest chain is 01; 2 tickets add a migration and run one at a time; a wave is wider than maxParallel (1), so it runs in turns'], 'the plan does not say when migrations or maxParallel, not dependencies, are what keeps it serial'],
  };
  for (const [k, [v, why]] of Object.entries(want)) {
    if (JSON.stringify(r[k]) !== JSON.stringify(v)) throw new Error(`${why} (got ${JSON.stringify(r[k])})`);
  }
  return 'shape in the plan and the next step · avoidable dependencies named with a what-if · invented edges dropped · plan run only · real waves untouched';
});

// The wrapper is the one file the audit writes into every project, and the only route to the loop.
// workflow() does not expand `~` (probed 2026-10-10: "Workflow script file not found: ~/…"), so the
// wrapper names the copy by absolute path and falls back to the plugin's workflow by name. Only "not
// there" may fall through: a loop that fails inside must not be started a second time.
//
// Negative control (2026-10-10, reverted): the catch made unconditional — exit 1, "an error from inside
// the loop fell through to the next route — the seats would run twice".
// routeByJev hands the implementer's model to a classifier, and the corpus showed the dangerous error is
// the downgrade (opus work called haiku at p=0.99). So jev.js decideTier() caps it — one tier at most,
// never below sonnet — and the loop keeps the line-up, with the reason written down, on everything else: a
// confidence under the measured threshold, a tier the seat relays outside those rules, a tier that would make
// the reviewer review its own family, a dead seat, no key. The rules run as a pure function, the loop with
// stub seats, the CLI against the mock.
//
// Negative controls (2026-10-10 and 2026-10-11, each applied, observed, reverted — all exit 1):
//   the D25a clause dropped from the routing decision ................................................
//     "a routed fable implementer shares the reviewer's family — D25a outranks the router (got ["fable",false])"
//   decideTier() without the sonnet floor ...........................................................
//     "decideTier(sonnet ← haiku p=0.9): implementer sonnet, Jev haiku — got haiku, want null: never below sonnet"
check('develop-phase routeByJev: a downgrade goes one tier at most and never below sonnet, only at or above the threshold, never into the reviewer\'s family, and the run records why', () => {
  const cli = path.join(ROOT, 'plugins/harness-loops/scripts/jev.js');
  const { decideTier, ROUTE_TIER_THRESHOLD: T } = require(cli);
  const rules = [
    ['opus', 'haiku', 0.99, 'sonnet', 'one tier down at most'],
    ['opus', 'sonnet', 0.95, 'sonnet', 'a one-tier downgrade above the threshold'],
    ['sonnet', 'haiku', 0.9, null, 'never below sonnet'],
    ['fable', 'haiku', 0.95, 'opus', 'one tier down at most'],
    ['opus', 'fable', 0.95, 'fable', 'an upgrade is not capped'],
    ['opus', 'sonnet', 0.5, null, 'under the threshold nothing moves'],
    ['claude-opus-5-5', 'haiku', 0.95, 'sonnet', 'a full model id is read as its tier'],
    ['openrouter/acme/model-x', 'sonnet', 0.95, null, 'no Claude tier to route from'],
  ];
  for (const [configured, suggested, p, want, why] of rules) {
    const got = decideTier({ configured, suggested, p, threshold: 0.8 }).tier;
    if (got !== want) throw new Error(`decideTier(${configured} ← ${suggested} p=${p}): implementer ${configured}, Jev ${suggested} — got ${got}, want ${want}: ${why}`);
  }
  if (decideTier({ configured: 'opus', suggested: 'sonnet', p: 0.99, threshold: null }).tier !== null) throw new Error('with no measured threshold decideTier still routed');
  const harness = (file) => {
    const src = require('fs').readFileSync(file, 'utf8').replace(/^export /m, '');
    const AsyncFn = Object.getPrototypeOf(async function () {}).constructor;
    const pf = { exitCode: 0, skipped: [], failedCheck: null, tail: '' };
    const run = async (args, route) => {
      const calls = [];
      const agent = async (prompt, o) => {
        calls.push({ label: String(o.label), model: o.model, prompt });
        const l = String(o.label);
        return l === 'route' ? route : l === 'preflight' ? pf : l.startsWith('review') ? '[PASS] a — x\nAPPROVED' : l.startsWith('spec') ? '[PASS] s — x\nAPPROVED' : l === 'scout' ? 'B' : l === 'analyst' ? 'P' : 'impl';
      };
      const out = await new AsyncFn('args', 'agent', 'log', 'phase', src)({ task: 'T', maxIter: 1, routeByJev: true, ...args }, agent, () => {}, () => {});
      return { r: out.routing, impl: (calls.find((c) => c.label.startsWith('impl')) || {}).model, calls };
    };
    const ok = { enabled: true, suggested: 'haiku', p: 0.99, threshold: 0.8, tier: 'sonnet', reason: 'p=0.99 ≥ 0.8: haiku → sonnet (one tier down at most)', error: null };
    (async () => {
      const routed = await run({}, ok);
      const kept = await run({}, { ...ok, suggested: 'sonnet', p: 0.7, tier: null, reason: 'p=0.7 < threshold 0.8' });
      const relayed = await run({}, { ...ok, tier: 'haiku' });
      const family = await run({}, { ...ok, suggested: 'fable', tier: 'fable', reason: 'p=0.99 ≥ 0.8: fable' });
      const dead = await run({}, null);
      const off = await run({}, { ...ok, enabled: false, suggested: null, p: null, tier: null, reason: null, error: 'Jev off (no TYPESAFE_API_KEY)' });
      const unset = await run({ routeByJev: undefined }, ok);
      const custom = await run({ jevScript: '/opt/jev.js', task: 'two\nlines', models: { implementer: 'claude-opus-5-5' } }, ok);
      console.log(JSON.stringify({
        routed: [routed.impl, routed.r.decision, routed.r.configured, routed.r.suggested, /one tier down/.test(routed.r.reason), routed.calls[0].label, routed.calls[0].model],
        kept: [kept.impl, kept.r.decision, kept.r.reason],
        relayed: [relayed.impl, /outside jev\.js's rules/.test(relayed.r.reason)],
        family: [family.impl, /reviewer's family/.test(family.r.reason)],
        dead: [dead.impl, dead.r.decision],
        off: [off.impl, off.r.reason],
        unset: [unset.r, unset.calls.some((c) => c.label === 'route')],
        prompt: [custom.calls[0].prompt.includes("node /opt/jev.js route --configured claude-opus-5-5 <<'JEV_TASK_END'\ntwo\nlines\nJEV_TASK_END")],
      }));
    })().catch((e) => console.log('THREW ' + e.message));
  };
  const out = execFileSync('node', ['-e', `(${harness})(process.argv[1])`, path.join(ROOT, DEVELOP_PHASE)], { encoding: 'utf8' }).trim();
  if (out.startsWith('THREW')) throw new Error(`the develop-phase loop throws with routeByJev — ${out.slice(6)}`);
  const r = JSON.parse(out);
  const want = {
    routed: [['sonnet', 'jev', 'opus', 'haiku', true, 'route', 'haiku'], "jev.js's capped tier did not reach the implementer, or the route seat is not the first, haiku seat"],
    kept: [['opus', 'lineup', 'p=0.7 < threshold 0.8'], "a tier jev.js kept did not keep the line-up with jev.js's reason"],
    relayed: [['opus', true], 'a seat relaying haiku past the sonnet floor routed the implementer'],
    family: [['opus', true], "a routed fable implementer shares the reviewer's family — D25a outranks the router"],
    dead: [['opus', 'lineup'], 'a dead route seat did not fall back to the line-up'],
    off: [['opus', 'Jev off (no TYPESAFE_API_KEY)'], 'without a key the run did not keep the line-up and say why'],
    unset: [[null, false], 'routeByJev unset still ran the route seat — it is opt-in'],
    prompt: [[true], 'the route seat does not pass the configured implementer and the task on stdin to the configured jev.js'],
  };
  for (const [k, [v, why]] of Object.entries(want)) {
    if (JSON.stringify(r[k]) !== JSON.stringify(v)) throw new Error(`${why} (got ${JSON.stringify(r[k])})`);
  }
  const parse = (x) => { try { return JSON.parse(x.out); } catch { throw new Error(`jev.js route printed no JSON: ${x.out} ${x.err}`); } };
  const offCli = parse(runNode([cli, 'route', '--configured', 'opus'], jevEnv().env, 'rename the constant'));
  if (offCli.enabled !== false || !/Jev off/.test(offCli.error)) throw new Error(`jev.js route without a key: ${JSON.stringify(offCli)}`);
  const onCli = parse(runNode([cli, 'route', '--configured', 'opus'], jevEnv({ JEV_MOCK_FILE: jevMock('mock-router.json') }).env, 'rename the constant'));
  if (onCli.suggested !== 'sonnet' || onCli.p !== 0.62 || onCli.threshold !== T || onCli.tier !== (0.62 >= T ? 'sonnet' : null)) throw new Error(`jev.js route with the mock: ${JSON.stringify(onCli)}`);
  if (runNode([cli, 'route'], jevEnv().env, 'x').code !== 1) throw new Error('jev.js route without --configured did not refuse — the caps need the configured tier');
  return `caps: one tier down, sonnet floor, upgrades free · threshold ${T} · relayed haiku, reviewer's family, dead seat, no key → line-up with the reason · opt-in`;
});

check('develop-phase wrapper: config + per-run args reach the loop, a missing copy falls back, an inner error does not', () => {
  const tpl = read('plugins/harness-audit/skills/harness-audit/develop-phase-wrapper.js.tpl');
  const left = tpl.match(/__[A-Z]+__/g) || [];
  for (const ph of ['__LANG__', '__PREFLIGHT__', '__MODELS__', '__CONTEXT__', '__FORBIDDEN__', '__HOME__']) {
    if (!left.includes(ph)) throw new Error(`the wrapper template lost its ${ph} placeholder — SKILL.md Step 4b tells the audit to fill it`);
  }
  const src = tpl.replace('__LANG__', 'fr').replace('__PREFLIGHT__', 'pnpm preflight')
    .replace('__MODELS__', "{ reviewer: 'fable', implementer: 'opus' }").replace('__CONTEXT__', "['STATUS.md']")
    .replace('__FORBIDDEN__', "['wrangler deploy']").replace('__HOME__', '/home/u').replace(/^export /m, '');
  if (/__[A-Z]+__/.test(src)) throw new Error(`the wrapper template has an undocumented placeholder: ${src.match(/__[A-Z]+__/)[0]}`);
  const harness = (code) => {
    const AsyncFn = Object.getPrototypeOf(async function () {}).constructor;
    const run = async (args, impl) => {
      const tried = [];
      const workflow = async (ref, a) => { tried.push(typeof ref === 'string' ? ref : ref.scriptPath); return impl(ref, a, tried.length); };
      try { return { out: await new AsyncFn('args', 'workflow', code)(args, workflow), tried }; }
      catch (e) { return { threw: e.message, tried }; }
    };
    const notFound = (ref) => { throw new Error(typeof ref === 'string' ? `workflow('${ref}'): no workflow with that name` : `Workflow script file not found: ${ref.scriptPath}`); };
    (async () => {
      const direct = await run({ task: 'T', models: { reviewer: 'openrouter/x/y' } }, (ref, a) => a);
      const str = await run('just a task', (ref, a) => a);
      const json = await run('{"task": "from json", "maxIter": 2}', (ref, a) => a);
      const fallback = await run({ task: 'T' }, (ref, a, n) => (n === 1 ? notFound(ref) : { via: ref }));
      const unreadable = (ref) => { throw new Error(`workflow({scriptPath: '${ref.scriptPath}'}): scriptPath must be a script path this tool returned, or a file you can already read (the working directory or a directory you have added)`); };
      const outside = await run({ task: 'T' }, (ref, a, n) => (n < 3 ? (n === 1 ? notFound(ref) : unreadable(ref)) : { via: ref }));
      const none = await run({ task: 'T' }, notFound);
      const inner = await run({ task: 'T' }, () => { throw new Error('agent crashed inside the loop'); });
      const waves = await run({ tickets: 'docs/tickets/prd-9', confirmed: true }, (ref, a, n) => (n < 3 ? notFound(ref) : { via: ref, a }));
      console.log(JSON.stringify({
        merged: [direct.out.lang, direct.out.preflight, direct.out.task, direct.out.models.reviewer, direct.out.models.implementer, direct.out.forbidden[0]],
        path: direct.tried,
        str: str.out.task,
        json: [json.out.task, json.out.maxIter],
        fallback: [fallback.out && fallback.out.via && fallback.out.via.scriptPath, fallback.tried.length],
        outside: [outside.out && outside.out.via, outside.tried.length],
        none: none.out && none.out.handoff.status,
        inner: [Boolean(inner.threw), inner.tried.length],
        waves: [waves.tried, waves.out && waves.out.a.tickets, waves.out && waves.out.a.lang, direct.tried[0]],
      }));
    })().catch((e) => console.log('THREW ' + e.message));
  };
  const out = execFileSync('node', ['-e', `(${harness})(${JSON.stringify(src)})`], { encoding: 'utf8' }).trim();
  if (out.startsWith('THREW')) throw new Error(`the wrapper throws — ${out.slice(6)}`);
  const r = JSON.parse(out);
  const want = {
    merged: [['fr', 'pnpm preflight', 'T', 'openrouter/x/y', 'opus', 'wrangler deploy'], 'config and per-run args are not merged (run args win, models merge key by key)'],
    path: [['.claude/harness/develop-phase.js'], "the first route is not the project's own copy — the only one every session can read"],
    str: ['just a task', 'a string arg did not become the task'],
    json: [['from json', 2], 'args passed as a JSON string were read as the task instead of as args'],
    fallback: [['/home/u/.claude/harness/develop-phase.js', 2], 'a missing project copy did not fall back to the copy under $HOME'],
    outside: [['harness-loops:develop-phase', 3], 'a copy the session may not read did not fall back to the plugin workflow'],
    none: ['blocked', 'with neither route the wrapper did not return a blocked handoff'],
    inner: [[true, 1], 'an error from inside the loop fell through to the next route — the seats would run twice'],
    waves: [[['.claude/harness/develop-spec.js', '/home/u/.claude/harness/develop-spec.js', 'harness-loops:develop-spec'], 'docs/tickets/prd-9', 'fr', '.claude/harness/develop-phase.js'],
      "args with tickets did not route to develop-spec through the same three places with the project's config, or a plain run left develop-phase"],
  };
  for (const [k, [v, why]] of Object.entries(want)) {
    if (JSON.stringify(r[k]) !== JSON.stringify(v)) throw new Error(`${why} (got ${JSON.stringify(r[k])})`);
  }
  return 'placeholders documented · run args override config · project copy, then $HOME copy, then plugin name · falls through on not-found and on unreadable · blocked when none · inner error never retried';
});

// Negative controls for the stale-wrapper notice (2026-10-15, each applied to sync-workflows.js, observed, reverted —
// all exit 1): notice() always null ("the stale-wrapper notice is wrong: {\"fork\":false,…}"); every unmarked wrapper
// read as v1 ("…\"unmarkedCurrent\":\"harness-loops: …"); WRAPPER_VERSION bumped alone ("bump both together").
check('sync-workflows keeps the stable copy equal to the shipped loop, and only rewrites it when it differs', () => {
  const hook = path.join(ROOT, 'plugins/harness-loops/scripts/hooks/sync-workflows.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-sync-'));
  const env = { PATH: process.env.PATH, HOME: dir, HARNESS_WORKFLOWS_DIR: path.join(dir, 'harness') };
  const start = read('scripts/fixtures/hooks/session-start.json');
  const target = path.join(dir, 'harness', 'develop-phase.js');
  try {
    execFileSync('node', [hook], { input: start, env, stdio: 'pipe' });
    if (fs.readFileSync(target, 'utf8') !== read(DEVELOP_PHASE)) throw new Error('first session start did not copy the loop');
    if (fs.readFileSync(path.join(dir, 'harness', 'jev.js'), 'utf8') !== read('plugins/harness-loops/scripts/jev.js')) {
      throw new Error("jev.js was not copied next to the loop — routeByJev's seat runs ~/.claude/harness/jev.js");
    }
    if (fs.readFileSync(path.join(dir, 'harness', 'ui-check.js'), 'utf8') !== read('plugins/harness-loops/scripts/ui-check.js')) {
      throw new Error("ui-check.js was not copied next to the loop — uiCheck's seat runs ~/.claude/harness/ui-check.js");
    }
    const before = fs.statSync(target).mtimeMs;
    execFileSync('node', [hook], { input: start, env, stdio: 'pipe' });
    if (fs.statSync(target).mtimeMs !== before) throw new Error('an identical copy was rewritten — every session start would touch it');
    fs.writeFileSync(target, '// stale');
    execFileSync('node', [hook], { input: start, env, stdio: 'pipe' });
    if (fs.readFileSync(target, 'utf8') !== read(DEVELOP_PHASE)) throw new Error('a stale copy was not replaced — a plugin update would never reach the projects');
    const leftovers = fs.readdirSync(path.join(dir, 'harness')).filter((f) => f.endsWith('.tmp'));
    if (leftovers.length) throw new Error(`temp files left behind: ${leftovers.join(', ')}`);
    const out = execFileSync('node', [hook], { input: read('scripts/fixtures/hooks/other-event.json'), env, encoding: 'utf8' });
    if (out !== '') throw new Error('the hook printed something — it must stay silent');
    // A project whose develop-phase is a wrapper gets its own copy (the one every session may read), ignored by git.
    const proj = path.join(dir, 'proj');
    const plain = path.join(dir, 'plain');
    fs.mkdirSync(path.join(proj, '.claude', 'workflows'), { recursive: true });
    fs.mkdirSync(path.join(plain, '.claude', 'workflows'), { recursive: true });
    fs.writeFileSync(path.join(proj, '.claude', 'workflows', 'develop-phase.js'), 'for (const ref of GLOBAL) { await workflow(ref, merged) }');
    fs.writeFileSync(path.join(plain, '.claude', 'workflows', 'develop-phase.js'), '// a fork: the loop itself');
    for (const cwd of [proj, plain]) {
      execFileSync('node', [hook], { input: JSON.stringify({ hook_event_name: 'SessionStart', source: 'startup', cwd }), env, stdio: 'pipe' });
    }
    if (fs.readFileSync(path.join(proj, '.claude', 'harness', 'develop-phase.js'), 'utf8') !== read(DEVELOP_PHASE)) throw new Error('a project with a wrapper got no copy of the loop it can read');
    if (!/^\*$/m.test(fs.readFileSync(path.join(proj, '.claude', 'harness', '.gitignore'), 'utf8'))) throw new Error("the project copy is not ignored by git — someone's git add -A would commit it");
    if (fs.existsSync(path.join(plain, '.claude', 'harness'))) throw new Error('a project without a wrapper got a copy it never asked for');
    // The one thing it says: a forked loop, or a wrapper older than the template, gets one line asking the session to
    // offer the update; a current wrapper, or a project with no develop-phase, gets nothing.
    const say = (name, body) => {
      const cwd = path.join(dir, name);
      if (body !== null) { fs.mkdirSync(path.join(cwd, '.claude', 'workflows'), { recursive: true }); fs.writeFileSync(path.join(cwd, '.claude', 'workflows', 'develop-phase.js'), body); } else fs.mkdirSync(cwd, { recursive: true });
      const o = execFileSync('node', [hook], { input: JSON.stringify({ hook_event_name: 'SessionStart', source: 'startup', cwd }), env, encoding: 'utf8' });
      return o ? JSON.parse(o).hookSpecificOutput.additionalContext : '';
    };
    const tpl = read('plugins/harness-audit/skills/harness-audit/develop-phase-wrapper.js.tpl');
    const tplVersion = Number((tpl.match(/harness wrapper v(\d+)/) || [])[1]);
    if (tplVersion !== require(hook).WRAPPER_VERSION) throw new Error(`the template says "harness wrapper v${tplVersion}" and sync-workflows expects v${require(hook).WRAPPER_VERSION} — bump both together`);
    fs.mkdirSync(path.join(dir, '.agents', 'harness-migrations', 'v1-ready'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.agents', 'harness-migrations', 'v1-ready', 'develop-phase.js'), '// prepared');
    const said = {
      fork: /forked copy/.test(say('fork', '// a fork: the loop itself')),
      v1: /older than the harness-audit template/.test(say('v1', 'for (const ref of GLOBAL) { await workflow(ref, merged) }')),
      ready: say('v1-ready', 'for (const ref of GLOBAL) { await workflow(ref, merged) }').includes(path.join(dir, '.agents', 'harness-migrations', 'v1-ready', 'develop-phase.js')),
      markedOld: /older than/.test(say('marked', '// harness wrapper v1\nconst NAME = merged.tickets ? "develop-spec" : "develop-phase"; await workflow(ref, merged)')),
      current: say('current', tpl),
      unmarkedCurrent: say('unmarked', "const NAME = merged.tickets ? 'develop-spec' : 'develop-phase'; await workflow(ref, merged)"),
      none: say('none', null),
    };
    const wantSaid = { fork: true, v1: true, ready: true, markedOld: true, current: '', unmarkedCurrent: '', none: '' };
    if (JSON.stringify(said) !== JSON.stringify(wantSaid)) throw new Error(`the stale-wrapper notice is wrong: ${JSON.stringify(said)} — want a line for a fork, an old wrapper (naming a prepared file when one exists) and an explicit older version; nothing for a current wrapper or no develop-phase`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return 'copies on first start · leaves an identical copy alone · replaces a stale one · atomic · project copy only behind a wrapper, git-ignored · one line for a fork or an older wrapper, nothing otherwise';
});

// The dedupe's thresholds were chosen, not measured; the eval is what measures them. Offline this
// asserts the eval's own arithmetic: a corpus that stays well-formed and balanced, exit 3 without a
// key (nothing measured is not a pass), a classifier that carries everything → exit 1 naming the
// hidden new blockers, one that carries nothing → exit 0 with the missed restatements listed.
//
// Negative controls (2026-09-22, each applied, observed, reverted — all exit 1):
//   the eval's bar() stripped of the blocker rule ..................................................
//     "at p=0.90 the eval carried a new blocker — it lost the 0.95 blocker bar loop-gate applies"
//   two corpus cases put on the same critic + file .................................................
//     "corpus invalid: cases[26] (c27) shares critic + file with another case"
check('jev dedupe eval: corpus balanced, exit 3 without a key, exit 1 when a new blocker is hidden', () => {
  const script = path.join(ROOT, 'benchmarks/jev_dedupe_eval.js');
  mustExist('benchmarks/jev_dedupe_eval.js');
  mustExist('benchmarks/jev-dedupe/corpus.json');
  const { validateCorpus } = require(script);
  const corpus = JSON.parse(read('benchmarks/jev-dedupe/corpus.json'));
  const errors = validateCorpus(corpus);
  if (errors.length) throw new Error(`corpus invalid: ${errors[0]}`);
  const restated = corpus.cases.filter((c) => c.restates !== null);
  const fresh = corpus.cases.filter((c) => c.restates === null);
  if (restated.length < 10 || fresh.length < 10) throw new Error(`corpus too lopsided to measure both errors: ${restated.length} restated / ${fresh.length} new (need ≥10 each)`);
  const newBlockers = fresh.filter((c) => c.current.severity === 'blocker').length;
  if (newBlockers < 4) throw new Error(`only ${newBlockers} new blockers — the error that matters needs ≥4 chances to happen`);
  const off = runNode([script], jevEnv().env);
  if (off.code !== 3 || !/NOT MEASURED/.test(off.out)) throw new Error(`without a key the eval exited ${off.code}: ${off.out.trim()}`);
  const all = runNode([script], jevEnv({ JEV_MOCK_FILE: jevMock('mock-noul.json') }).env);
  if (all.code !== 1 || !/VERDICT: FAIL/.test(all.out) || !/c04 blocker/.test(all.out)) throw new Error(`a classifier that carries everything did not fail the eval: exit ${all.code}`);
  // p = 0.90 everywhere sits between the two bars: every non-blocker is carried, no blocker is. If the
  // eval ever drops the blocker bar, c04 shows up in the hidden list.
  const mid = runNode([script], jevEnv({ JEV_MOCK_FILE: jevMock('mock-090.json') }).env);
  if (mid.code !== 1 || !/c05 major/.test(mid.out)) throw new Error(`at p=0.90 the eval did not hide the new majors it should: exit ${mid.code}`);
  if (/c04 blocker|c06 blocker|c12 blocker/.test(mid.out)) throw new Error('at p=0.90 the eval carried a new blocker — it lost the 0.95 blocker bar loop-gate applies');
  const none = runNode([script], jevEnv({ JEV_MOCK_FILE: jevMock('mock-dedupe.json') }).env);
  if (none.code !== 0 || !/VERDICT: PASS/.test(none.out) || !/MISSED at loop-gate/.test(none.out)) throw new Error(`a classifier that carries nothing did not pass with its misses listed: exit ${none.code}`);
  return `${corpus.cases.length} cases (${restated.length} restated / ${fresh.length} new, ${newBlockers} new blockers) · off → 3 · carry-all → 1 · p=0.90 hides majors, never blockers · carry-none → 0`;
});

check('jev dedupe eval — live, against api.typesafe.ai', () => {
  if (process.env.JEV_LIVE !== '1') skip('set JEV_LIVE=1 (and a TYPESAFE_API_KEY) to measure the dedupe thresholds live');
  if (!require(path.join(ROOT, 'plugins/harness-loops/scripts/jev.js')).isEnabled()) skip('no TYPESAFE_API_KEY — nothing to measure');
  const r = runNode([path.join(ROOT, 'benchmarks/jev_dedupe_eval.js')], process.env);
  const verdict = (r.out.match(/^VERDICT: .*$/m) || [''])[0];
  if (r.code !== 0) throw new Error(verdict || `eval exited ${r.code}: ${r.err.trim()}`);
  return verdict.replace(/^VERDICT: /, '');
});

// The router eval decides whether routeByJev may act, so its arithmetic is pinned offline: the corpus stays
// labelled against the frozen skill snapshot and wide enough to measure every tier; without a key it
// measures nothing (exit 3); it always runs two passes; a mock that answers "sonnet, p=0.62" to everything
// scores exactly the sonnet rows and is not routable. The threshold is the CUMULATIVE reading — the lowest
// cut-off whose kept predictions (≥ MIN_N) reach 0.9 together, the decision "route everything above p" —
// and two passes combine to the higher one. Downgrades replay jev.js decideTier(), and no downgrade at all
// (fewer than MIN_N) is no evidence for routing.
//
// Negative control (2026-10-11, applied, observed, reverted — exit 1):
//   sweep() back to the holds-from-there-on reading (threshold = holdThreshold) .........................
//     "the threshold is not the cumulative one — 'route everything above p' keeps 37/39 at 0.4 (got none)"
check('jev router eval: corpus labelled against the snapshot, two passes, cumulative threshold, capped downgrades scored', () => {
  const script = path.join(ROOT, 'benchmarks/jev_router_eval.js');
  for (const f of ['benchmarks/jev_router_eval.js', 'benchmarks/fixtures/router_corpus.jsonl', 'benchmarks/fixtures/router_skills.json']) mustExist(f);
  const { readCorpus, validate: validateCorpus, sweep, downgrades, combine, evaluate } = require(script);
  const rows = readCorpus(path.join(ROOT, 'benchmarks/fixtures/router_corpus.jsonl'));
  const errors = validateCorpus(rows, JSON.parse(read('benchmarks/fixtures/router_skills.json')));
  if (errors.length) throw new Error(`corpus invalid: ${errors[0]}`);
  const tiers = Object.fromEntries(Object.keys(require(path.join(ROOT, 'plugins/harness-loops/scripts/jev.js')).TIERS).map((t) => [t, rows.filter((r) => r.tier === t).length]));
  if (Object.values(tiers).some((n) => n < 10)) throw new Error(`a tier has fewer than 10 rows: ${JSON.stringify(tiers)}`);
  const withSkill = rows.filter((r) => r.skill !== 'none').length;
  if (withSkill < 15 || rows.length - withSkill < 15) throw new Error(`skill/none too lopsided: ${withSkill}/${rows.length - withSkill}`);
  const off = runNode([script], jevEnv().env);
  if (off.code !== 3 || !/NOT MEASURED/.test(off.out)) throw new Error(`without a key the eval exited ${off.code}: ${off.out.trim()}`);
  const mock = runNode([script], jevEnv({ JEV_MOCK_FILE: jevMock('mock-router.json') }).env);
  const sonnet = ((100 * tiers.sonnet) / rows.length).toFixed(1);
  if (mock.code !== 1 || !mock.out.includes(`× 2 passes`) || !mock.out.includes(`TIER top-1 ${sonnet}% [${sonnet}%–${sonnet}%]`) || !/VERDICT: NOT ROUTABLE/.test(mock.out)) {
    throw new Error(`a mock that always answers sonnet did not score ${sonnet}% over two passes and stay unroutable: exit ${mock.code} ${mock.out.split('\n')[1] || mock.err.trim()}`);
  }
  const mk = (spec, label = 'opus') => {
    const rs = []; const ps = [];
    for (const [n, p, right] of spec) for (let i = 0; i < n; i++) { rs.push({ tier: label }); ps.push({ tier: { choice: right ? label : 'haiku', p } }); }
    return [rs, ps];
  };
  // a: 5 wrong at 0.35, 10 right at 0.5, 9 right at 0.97, 1 wrong at 0.995 → 0.3 keeps 19/25, 0.4 keeps 19/20.
  // b: 5 wrong at 0.35, 30 right at 0.5, 7 right and 2 wrong at 0.97 → 0.4 keeps 37/39 (95%), yet 0.6 and up
  //    keep 7/9: cumulative 0.4, holds-from-there-on none. c: only 4 predictions ever clear 0.4 → none.
  const th = (spec) => sweep(...mk(spec), 'tier', false);
  const a = th([[5, 0.35, false], [10, 0.5, true], [9, 0.97, true], [1, 0.995, false]]);
  const b = th([[5, 0.35, false], [30, 0.5, true], [7, 0.97, true], [2, 0.97, false]]);
  const c = th([[10, 0.35, false], [4, 0.995, true]]);
  if (!a.threshold || a.threshold.t !== 0.4) throw new Error(`19 of 20 right from 0.4 up gave threshold ${a.threshold && a.threshold.t}, expected 0.4`);
  if (!b.threshold || b.threshold.t !== 0.4) throw new Error(`the threshold is not the cumulative one — 'route everything above p' keeps 37/39 at 0.4 (got ${b.threshold ? b.threshold.t : 'none'})`);
  if (b.holdThreshold !== null) throw new Error('the holds-from-there-on reading accepted a cut-off that drops to 78% above it');
  if (c.threshold !== null) throw new Error(`a cut-off with fewer than MIN_N predictions vouched for routing (${c.threshold.t})`);
  // Downgrades from opus at threshold 0.8: haiku→sonnet on a haiku task (right), haiku→sonnet on an opus task
  // (wrong), sonnet on a sonnet task (right); under the threshold, the configured tier and an upgrade are not scored.
  const dRows = ['haiku', 'opus', 'sonnet', 'opus', 'fable', 'opus'].map((tier, i) => ({ id: `d${i}`, tier }));
  const dPreds = [['haiku', 0.9], ['haiku', 0.99], ['sonnet', 0.85], ['sonnet', 0.7], ['fable', 0.9], ['opus', 0.95]].map(([choice, p]) => ({ tier: { choice, p } }));
  const d = downgrades(dRows, dPreds, 0.8);
  if (d.decisions !== 3 || d.right !== 2 || d.upgrades !== 1 || d.wrong[0].id !== 'd1') throw new Error(`downgrade replay wrong: ${JSON.stringify({ decisions: d.decisions, right: d.right, upgrades: d.upgrades })}`);
  // Two passes: thresholds 0.4 and 0.5 combine to 0.5; all-sonnet tasks routed down from opus → routable.
  // A corpus Jev reads perfectly but never downgrades has no evidence for the caps → not routable.
  const pass = (spec, label) => {
    const [rs, ps] = mk(spec, label);
    const full = rs.map((r, i) => ({ ...r, id: `x${i}`, skill: 'none' }));
    return [full, evaluate(full, { none: 'x' }, ps.map((p) => ({ ...p, skill: { choice: 'none', p: 1 }, ms: 1 })))];
  };
  const [r1, e1] = pass([[5, 0.35, false], [20, 0.5, true]], 'sonnet');
  const [, e2] = pass([[5, 0.45, false], [20, 0.55, true]], 'sonnet');
  const both = combine(r1, [e1, e2]);
  if (both.threshold !== 0.5 || !both.routable) throw new Error(`two passes at 0.4 and 0.5 gave threshold ${both.threshold}, routable ${both.routable} — want 0.5, routable`);
  const [r3, e3] = pass([[20, 0.9, true]], 'opus');
  if (combine(r3, [e3, e3]).routable) throw new Error('no downgrade at all counted as evidence that downgrades are safe');
  return `${rows.length} prompts (${Object.entries(tiers).map(([t, n]) => `${t} ${n}`).join(' / ')} · ${withSkill} with a skill) · off → 3 · always-sonnet → ${sonnet}% ×2, not routable · cumulative threshold, higher pass wins · downgrades replayed`;
});

check('jev router eval — live, against api.typesafe.ai', () => {
  if (process.env.JEV_LIVE !== '1') skip('set JEV_LIVE=1 (and a TYPESAFE_API_KEY) to measure the router live');
  if (!require(path.join(ROOT, 'plugins/harness-loops/scripts/jev.js')).isEnabled()) skip('no TYPESAFE_API_KEY — nothing to measure');
  const r = runNode([path.join(ROOT, 'benchmarks/jev_router_eval.js')], process.env);
  const verdict = (r.out.match(/^VERDICT: .*$/m) || [''])[0];
  if (r.code === 2 || r.code === 3 || !verdict) throw new Error(verdict || `eval exited ${r.code}: ${r.err.trim()}`);
  return verdict.replace(/^VERDICT: /, '');
});

// develop-phase-pi.js holds the loop in code, so the loop is tested with a fake `pi` on PATH that answers
// per seat (HARNESS_SEAT) — no network, no model. Each run gets its own git repo; the seats' prompts stay in
// the run dir (<seat>.prompt.md), so a check reads what each seat was told.
const piLoop = () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dp-pi-'));
  const bin = path.join(tmp, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'pi'), `#!/bin/sh
for a in "$@"; do case "$a" in @*) P="\${a#@}" ;; esac; done
case "$HARNESS_SEAT" in
  scout) echo "brief: sum.js:1" ;;
  analyst) if [ -n "$FAKE_BLOCK" ]; then echo "$FAKE_BLOCK: falta decidir";
    elif [ -n "$FAKE_SEAMS" ]; then printf '1. sum.js\\n**SEAMS**:\\n- sum() — devuelve 2\\n- node sum.js — imprime 2\\n\\nRiesgos: x\\n';
    else echo "1. sum.js"; fi ;;
  implementer-*) if [ -n "$FAKE_CONN_ERR" ]; then echo '{"type":"message_end","message":{"role":"assistant","content":[],"errorMessage":"Connection error."}}'; exit 0; fi
    if [ -n "$FAKE_DIE_ONCE" ] && [ ! -f "$FAKE_DIE_ONCE" ]; then touch "$FAKE_DIE_ONCE"; exit 0; fi
    if grep -q 'preflight del proyecto FALLÓ' "$P"; then touch fixed.txt; fi
    echo "module.exports = 2;" > sum.js; echo "sum.js cambiado" ;;
  reviewer-*) if [ "$FAKE_REJECT_NOFAIL" = "code" ]; then printf 'RECHAZADO\\n'; else printf '[PASS] a — x\\n**APROBADO**\\n'; fi ;;
  spec-*) if [ "$FAKE_REJECT_NOFAIL" = "spec" ]; then printf 'RECHAZADO\\n'; elif [ -n "$FAKE_SPEC_BULLET" ]; then printf -- '- [FAIL] tarea — falta y\\nRECHAZADO\\n'; elif [ -n "$FAKE_SPEC_REJECT" ]; then printf '[FAIL] tarea — falta x\\nRECHAZADO\\n'; else printf '[PASS] tarea — x\\nAPROBADO\\n'; fi ;;
  commit) if [ -n "$FAKE_HANG" ]; then trap '' TERM; sleep 60 & sleep 60; fi
    if [ -n "$FAKE_LINGER" ]; then (sleep 60 &); fi
    [ -z "$FAKE_COMMIT_EMPTY" ] && echo "fix: ajusta sum" ;;
esac
`, { mode: 0o755 });
  const lineup = (reviewer, spec) => {
    const f = path.join(tmp, `lineup-${reviewer}-${spec || 'none'}.json`);
    const e = (model) => ({ provider: 'fake', model });
    fs.writeFileSync(f, JSON.stringify({ version: 1, defaults: {}, harness: { pi: {
      scout: e('scout-1'), architect: e('arch-1'), orchestrator: e('orch-1'), implementer: e('impl-1'), reviewer: e(reviewer),
      ...(spec ? { spec: e(spec) } : {}),
    } } }));
    return f;
  };
  const repo = (name) => {
    const d = path.join(tmp, name);
    fs.mkdirSync(d);
    execFileSync('sh', ['-c', 'git init -q && echo "module.exports = 1;" > sum.js && git add -A && git -c user.email=t@t -c user.name=t commit -qm init'], { cwd: d });
    return d;
  };
  const run = (name, { reviewer = 'rev-1', spec = null, preflight = 'true', env = {}, args = [] } = {}) => {
    const cwd = repo(name);
    const r = require('node:child_process').spawnSync('node', [path.join(ROOT, 'plugins/harness-loops/scripts/develop-phase-pi.js'), '--task', 't', '--max-iter', '1', '--no-jev', '--no-tmux', '--preflight', preflight, ...args], {
      cwd, encoding: 'utf8',
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, MODEL_LINEUP_PATH: lineup(reviewer, spec), GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t', ...env },
    });
    let out = null;
    try { out = JSON.parse(r.stdout); } catch { /* refused runs print no JSON */ }
    const prompt = (seat) => { try { return fs.readFileSync(path.join(out.runDir, `${seat}.prompt.md`), 'utf8'); } catch { return null; } };
    return { code: r.status, out, err: r.stderr, prompt, log: execFileSync('git', ['log', '--oneline'], { cwd, encoding: 'utf8' }).trim().split('\n') };
  };
  return { tmp, run, done: () => fs.rmSync(tmp, { recursive: true, force: true }) };
};

// Four runs: a clean pass that commits, a same-family line-up refused before any seat, an analyst BLOQUEO
// that stops before the implementer, and a gate that exits 0 with a SKIP line, which must not count as a pass.
// From the first live develop-spec-pi run (2026-10-14): a provider that drops ("Connection error.") while pi exits 0, and
// a commit seat that returns nothing. Controls, each reverted alone (exit 1): the crash without the seat's error event
// ("… was not reported as such: exit 0 — empty output"); the fallback cut at 80 characters ("… not the task's first sentence").
// The seat's time limit: SIGTERM to pi alone instead of its process group ("… held the run 60s (limit 2s)"); no kill
// after pi exits while a helper holds its stdout ("… held the run 60s after it answered").
check('develop-phase-pi: loop in code — pass commits, D25a refuses, BLOQUEO stops, SKIP is not a PASS', () => {
  const { run, done } = piLoop();
  const pass = run('pass');
  if (pass.code !== 0 || pass.out.handoff.status !== 'complete' || !pass.out.commit.committed || pass.log[0].indexOf('fix: ajusta sum') === -1) {
    throw new Error(`clean run did not complete and commit: exit ${pass.code} ${pass.err.slice(-300)}`);
  }
  const fam = run('family', { reviewer: 'impl-2' });
  if (fam.code !== 2 || fam.out || !/D25a|family/.test(fam.err)) throw new Error(`same-family reviewer not refused: exit ${fam.code}`);
  const cl = run('claude', { reviewer: 'claude-fable-5' });
  if (cl.code !== 2 || cl.out || !/non-Claude/.test(cl.err)) throw new Error(`a Claude seat on Pi was not refused: exit ${cl.code}`);
  const block = run('block', { env: { FAKE_BLOCK: 'BLOQUEO' } });
  if (block.code !== 1 || block.out.handoff.status !== 'blocked' || block.out.iterations !== 0) throw new Error('BLOQUEO did not stop before the implementer');
  const skipRun = run('skip', { preflight: 'echo "SKIP notion:verify"; exit 0' });
  if (skipRun.code !== 1 || skipRun.out.preflightPassed || skipRun.out.commit || skipRun.out.handoff.status !== 'continue') throw new Error('exit 0 with a SKIP line counted as a pass');
  const glyph = run('glyph', { preflight: 'echo "⊘ jev live smoke — set JEV_LIVE=1"; exit 0' });
  const conn = run('conn', { env: { FAKE_CONN_ERR: '1' } });
  if (conn.code !== 1 || conn.out.handoff.status !== 'crash' || !/Connection error/.test(conn.out.handoff.blocker)) throw new Error(`a seat whose provider failed (pi exits 0 with an error event) was not reported as such: ${conn.out && conn.out.handoff.blocker}`);
  const nomsg = run('nomsg', { env: { FAKE_COMMIT_EMPTY: '1' }, args: ['--task', 'Implement ticket 01 — x. The ticket is docs/t.md: read it'] });
  if (!nomsg.out.commit.committed || nomsg.out.commit.message !== 'chore: Implement ticket 01 — x') throw new Error(`with no message from the commit seat, the fallback was not the task's first sentence: ${nomsg.out.commit.message}`);
  // pi's helpers inherit its stdout: a seat that ignores SIGTERM, or one that exits while a child still holds the pipe,
  // must not hold the run. The first live run lost three hours to a commit seat that way.
  let t0 = Date.now();
  const hang = run('hang', { env: { FAKE_HANG: '1', DEVELOP_PHASE_PI_SEAT_TIMEOUT_S: '2' } });
  const hangS = (Date.now() - t0) / 1000;
  if (hangS > 20 || !hang.out.commit.committed || !/^chore: t/.test(hang.out.commit.message)) throw new Error(`a seat that ignores SIGTERM held the run ${Math.round(hangS)}s (limit 2s), or the commit did not fall back: ${hang.out && hang.out.commit.message}`);
  t0 = Date.now();
  const linger = run('linger', { env: { FAKE_LINGER: '1' } });
  const lingerS = (Date.now() - t0) / 1000;
  if (lingerS > 20 || linger.out.commit.message !== 'fix: ajusta sum') throw new Error(`a seat whose child kept stdout open held the run ${Math.round(lingerS)}s after it answered`);
  if (glyph.code !== 1 || glyph.out.preflightPassed || !/⊘ jev live smoke/.test(glyph.out.nextStep)) throw new Error('exit 0 with a ⊘ line (validate.js marks a skip so) counted as a pass, or nextStep does not name it');
  done();
  return 'pass → complete + commit · same family → exit 2 · BLOQUEO → blocked at 0 iter · SKIP → continue, no commit';
});

// Ticket verificacion-ci-panel/01 on Pi: the same verification field and "NO VERIFICADA —" summary as develop-phase.js.
// Negative control (2026-12-06, applied to develop-phase-pi.js, observed, reverted — exit 1):
//   the NO VERIFICADA summary back to the old one .... "an approved Pi run whose preflight skipped … (got […,false,…])"
check('develop-phase-pi NO VERIFICADA: approved with a skipped preflight is not-verified, exit 1, no commit, never "aprobó"', () => {
  const { run, done } = piLoop();
  try {
    const skip = run('nv-skip', { preflight: 'echo "SKIP notion:verify"; exit 0' });
    const fail = run('nv-fail', { preflight: 'echo boom; exit 4' });
    const clean = run('nv-clean');
    const shape = (r) => r.out && [r.code, r.out.verification, r.out.approved, r.out.handoff.status, /^NO VERIFICADA — /.test(r.out.handoff.summary),
      !/aprob|approved/i.test(r.out.handoff.summary), r.out.handoff.evidence.includes('verification: not-verified'), r.out.commit, r.log.length];
    const NV = [1, 'not-verified', true, 'continue', true, true, true, null, 1];
    const got = { skip: shape(skip), skipNamed: skip.out && skip.out.handoff.summary.includes('SKIP notion:verify'), fail: shape(fail),
      clean: clean.out && [clean.code, clean.out.verification, clean.out.handoff.status, clean.out.handoff.evidence.includes('verification: verified')] };
    const want = { skip: NV, skipNamed: true, fail: NV, clean: [0, 'verified', 'complete', true] };
    for (const k of Object.keys(want)) {
      if (JSON.stringify(got[k]) !== JSON.stringify(want[k])) throw new Error(`an approved Pi run whose preflight skipped or failed is not verification: not-verified with a "NO VERIFICADA —" summary naming the skip, or it committed (${k}: got ${JSON.stringify(got[k])})`);
    }
  } finally { done(); }
  return 'skipped or failed preflight → not-verified, "NO VERIFICADA —", exit 1, no commit · clean → verified';
});

// PRD-004 §7, ticket 01: the Pi loop agrees seams, works test-first, accepts the skips a project declares and
// tells its reviewer it is read-only — the same rules as workflows/develop-phase.js, held here by stub seats.
// The two loop fixes of loops 1.8, on Pi. Negative controls (2026-11-26, each applied to develop-phase-pi.js, observed,
// reverted — all exit 1):
//   the retry removed ..................... "an implementer that died once was not retried: crash"
//   a failed preflight never sent back .... "a failed preflight did not go back to the implementer: continue after 1"
//   a SKIP sent back as well .............. "a skipped check was sent back to the implementer, who cannot supply a key"
check('develop-phase-pi: a dead implementer is retried once, a failed preflight goes back to the implementer', () => {
  const { tmp, run, done } = piLoop();
  try {
    const once = run('once', { env: { FAKE_DIE_ONCE: path.join(tmp, 'died') } });
    if (once.code !== 0 || once.out.handoff.status !== 'complete' || once.out.iterations !== 1) throw new Error(`an implementer that died once was not retried: ${once.out && once.out.handoff.status} ${once.err.slice(-200)}`);
    if (!/murió antes de informar/.test(once.prompt('implementer-1-retry') || '')) throw new Error('the retry was not told that an earlier attempt may have left work behind');
    const dead = run('dead', { env: { FAKE_CONN_ERR: '1' } });
    if (dead.out.handoff.status !== 'crash' || !dead.prompt('implementer-1-retry') || dead.prompt('implementer-1-retry-retry')) throw new Error('an implementer that dies twice must crash after exactly one retry');
    const fed = run('fed', { preflight: 'echo "boom at lint"; test -f fixed.txt', args: ['--max-iter', '2'] });
    if (fed.code !== 0 || fed.out.handoff.status !== 'complete' || fed.out.iterations !== 2 || !fed.out.preflightPassed) throw new Error(`a failed preflight did not go back to the implementer: ${fed.out && `${fed.out.handoff.status} after ${fed.out.iterations}`}`);
    const p2 = fed.prompt('implementer-2') || '';
    if (!p2.includes('boom at lint') || !p2.includes('ENVIRONMENT:') || p2.includes('RECHAZÓ')) throw new Error('the implementer was not given the preflight output and the ENVIRONMENT: way out, or was told the review rejected');
    const last = run('last', { preflight: 'test -f fixed.txt' });
    if (last.out.handoff.status !== 'continue' || last.out.iterations !== 1 || last.out.commit) throw new Error('with no round left, a failed preflight must end as before: approved, not committed');
    const skip = run('skipfed', { preflight: 'echo "SKIP live"', args: ['--max-iter', '2'] });
    if (skip.out.iterations !== 1) throw new Error('a skipped check was sent back to the implementer, who cannot supply a key');
  } finally { done(); }
  return 'died once → retried, complete · died twice → crash after one retry · preflight red → implementer round 2 with the output → complete · last round and SKIP → as before';
});

check('develop-phase-pi: seams propose stops before the implementer, agreed seams reach every seat, test-first, declared skips, read-only reviewer', () => {
  const { run, done } = piLoop();
  const SEAMS = ['- sum() — devuelve 2', '- node sum.js — imprime 2'];
  const prop = run('propose', { env: { FAKE_SEAMS: '1' }, args: ['--seams', 'propose'] });
  if (prop.code !== 1 || !prop.out || prop.out.iterations !== 0 || prop.out.handoff.status !== 'blocked') throw new Error(`--seams propose did not stop at 0 iterations: exit ${prop.code} ${prop.err.slice(-200)}`);
  if (prop.prompt('implementer-1') !== null) throw new Error('--seams propose ran the implementer');
  if (JSON.stringify(prop.out.seams) !== JSON.stringify({ agreed: false, list: SEAMS })) throw new Error(`--seams propose returned seams ${JSON.stringify(prop.out.seams)} — want the analyst's block, risks left out`);
  const noPrep = run('propose-noprep', { args: ['--seams', 'propose', '--no-preparer'] });
  if (noPrep.code !== 2) throw new Error(`--seams propose with --no-preparer was not a usage error: exit ${noPrep.code}`);

  const agreed = run('agreed', { args: ['--seams', 'uno: sum()\ndos: node sum.js'] });
  if (agreed.code !== 0 || agreed.out.handoff.status !== 'complete') throw new Error(`a run with agreed seams did not complete: exit ${agreed.code} ${agreed.err.slice(-200)}`);
  const ana = agreed.prompt('analyst') || '';
  if (!/END SEAMS/.test(ana) || !ana.includes('AGREED SEAMS:\nuno: sum()\ndos: node sum.js')) throw new Error('the analyst prompt does not carry the agreed seams');
  const impl = agreed.prompt('implementer-1') || '';
  if (!impl.includes('uno: sum()\ndos: node sum.js') || !impl.includes('Work test-first, one vertical slice at a time')) throw new Error('the implementer prompt lacks the agreed seams or the test-first rule');
  const rev = agreed.prompt('reviewer-1') || '';
  if (!rev.includes('uno: sum()\ndos: node sum.js') || !/\[PASS\|FAIL\] test-first — every seam the report names has a test/.test(rev)) throw new Error('the reviewer prompt lacks the seams or the one-test-per-seam criterion');
  if (!/Solo lectura: .*no edites nada, no ejecutes nada que escriba/.test(rev)) throw new Error('the reviewer prompt does not say read-only');
  if (JSON.stringify(agreed.out.seams) !== JSON.stringify({ agreed: true, list: ['uno: sum()', 'dos: node sum.js'] })) throw new Error(`agreed seams reported as ${JSON.stringify(agreed.out.seams)}`);
  const blocker = run('blocker', { env: { FAKE_BLOCK: 'BLOCKER' }, args: ['--seams', 'uno: sum()'] });
  if (blocker.code !== 1 || blocker.out.handoff.status !== 'blocked' || blocker.out.iterations !== 0) throw new Error('an analyst BLOCKER on the agreed seams did not stop before the implementer');
  const noTdd = run('no-tdd', { args: ['--no-tdd'] });
  if (noTdd.code !== 0 || /Work test-first/.test(noTdd.prompt('implementer-1') || '')) throw new Error('--no-tdd still asks the implementer to work test-first');
  if (/test-first/.test(noTdd.prompt('reviewer-1') || '')) throw new Error('--no-tdd still has the reviewer check test-first');
  const { runPreflight } = require(path.join(ROOT, 'plugins/harness-loops/scripts/develop-phase-pi.js'));
  const pfDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dp-pi-pf-'));
  const one = runPreflight('echo "SKIP JEV live: no key"; exit 0', pfDir, ['jev live']);
  if (!one.passed || one.skipped.length || JSON.stringify(one.allowedSkips) !== JSON.stringify(['SKIP JEV live: no key'])) throw new Error(`a declared SKIP still blocks the gate: ${JSON.stringify(one)}`);
  const two = runPreflight('echo "SKIP jev live: no key"; echo "SKIP notion:verify"; exit 0', pfDir, ['jev live']);
  if (two.passed || JSON.stringify(two.skipped) !== JSON.stringify(['SKIP notion:verify']) || two.allowedSkips.length !== 1) throw new Error(`an undeclared SKIP next to a declared one passed: ${JSON.stringify(two)}`);
  fs.rmSync(pfDir, { recursive: true, force: true });
  const allowed = run('allowed-skip', { preflight: 'echo "SKIP notion:verify"; exit 0', args: ['--allow-skipped', 'notion', '--allow-skipped', 'other'] });
  if (allowed.code !== 0 || allowed.out.handoff.status !== 'complete' || !allowed.out.commit.committed || !allowed.out.handoff.evidence.includes('preflight skip (declarada): SKIP notion:verify')) {
    throw new Error(`a run whose only SKIP is declared did not complete, commit and report it: exit ${allowed.code}`);
  }
  done();
  return 'propose → blocked at 0 iter, seams.list = the analyst\'s block · propose + --no-preparer → exit 2 · agreed seams → analyst + implementer, test-first · BLOCKER stops · --no-tdd drops the rule · declared SKIP reported, another still blocks';
});

// PRD-004 §3.2 and §7, ticket 03: the Pi loop has the spec axis too — a second read-only seat that judges the change
// against the task, the PRD, the plan and the seams. Approval needs both axes; a rejected spec blocks an approved code review.
check('develop-phase-pi: spec axis — spec REJECTED blocks a code APPROVED, axes side by side, own correction section, --no-spec-review', () => {
  const { run, done } = piLoop();
  const rej = run('spec-reject', { env: { FAKE_SPEC_REJECT: '1' }, args: ['--max-iter', '2', '--seams', 'uno: sum()'] });
  if (rej.code !== 1 || !rej.out || rej.out.approved || rej.out.handoff.status !== 'blocked' || rej.log.length !== 1) {
    throw new Error(`a spec REJECTED next to a code APPROVED was approved or committed: exit ${rej.code} ${rej.err.slice(-300)}`);
  }
  const ax = rej.out.axes || {};
  if (!ax.code || ax.code.approved !== true || !ax.spec || ax.spec.approved !== false) throw new Error(`axes reported as ${JSON.stringify(rej.out.axes)} — want code approved, spec rejected`);
  if (!rej.out.handoff.evidence.some((l) => l.startsWith('spec: [FAIL]')) || !/spec: \[FAIL\]/.test(rej.out.handoff.blocker || '')) throw new Error('the spec [FAIL] is not in the evidence (prefixed "spec: ") or the blocker');
  const sp = rej.prompt('spec-1') || '';
  if (!sp.includes('uno: sum()') || !/TAREA: t\n/.test(sp) || !/Default = FAIL/.test(sp) || !/Solo lectura: .*no edites nada/.test(sp) || !/docs\/prds\//.test(sp)) throw new Error('the spec prompt lacks the task, the PRD path, the seams, the default-FAIL mandate or the read-only line');
  const impl2 = rej.prompt('implementer-2') || '';
  if (!/spec reviewer RECHAZÓ/.test(impl2) || /code reviewer RECHAZÓ/.test(impl2) || !impl2.includes('[FAIL] tarea — falta x')) throw new Error('the rejected spec axis did not reach the implementer as its own section');
  if (rej.out.seats.spec !== rej.out.seats.reviewer || ax.spec.model !== 'fake/rev-1') throw new Error(`with no spec role the spec seat is ${rej.out.seats.spec} — want the reviewer's model`);
  const off = run('spec-off', { env: { FAKE_SPEC_REJECT: '1' }, args: ['--no-spec-review'] });
  if (off.code !== 0 || off.out.handoff.status !== 'complete' || off.out.axes.spec !== null || off.prompt('spec-1') !== null) throw new Error(`--no-spec-review still ran or counted the spec seat: exit ${off.code}`);
  const pinned = run('spec-pinned', { spec: 'spec-1' });
  if (pinned.code !== 0 || pinned.out.seats.spec !== 'fake/spec-1' || !pinned.out.axes.spec.approved) throw new Error(`a pinned spec model was not used or both approvals did not complete: exit ${pinned.code} ${pinned.err.slice(-200)}`);
  done();
  return 'spec ✗ + code ✓ → blocked, axes { code ✓, spec ✗ }, spec: [FAIL] in evidence · own correction section · no spec role → reviewer\'s model · --no-spec-review → no spec seat';
});

// D25a binds the spec seat as it binds the code reviewer: a spec model of the implementer's family, or a Claude one,
// refuses the run before any seat — nothing is written to the run dir. With --no-spec-review the role is not read.
check('develop-phase-pi: D25a on the spec seat — implementer\'s family or a Claude model refuses before any seat', () => {
  const { tmp, run, done } = piLoop();
  const runDir = path.join(tmp, 'fam-run');
  const fam = run('spec-family', { spec: 'impl-3', args: ['--run-dir', runDir] });
  if (fam.code !== 2 || fam.out || !/spec.*(D25a|family)/.test(fam.err)) throw new Error(`a spec model of the implementer's family was not refused: exit ${fam.code} ${fam.err.slice(-200)}`);
  const written = fs.existsSync(runDir) ? fs.readdirSync(runDir).filter((f) => f.endsWith('.prompt.md')) : [];
  if (written.length) throw new Error(`the refused run still ran seat(s): ${written.join(', ')}`);
  const cl = run('spec-claude', { spec: 'claude-fable-5' });
  if (cl.code !== 2 || cl.out || !/non-Claude.*spec=/.test(cl.err)) throw new Error(`a Claude spec model on Pi was not refused: exit ${cl.code}`);
  const off = run('spec-family-off', { spec: 'impl-3', args: ['--no-spec-review'] });
  if (off.code !== 0 || off.out.seats.spec !== null) throw new Error(`--no-spec-review still refused on the spec role: exit ${off.code}`);
  done();
  return 'spec = implementer\'s family → exit 2, no seat ran · Claude spec → exit 2 · --no-spec-review → role not read';
});

// Ticket 01: --prd reaches the scout and the spec reviewer; without it the prompts stay as they were.
check('develop-phase-pi: --prd reaches scout and spec prompts, default stays docs/prds/', () => {
  const { run, done } = piLoop();
  const withPrd = run('with-prd', { args: ['--prd', 'docs/prds/x.md'] });
  if (withPrd.code !== 0) throw new Error(`run with --prd failed: exit ${withPrd.code} ${withPrd.err.slice(-200)}`);
  const scout = withPrd.prompt('scout') || '';
  const spec = withPrd.prompt('spec-1') || '';
  if (!scout.includes('docs/prds/x.md')) throw new Error('scout prompt does not name the --prd path');
  if (!spec.includes('docs/prds/x.md')) throw new Error('spec prompt does not name the --prd path');
  const noPrd = run('no-prd');
  if (noPrd.code !== 0) throw new Error(`run without --prd failed: exit ${noPrd.code} ${noPrd.err.slice(-200)}`);
  const scoutNo = noPrd.prompt('scout') || '';
  const specNo = noPrd.prompt('spec-1') || '';
  if (!scoutNo.includes('docs/prds/ (PRD activo)')) throw new Error('scout prompt changed when --prd is absent');
  if (!specNo.includes('docs/prds/ (el PRD activo')) throw new Error('spec prompt changed when --prd is absent');
  done();
  return '--prd reaches scout and spec; absent prompts stay as before';
});

// Ticket 02: a rejection with no [FAIL] line stops at once, naming the axis, instead of burning max-iter rounds.
// Built by develop-spec-pi's first live run; its final code review found the two gaps checked last. Controls, each
// reverted alone (exit 1): the blocker back to the bare review ("got … \"blocker\":\"RECHAZADO\""); linesOf without
// the bullet ("a bulleted \"- [FAIL]\" line did not reach the blocker").
// PRD-006 on Pi: the loop runs ui-check itself after every implementation (no seat relays it). A stub stands in for
// ui-check: FAKE_UI_SEQ lists its exit codes, one per call. The same rules as the Claude loop's uiCheck check.
//
// Negative controls (2026-11-17, each applied to develop-phase-pi.js, observed, reverted — all exit 1):
//   `if (uiBlocked) continue` disabled ............ "a BLOCK did not go back to the implementer … (got [1,\"continue\",false,…])"
//   --allow-skipped matched as a substring of the report .. "an --allow-skipped substring of the ui-check line (the URL)
//                                                             accepted it … (got \"complete\")"
//   the exit code back to approved && preflightPassed ..... "a ui-check that could not open the app passed … (got [0,…])"
//   ${uiEvidence} dropped from the code reviewer's prompt .. "… or the WARN lines did not reach the code reviewer (got […,false])"
check('develop-phase-pi --ui-check: a BLOCK goes back before review, warnings reach the reviewer, exit 3 is NOT VERIFIED, exit 1 is never accepted', () => {
  const { tmp, run, done } = piLoop();
  const stub = path.join(tmp, 'ui-stub.sh');
  fs.writeFileSync(stub, `#!/bin/sh
n=$(cat "$UI_COUNT" 2>/dev/null || echo 0); n=$((n+1)); echo $n > "$UI_COUNT"
code=$(echo "$FAKE_UI_SEQ" | cut -d, -f$n); [ -z "$code" ] && code=$(echo "$FAKE_UI_SEQ" | tr ',' '\\n' | tail -1)
case $code in
  2) printf 'ui-check: 1 screen(s)\\nBLOCK conversation-starved (1) — a conversation keeps room\\n      1280x800 #room ol.thread — 64px\\nRESULT: FAIL — blocking: conversation-starved\\n' ;;
  0) printf 'ui-check: 1 screen(s)\\nWARN  silent-click (1) — a pressed button answers\\n      1280x800 #room «Send» — nothing visible changed\\nRESULT: PASS — 1 rule(s) warn\\n' ;;
  3) printf 'ui-check: NOT VERIFIED — http://localhost:5175/ did not answer\\n' ;;
  *) printf 'ui-check: error — unknown rule "conversation-starve" in config\\n' ;;
esac
exit $code
`, { mode: 0o755 });
  const ui = (name, seq, extra = {}) => run(name, { ...extra, env: { FAKE_UI_SEQ: seq, UI_COUNT: path.join(tmp, `${name}.count`), ...(extra.env || {}) },
    args: ['--max-iter', '3', '--ui-check', `sh ${stub}`, ...(extra.args || [])] });
  try {
    const fix = ui('ui-fix', '2,0');
    const impl2 = fix.prompt('implementer-2') || '';
    const rev1 = fix.prompt('reviewer-1');
    const rev2 = fix.prompt('reviewer-2') || '';
    const down = ui('ui-down', '3');
    const allowed = ui('ui-allowed', '3', { args: ['--allow-skipped', 'ui-check'] });
    const loose = ui('ui-loose', '3', { args: ['--allow-skipped', 'localhost'] });
    const broken = ui('ui-broken', '1', { args: ['--allow-skipped', 'ui-check'] });
    const stuck = ui('ui-stuck', '2');
    const plain = run('ui-off');
    const got = {
      fix: [fix.code, fix.out.handoff.status, rev1 === null, impl2.includes('ui-check BLOQUEÓ') && impl2.includes('#room ol.thread — 64px'),
        rev2.includes('#room «Send» — nothing visible changed'), fix.out.handoff.evidence.some((e) => e.startsWith('ui-check: PASS'))],
      down: [down.code, down.out.handoff.status, Boolean(down.out.commit), down.out.nextStep.includes('ui-check NO VERIFICADO')],
      allowed: [allowed.out.handoff.status, Boolean(allowed.out.commit && allowed.out.commit.committed)],
      loose: loose.out.handoff.status,
      broken: [broken.out.handoff.status, Boolean(broken.out.commit), broken.out.nextStep.includes('FAILED (exit 1)')],
      stuck: [stuck.out.approved, stuck.out.handoff.status, stuck.prompt('reviewer-1') === null, /^ui-check BLOCK — BLOCK conversation-starved/.test(stuck.out.handoff.blocker || '')],
      off: 'uiCheck' in plain.out,
    };
    const want = {
      fix: [[0, 'complete', true, true, true, true], 'a BLOCK did not go back to the implementer with the report and no review, or the WARN lines did not reach the code reviewer'],
      down: [[1, 'continue', false, true], 'a ui-check that could not open the app passed, committed, or is not named in nextStep'],
      allowed: [['complete', true], "--allow-skipped ui-check did not accept a run that could not open the app"],
      loose: ['continue', 'an --allow-skipped substring of the ui-check line (the URL) accepted it — only the exact entry "ui-check" may'],
      broken: [['continue', false, true], 'a ui-check that failed on its own config (exit 1) was accepted, committed, or not named'],
      stuck: [[false, 'blocked', true, true], 'a change ui-check blocks every round was reviewed or handed off without the BLOCK lines'],
      off: [false, 'a run without --ui-check reports a ui-check state'],
    };
    for (const [k, [v, why]] of Object.entries(want)) {
      if (JSON.stringify(got[k]) !== JSON.stringify(v)) throw new Error(`${why} (got ${JSON.stringify(got[k])})`);
    }
  } finally {
    done();
  }
  return 'BLOCK → implementer, no review · WARN → code reviewer · exit 3 → NOT VERIFIED (exact --allow-skipped ui-check accepts) · exit 1 never accepted · off by default';
});

check('develop-phase-pi: reject without [FAIL] stops on the code axis', () => {
  const { run, done } = piLoop();
  const codeNoFail = run('code-no-fail', { env: { FAKE_REJECT_NOFAIL: 'code' }, args: ['--max-iter', '3'] });
  if (codeNoFail.code !== 1 || !codeNoFail.out || codeNoFail.out.iterations !== 1 || codeNoFail.out.handoff.status !== 'blocked' || !/code/i.test(codeNoFail.out.handoff.summary) || !/El eje code/.test(codeNoFail.out.handoff.blocker) || !/RECHAZADO/.test(codeNoFail.out.handoff.blocker)) {
    throw new Error(`code reviewer RECHAZADO without [FAIL] did not stop after one round: exit ${codeNoFail.code} ${JSON.stringify(codeNoFail.out && codeNoFail.out.handoff)}`);
  }
  const specNoFail = run('spec-no-fail', { env: { FAKE_REJECT_NOFAIL: 'spec' }, args: ['--max-iter', '3'] });
  if (specNoFail.code !== 1 || !specNoFail.out || specNoFail.out.iterations !== 1 || specNoFail.out.handoff.status !== 'blocked' || !/spec/i.test(specNoFail.out.handoff.summary) || !/El eje spec/.test(specNoFail.out.handoff.blocker) || !/RECHAZADO/.test(specNoFail.out.handoff.blocker)) {
    throw new Error(`spec reviewer RECHAZADO without [FAIL] did not stop after one round: exit ${specNoFail.code} ${JSON.stringify(specNoFail.out && specNoFail.out.handoff)}`);
  }
  if (specNoFail.prompt('implementer-2') !== null) throw new Error('a second implementer round ran after the spec reviewer rejected without [FAIL]');
  // From the final review of the live run: a bulleted [FAIL] keeps the loop going (FAIL_LINE) and must reach the handoff too.
  const bullet = run('spec-bullet', { env: { FAKE_SPEC_BULLET: '1' }, args: ['--max-iter', '1'] });
  if (bullet.out.handoff.blocker !== 'spec: [FAIL] tarea — falta y') throw new Error(`a bulleted "- [FAIL]" line did not reach the blocker: ${bullet.out.handoff.blocker}`);
  done();
  return 'code reject without [FAIL] → blocked at iter 1, axis named · spec likewise, no implementer-2 · a bulleted [FAIL] reaches the blocker';
});

// develop-spec-pi.js is the waves loop on Pi: the scheduler, the worktrees, the merges and the status lines are code,
// and each ticket runs the real develop-phase-pi.js inside its worktree. A fake `pi` answers per seat and per ticket
// (the id is read from the prompt file), and its implementer traces start/end so a check can count tickets in flight.
//
// Negative controls (2026-10-14, each applied to develop-spec-pi.js, observed, reverted — all exit 1):
//   the --confirmed gate disabled ......... "without --confirmed the run started a ticket" (got [0,…,6,"1"])
//   Blocked by ignored by the frontier .... "a blocked ticket's dependent started" (got ["01:blocked 02:done 03:done",…])
//   the migration exclusion removed ....... "two tickets that add a migration ran at once"
//   the slot limit removed ................ "--max-parallel 1 still ran two tickets at once" (got 2)
//   the dirty-checkout refusal disabled ... "a waves run started over the user's uncommitted work" (got ["complete",6])
//   the duplicate-id refusal disabled ..... "two tickets with one id ran" (got ["complete",4,false])
//   --worktree-setup never run ............ "--worktree-setup did not run in the worktree" (got ["01:blocked","01:blocked"])
//   git merge --abort removed ............. "a merge conflict was not aborted" (got […,"2"])
//   q() returning its argument unquoted ... the unquoted merge message fails first ("Command failed: sh -c cat t03.txt")
//   From the independent review (each fix reverted alone):
//   MERGE_HEAD found via --git-dir ........ "a conflict in a run started from a linked worktree left the checkout mid-merge"
//   --run-dir kept relative ............... "a relative --run-dir was … swept into its commit" (got ["01:done","20","2"])
//   the uncommitted-ticket refusal off .... "a ticket file that was never committed ran" (got ["complete",8,false])
//   the setup-leftover refusal off ........ "a file the worktree setup left … would have shipped" (got ["01:done",false])
//   setStatus case-sensitive again ........ "a lower-case status: line was read but never rewritten"
//   the final verdict ignored by allDone .. "a final review that rejects still let the run report complete"
//   a kept worktree not brought up to date  "a resumed ticket did not take what landed on the branch since it was blocked"
//   The plumbing of loops 1.8–1.9 brought to Pi (2026-11-26, each applied alone, observed, reverted — all exit 1):
//   the baseline preflight off ............ "… a preflight that cannot pass in a fresh worktree was found only after an implementer ran"
//   a not-started ticket never tidied ..... same message (the empty worktree and branch stay: got "2" worktrees)
//   the --integrate check off ............. "an --integrate that is a note and not a merge command was run" (got ["blocked",4,false,true])
//   no resolution attempt ................. "a merge conflict between two tickets in flight was not resolved once …" (got ["01:done 02:blocked",…])
//   conflict markers not checked .......... the marked file is merged and the worktree is gone ("Command failed: sh -c git -C .pi/worktrees/spec-w-02 log …")
//   the preflight after a resolution off .. the red resolution is merged and the worktree is gone (same "Command failed: … log …")
//   invented dependency edges kept ........ "the dependency review kept an edge the tickets do not declare …" (got [2,2,…])
//   the run goes on after a red baseline .. "a preflight that is red before any ticket changed a line did not stop the run …" (02 becomes not-started)
// The one-merge queue has no control: merges run synchronously in one Node process, so they cannot interleave.
check('develop-spec-pi: plan first, frontier by Blocked by, slots, one migration at a time, merges in code, a brief', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ds-pi-'));
  const bin = path.join(tmp, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'pi'), `#!/bin/sh
for a in "$@"; do case "$a" in @*) P="\${a#@}" ;; esac; done
ID=$(grep -o 'Implement ticket [0-9]*' "$P" | head -1 | grep -o '[0-9]*$')
case "$HARNESS_SEAT" in
  scout) echo "brief: x" ;;
  analyst) echo "1. x" ;;
  implementer-*) echo "S $ID" >> "$FAKE_TRACE"; sleep 0.4
    # Two tickets in flight that collide: 01 has to land first, whatever the machine's load, so 02 is the one that conflicts.
    if [ -n "$FAKE_CONFLICT" ] && [ "$ID" != "01" ]; then sleep 2; fi
    if [ -n "$FAKE_CONFLICT" ]; then echo "$ID" > shared.txt; elif [ -f base2.txt ]; then echo "base2" > "t$ID.txt"; elif [ -f t01.txt ]; then echo "has01" > "t$ID.txt"; else echo "$ID" > "t$ID.txt"; fi
    echo "E $ID" >> "$FAKE_TRACE"; echo "t$ID.txt" ;;
  reviewer-*) printf '[PASS] a — x\\nAPROBADO\\n' ;;
  spec-*) if [ "$ID" = "$FAKE_REJECT" ]; then printf '[FAIL] tarea — falta x\\nRECHAZADO\\n'; else printf '[PASS] tarea — x\\nAPROBADO\\n'; fi ;;
  final-*) if [ -n "$FAKE_FINAL_REJECT" ]; then printf '[FAIL] todo — falta y\\nRECHAZADO\\n'; else printf '[PASS] todo — x\\nAPROBADO\\n'; fi ;;
  commit) echo "feat: ticket $ID" ;;
  resolve-*) if [ "$FAKE_RESOLVE" = "both" ]; then printf '01\\n02\\n' > shared.txt; echo "shared.txt: los dos"; elif [ "$FAKE_RESOLVE" = "markers" ]; then echo "lo dejo"; fi ;;
  deps) [ -n "$FAKE_DEPS" ] && printf '03<-01 | avoidable | solo necesita f() | - f() — x\\n09<-01 | avoidable | inventada | -\\n' ;;
esac
`, { mode: 0o755 });
  const lineup = path.join(tmp, 'lineup.json');
  const e = (model) => ({ provider: 'fake', model });
  fs.writeFileSync(lineup, JSON.stringify({ version: 1, defaults: {}, harness: { pi: {
    scout: e('scout-1'), architect: e('arch-1'), orchestrator: e('orch-1'), implementer: e('impl-1'), reviewer: e('rev-1') } } }));
  const T = (id, o = {}) => `# ${id} — ${o.title ?? `T${id}`}\n\nStatus: ${o.status ?? 'ready-for-agent'}\nBlocked by: ${o.blockedBy ?? 'None'}\n${o.migration ? 'Migration: yes\n' : ''}\n## What to do\n\nx\n${o.seams ? `\n## Seams\n\n${o.seams}\n` : ''}\n## Comments\n`;
  const three = { '01': T('01', { seams: '- f() — x' }), '02': T('02'), '03': T('03', { blockedBy: '01' }) };
  const GIT = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
  let n = 0;
  const run = (tickets, { args = [], env = {}, before, reuse } = {}) => {
    const repo = reuse || path.join(tmp, `r${++n}`);
    let cwd = repo;
    if (!reuse) {
    fs.mkdirSync(path.join(repo, 'docs/tickets/w'), { recursive: true });
    for (const [id, body] of Object.entries(tickets)) fs.writeFileSync(path.join(repo, 'docs/tickets/w', `${id.replace(/'$/, '')}-${id.endsWith("'") ? 'y' : 'x'}.md`), body);
    fs.writeFileSync(path.join(repo, '.gitignore'), 'secret.json\n');
    execFileSync('sh', ['-c', 'git init -q -b main && git add -A && git commit -qm init'], { cwd: repo, env: { ...process.env, ...GIT } });
    }
    if (before) cwd = before(repo) || repo;
    const trace = path.join(tmp, `trace-${++n}`);
    fs.writeFileSync(trace, '');
    const r = require('node:child_process').spawnSync('node', [path.join(ROOT, 'plugins/harness-loops/scripts/develop-spec-pi.js'),
      '--tickets', 'docs/tickets/w', '--no-jev', '--no-tmux', '--max-iter', '1', '--preflight', 'true', '--run-dir', path.join(tmp, `run-${n}`), ...args], {
      cwd, encoding: 'utf8', timeout: 120000,
      env: { ...process.env, ...GIT, PATH: `${bin}:${process.env.PATH}`, MODEL_LINEUP_PATH: lineup, FAKE_TRACE: trace, ...env },
    });
    let out = null;
    try { out = JSON.parse(r.stdout); } catch { /* usage errors print no JSON */ }
    let active = 0, maxActive = 0;
    const order = fs.readFileSync(trace, 'utf8').split('\n').filter(Boolean);
    for (const l of order) { active += l.startsWith('S ') ? 1 : -1; maxActive = Math.max(maxActive, active); }
    const sh = (c) => execFileSync('sh', ['-c', c], { cwd, encoding: 'utf8' }).trim();
    const status = (f) => (fs.readFileSync(path.join(cwd, 'docs/tickets/w', f), 'utf8').match(/^\s*status: (.*)$/im) || [])[1];
    return { code: r.status, out, err: r.stderr, cwd, sh, status, order, maxActive };
  };
  const st = (r) => (r.out ? r.out.tickets.map((t) => `${t.id}:${t.status}`).join(' ') : `exit ${r.code} ${r.err.slice(-300)}`);
  try {
    const plan = run(three);
    const full = run(three, { args: ['--confirmed'] });
    const reject = run(three, { args: ['--confirmed'], env: { FAKE_REJECT: '01' } });
    const serial = run(three, { args: ['--confirmed', '--max-parallel', '1'] });
    const migr = run({ '01': T('01', { migration: true }), '02': T('02', { migration: true }), '03': T('03') }, { args: ['--confirmed'] });
    const conflict = run({ '01': T('01'), '02': T('02') }, { args: ['--confirmed'], env: { FAKE_CONFLICT: '1' } });
    const dirty = run(three, { args: ['--confirmed'], before: (cwd) => fs.appendFileSync(path.join(cwd, '.gitignore'), 'x\n') });
    const dupes = run({ '01': T('01'), "01'": T('01'), '02': T('02') }, { args: ['--confirmed'] });
    const secret = path.join(tmp, 'secret.json');
    fs.writeFileSync(secret, '{}');
    const setup = run({ '01': T('01') }, { args: ['--confirmed', '--preflight', 'test -f secret.json', '--worktree-setup', `cp ${secret} .`] });
    const nosetup = run({ '01': T('01') }, { args: ['--confirmed', '--preflight', 'test -f secret.json'] });
    const evil = run({ '01': T('01', { title: "x $(touch pwned) it's" }) }, { args: ['--confirmed'] });
    const usage = run(three, { args: ['--seams', 'propose'] });
    const finalReject = run({ '01': T('01') }, { args: ['--confirmed'], env: { FAKE_FINAL_REJECT: '1' } });
    const relRun = run({ '01': T('01') }, { args: ['--confirmed', '--run-dir', 'runs'] });
    const linked = run({ '01': T('01'), '02': T('02') }, { args: ['--confirmed'], env: { FAKE_CONFLICT: '1' },
      before: (repo) => { execFileSync('git', ['worktree', 'add', '-q', '-b', 'lw', path.join(tmp, `lw${n}`)], { cwd: repo }); return path.join(tmp, `lw${n}`); } });
    const loose = run(three, { args: ['--confirmed'], before: (repo) => { fs.writeFileSync(path.join(repo, 'docs/tickets/w/04-x.md'), T('04')); } });
    const leftover = run({ '01': T('01') }, { args: ['--confirmed', '--worktree-setup', 'touch junk.txt'] });
    // A ticket blocked once and set back to ready resumes in its kept worktree, after taking what landed since.
    const resumed = run({ '01': T('01') }, { args: ['--confirmed'], env: { FAKE_REJECT: '01' } });
    execFileSync('sh', ['-c', "echo b > base2.txt && sed -i 's/^Status: blocked$/Status: ready-for-agent/' docs/tickets/w/01-x.md && git add -A && git commit -qm base2"], { cwd: resumed.cwd, env: { ...process.env, ...GIT } });
    const again = run({}, { args: ['--confirmed'], reuse: resumed.cwd });
    const lower = run({ '01': T('01').replace('Status:', 'status:') }, { args: ['--confirmed'] });
    // The plumbing brought over from workflow-src/develop-spec.js (loops 1.8–1.9).
    const oldGate = run({ '01': T('01') }, { args: ['--confirmed', '--preflight', 'test -f secret.json', '--no-baseline-preflight'] });
    const redBase = run(three, { args: ['--confirmed', '--preflight', 'echo boom; exit 3'] });
    const skipBase = run({ '01': T('01') }, { args: ['--confirmed', '--preflight', 'echo "SKIP live"'] });
    // Ticket verificacion-ci-panel/01: approved but the ticket's own preflight skips → blocked, never merged, "NO VERIFICADA —".
    // Control (2026-12-06, the reason back to blocker || nextStep in develop-spec-pi.js, reverted): exit 1, got ["01:blocked",false,"0","blocked"].
    const nvGate = run({ '01': T('01') }, { args: ['--confirmed', '--preflight', 'echo "SKIP live"', '--no-baseline-preflight'] });
    const badSetup = run({ '01': T('01'), '02': T('02') }, { args: ['--confirmed', '--worktree-setup', 'exit 7'] });
    const note = run(three, { args: ['--confirmed', '--integrate', 'open a PR and wait for CI'] });
    const envSetup = run(three, { args: ['--worktree-setup', 'cp ../.env .'] });
    const healed = run({ '01': T('01'), '02': T('02') }, { args: ['--confirmed'], env: { FAKE_CONFLICT: '1', FAKE_RESOLVE: 'both' } });
    const markers = run({ '01': T('01'), '02': T('02') }, { args: ['--confirmed'], env: { FAKE_CONFLICT: '1', FAKE_RESOLVE: 'markers' } });
    const redResolve = run({ '01': T('01'), '02': T('02') }, { args: ['--confirmed', '--preflight', '[ ! -f shared.txt ] || [ "$(wc -l < shared.txt)" -lt 2 ]'], env: { FAKE_CONFLICT: '1', FAKE_RESOLVE: 'both' } });
    const deps = run(three, { env: { FAKE_DEPS: '1' } });
    const noDeps = run(three, { args: ['--no-dependency-review'], env: { FAKE_DEPS: '1' } });
    const got = {
      plan: [plan.code, JSON.stringify(plan.out?.plan.waves), plan.order.length, plan.sh('git worktree list | wc -l')],
      full: [st(full), full.code, full.out?.handoff.status, full.maxActive, full.order.indexOf('S 03') > full.order.indexOf('E 01'),
        full.sh('cat t03.txt'), full.sh("git log --format=%s | grep -c '^merge: '"), full.status('01-x.md'), full.sh('git worktree list | wc -l'),
        full.sh("git branch --list 'spec/*' | wc -l"), /Landed \(3\)/.test(full.out?.brief), full.out?.finalReview?.spec.approved],
      reject: [st(reject), reject.order.some((l) => l.endsWith(' 03')), reject.status('01-x.md'), fs.existsSync(path.join(reject.cwd, '.pi/worktrees/spec-w-01')),
        /Waiting \(1\):\n- 03 — T03: blocked by 01 \(blocked\)/.test(reject.out?.brief)],
      serial: serial.maxActive,
      migration: [migr.maxActive <= 2, JSON.stringify(migr.out?.plan.waves), migr.order.indexOf('S 02') > migr.order.indexOf('E 01')],
      conflict: [st(conflict), /conflict in shared\.txt/.test(conflict.out?.brief), conflict.sh('git status --short --untracked-files=no | wc -l')],
      dirty: [dirty.out?.handoff.status, dirty.order.length],
      dupes: [dupes.out?.handoff.status, dupes.order.length, /01-x\.md and 01-y\.md/.test(dupes.out?.handoff.blocker)],
      setup: [st(setup), st(nosetup), nosetup.order.length, nosetup.status('01-x.md'), nosetup.sh('git worktree list | wc -l'), nosetup.sh("git branch --list 'spec/*' | wc -l"), st(oldGate), oldGate.order.length],
      redBase: [st(redBase), redBase.order.length, redBase.sh('git worktree list | wc -l'), redBase.sh("git log --format=%s | grep -c 'chore(tickets)' || true"), /nothing ran: the preflight \(echo boom; exit 3\) fails in a fresh worktree/.test(redBase.out?.brief), /Waiting \(2\):\n- 02 — T02: the run stopped before its turn\n- 03 — T03: blocked by 01 \(not-started\)/.test(redBase.out?.brief)],
      skipBase: [st(skipBase), skipBase.order.length, /SKIP live/.test(skipBase.out?.brief)],
      notVerified: [st(nvGate), /^NO VERIFICADA — preflight saltó SKIP live/.test(nvGate.out?.tickets[0]?.reason || ''), nvGate.sh("git log --format=%s | grep -c '^merge: ' || true"), nvGate.status('01-x.md')],
      badSetup: [st(badSetup), badSetup.order.length, badSetup.status('01-x.md'), badSetup.sh('git worktree list | wc -l'), badSetup.sh("git branch --list 'spec/*' | wc -l"), /Not started \(2\)/.test(badSetup.out?.brief)],
      config: [note.out?.handoff.status, note.order.length, /neither \{branch\} nor a git merge/.test(note.out?.handoff.blocker), /names a secret file/.test(envSetup.out?.plan.warnings[0] || '')],
      healed: [st(healed), healed.code, healed.sh('cat shared.txt | tr "\\n" ,'), /02 landed after a seat resolved a merge conflict with main/.test(healed.out?.brief), healed.sh('git worktree list | wc -l')],
      markers: [st(markers), /conflict in shared\.txt/.test(markers.out?.brief), markers.sh('git -C .pi/worktrees/spec-w-02 status --short | wc -l'), markers.sh('git -C .pi/worktrees/spec-w-02 log --format=%s -1')],
      redResolve: [st(redResolve), redResolve.sh('git -C .pi/worktrees/spec-w-02 status --short | wc -l'), redResolve.sh('git -C .pi/worktrees/spec-w-02 log --format=%s -1')],
      shape: [plan.out?.plan.parallelism.summary, JSON.stringify(plan.out?.plan.parallelism.longestChain), plan.out?.plan.dependencyReview],
      deps: [deps.out?.plan.dependencyReview?.reviewed, deps.out?.plan.dependencyReview?.avoidable.length, JSON.stringify(deps.out?.plan.dependencyReview?.whatIf?.waves), /1 of 1 dependencies look avoidable/.test(deps.out?.handoff.blocker), deps.order.length, noDeps.out?.plan.dependencyReview],
      quoted: [st(evil), fs.existsSync(path.join(evil.cwd, 'pwned')), evil.sh('git log --format=%s | grep "^merge: "')],
      usage: usage.code,
      finalReject: [finalReject.code, finalReject.out?.handoff.status, /final code review: \[FAIL\] todo/.test(finalReject.out?.brief)],
      relRun: [st(relRun), relRun.sh("git log --name-only --format= | grep -c '^runs/' || true"), relRun.sh('git worktree list | wc -l')],
      linked: [st(linked), fs.existsSync(linked.sh('git rev-parse --git-path MERGE_HEAD')), linked.sh('git status --short --untracked-files=no | wc -l')],
      loose: [loose.out?.handoff.status, loose.order.length, /04-x\.md/.test(loose.out?.handoff.blocker)],
      leftover: [st(leftover), /junk\.txt/.test(leftover.out?.brief)],
      lower: [st(lower), lower.status('01-x.md')],
      resumed: [st(resumed), st(again), again.sh('cat t01.txt'), again.sh('git worktree list | wc -l')],
    };
    const want = {
      plan: [[1, '[["01","02"],["03"]]', 0, '1'], 'without --confirmed the run started a ticket or made a worktree, or the planned waves are wrong'],
      full: [['01:done 02:done 03:done', 0, 'complete', 2, true, 'has01', '3', 'done', '1', '0', true, true],
        "the waves did not land every ticket, a dependent started before its blocker merged (03 must see 01's file), the slots were not used, or a worktree, a branch or the brief was left wrong"],
      reject: [['01:blocked 02:done 03:ready-for-agent', false, 'blocked', true, true], "a blocked ticket's dependent started, the ticket was not marked blocked, its worktree was not kept, or the brief does not say who waits"],
      serial: [1, '--max-parallel 1 still ran two tickets at once'],
      migration: [[true, '[["01","03"],["02"]]', true], 'two tickets that add a migration ran at once'],
      conflict: [['01:done 02:blocked', true, '0'], 'a merge conflict was not aborted, named and the ticket marked blocked'],
      dirty: [['blocked', 0], "a waves run started over the user's uncommitted work"],
      dupes: [['blocked', 0, true], 'two tickets with one id ran'],
      setup: [['01:done', '01:not-started', 0, 'ready-for-agent', '1', '0', '01:blocked', 2], '--worktree-setup did not run in the worktree before its ticket (the gitignored file the preflight reads must be copied in), or a preflight that cannot pass in a fresh worktree was found only after an implementer ran, or --no-baseline-preflight did not restore the old order'],
      redBase: [['01:not-started 02:ready-for-agent 03:ready-for-agent', 0, '1', '0', true, true], 'a preflight that is red before any ticket changed a line did not stop the run with every ticket still ready-for-agent and nothing left behind'],
      skipBase: [['01:not-started', 0, true], 'a preflight that skips an undeclared check in a fresh worktree still started a ticket'],
      notVerified: [['01:blocked', true, '0', 'blocked'], 'an approved ticket whose own preflight skipped was merged or marked done, or its reason does not open with "NO VERIFICADA —" (ticket verificacion-ci-panel/01)'],
      badSetup: [['01:not-started 02:not-started', 0, 'ready-for-agent', '1', '0', true], 'a ticket whose worktree setup failed was committed as blocked, or left an empty worktree or branch behind'],
      config: [['blocked', 0, true, true], 'an --integrate that is a note and not a merge command was run, or a --worktree-setup that copies a secret was not warned about on the plan'],
      healed: [['01:done 02:done', 0, '01,02,', true, '1'], 'a merge conflict between two tickets in flight was not resolved once in the ticket\'s worktree (both sides kept, preflight green, merged), or the brief does not disclose the unreviewed resolution'],
      markers: [['01:done 02:blocked', true, '0', 'feat: ticket 02'], 'a resolution that left conflict markers was merged, or the ticket\'s worktree was left mid-merge'],
      redResolve: [['01:done 02:blocked', '0', 'feat: ticket 02'], 'a conflict resolution whose preflight is red was merged, or was left in the ticket\'s worktree'],
      shape: [['3 ticket(s) in 2 wave(s), 1.5 per wave; the longest chain is 01 → 03', '["01","03"]', null], 'the plan does not say how parallel it is, or a dependency review appeared from a seat that returned nothing'],
      deps: [[1, 1, '[["01","02","03"]]', true, 0, null], 'the dependency review kept an edge the tickets do not declare, has no what-if plan, ran a ticket, or ran despite --no-dependency-review'],
      quoted: [['01:done', false, "merge: 01 — x $(touch pwned) it's"], 'a ticket title reached the shell unquoted'],
      usage: [2, '--seams is per ticket and must be refused'],
      finalReject: [[1, 'blocked', true], 'a final review that rejects still let the run report complete'],
      relRun: [['01:done', '0', '1'], "a relative --run-dir was created inside the ticket's worktree and swept into its commit (or kept the worktree from being removed)"],
      linked: [['01:done 02:blocked', false, '0'], 'a conflict in a run started from a linked worktree left the checkout mid-merge'],
      loose: [['blocked', 0, true], 'a ticket file that was never committed ran — its worktree, branched from HEAD, does not hold it'],
      leftover: [['01:not-started', true], "a file the worktree setup left, which git does not ignore, would have shipped in the ticket's commit"],
      resumed: [['01:blocked', '01:done', 'base2', '1'], 'a resumed ticket did not take what landed on the branch since it was blocked (its implementer must see base2.txt)'],
      lower: [['01:done', 'done'], 'a lower-case status: line was read but never rewritten, so the ticket would run again'],
    };
    for (const [k, [v, why]] of Object.entries(want)) {
      if (JSON.stringify(got[k]) !== JSON.stringify(v)) throw new Error(`${why} (got ${JSON.stringify(got[k])})`);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  return 'plan before any code · 03 waits for 01 to merge · 2 slots, 1 with --max-parallel 1 · one migration at a time · conflict aborted + blocked · dirty and duplicate ids refused · worktree setup · titles quoted';
});

// Ticket 01: develop-spec-pi forwards its --prd to every ticket's develop-phase-pi run.
check('develop-spec-pi: --prd is forwarded to every ticket', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ds-pi-prd-'));
  const bin = path.join(tmp, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'pi'), `#!/bin/sh
for a in "$@"; do case "$a" in @*) P="\${a#@}" ;; esac; done
ID=$(grep -o 'Implement ticket [0-9]*' "$P" | head -1 | grep -o '[0-9]*$')
case "$HARNESS_SEAT" in
  scout) echo "brief: x" ;;
  analyst) echo "1. x" ;;
  implementer-*) echo "$ID" > "t$ID.txt"; echo "t$ID.txt" ;;
  reviewer-*) printf '[PASS] a — x\\nAPROBADO\\n' ;;
  spec-*) printf '[PASS] tarea — x\\nAPROBADO\\n' ;;
  final-*) printf '[PASS] todo — x\\nAPROBADO\\n' ;;
  commit) echo "feat: ticket $ID" ;;
esac
`, { mode: 0o755 });
  const lineup = path.join(tmp, 'lineup.json');
  const e = (model) => ({ provider: 'fake', model });
  fs.writeFileSync(lineup, JSON.stringify({ version: 1, defaults: {}, harness: { pi: {
    scout: e('scout-1'), architect: e('arch-1'), orchestrator: e('orch-1'), implementer: e('impl-1'), reviewer: e('rev-1') } } }));
  const T = (id, o = {}) => `# ${id} — ${o.title ?? `T${id}`}\n\nStatus: ${o.status ?? 'ready-for-agent'}\nBlocked by: ${o.blockedBy ?? 'None'}\n\n## What to do\n\nx\n\n## Comments\n`;
  const GIT = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
  let n = 0;
  const run = (args = []) => {
    const repo = path.join(tmp, `r${++n}`);
    fs.mkdirSync(path.join(repo, 'docs/tickets/w'), { recursive: true });
    fs.writeFileSync(path.join(repo, 'docs/tickets/w', '01-x.md'), T('01'));
    execFileSync('sh', ['-c', 'git init -q -b main && git add -A && git commit -qm init'], { cwd: repo, env: { ...process.env, ...GIT } });
    const runDir = path.join(tmp, `run-${n}`);
    const r = require('node:child_process').spawnSync('node', [path.join(ROOT, 'plugins/harness-loops/scripts/develop-spec-pi.js'),
      '--tickets', 'docs/tickets/w', '--confirmed', '--no-jev', '--no-tmux', '--max-iter', '1', '--preflight', 'true', '--run-dir', runDir, ...args], {
      cwd: repo, encoding: 'utf8', timeout: 120000,
      env: { ...process.env, ...GIT, PATH: `${bin}:${process.env.PATH}`, MODEL_LINEUP_PATH: lineup },
    });
    let out = null;
    try { out = JSON.parse(r.stdout); } catch { /* usage errors print no JSON */ }
    const childPrompt = (seat) => { try { return fs.readFileSync(path.join(runDir, 'ticket-01', `${seat}.prompt.md`), 'utf8'); } catch { return null; } };
    return { code: r.status, out, err: r.stderr, childPrompt };
  };
  try {
    const withPrd = run(['--prd', 'docs/prds/x.md']);
    if (withPrd.code !== 0 || withPrd.out?.handoff.status !== 'complete') throw new Error(`waves with --prd did not complete: exit ${withPrd.code} ${withPrd.err.slice(-200)}`);
    const scout = withPrd.childPrompt('scout') || '';
    const spec = withPrd.childPrompt('spec-1') || '';
    if (!scout.includes('docs/prds/x.md')) throw new Error('ticket scout prompt does not name the forwarded --prd path');
    if (!spec.includes('docs/prds/x.md')) throw new Error('ticket spec prompt does not name the forwarded --prd path');
    const noPrd = run();
    if (noPrd.code !== 0 || noPrd.out?.handoff.status !== 'complete') throw new Error(`waves without --prd did not complete: exit ${noPrd.code} ${noPrd.err.slice(-200)}`);
    const scoutNo = noPrd.childPrompt('scout') || '';
    const specNo = noPrd.childPrompt('spec-1') || '';
    if (!scoutNo.includes('docs/prds/ (PRD activo)')) throw new Error('ticket scout prompt changed when --prd is absent');
    if (!specNo.includes('docs/prds/ (el PRD activo')) throw new Error('ticket spec prompt changed when --prd is absent');
    // --ui-check reaches every ticket, with its command or bare (the bare form runs the shipped ui-check.js, which,
    // with no config in the ticket's worktree, fails on "no url": FAILED, so the ticket is not merged).
    const stub = path.join(tmp, 'ui-ok.sh');
    fs.writeFileSync(stub, `#!/bin/sh\necho ran >> ${path.join(tmp, 'ui-ran')}\nprintf 'ui-check: 1 screen(s)\\nRESULT: PASS\\n'\n`, { mode: 0o755 });
    const withUi = run(['--ui-check', `sh ${stub}`]);
    if (withUi.out?.handoff.status !== 'complete' || !fs.existsSync(path.join(tmp, 'ui-ran'))) throw new Error(`--ui-check "<cmd>" did not reach the ticket, or a passing ui-check did not complete: ${withUi.err.slice(-200)}`);
    const bare = run(['--ui-check', '--prd', 'docs/prds/x.md']);
    const bareOut = (() => { try { return fs.readFileSync(path.join(tmp, `run-${n}`, 'ticket-01', 'ui-check-1.out.txt'), 'utf8'); } catch { return ''; } })();
    if (!/no url/.test(bareOut) || bare.out?.handoff.status === 'complete') throw new Error(`a bare --ui-check did not run the shipped ui-check.js in the ticket, or its FAILED run completed (out: ${bareOut.slice(0, 120)})`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  return '--prd reaches every ticket; without it the child prompts stay as before · --ui-check reaches every ticket, with or without its command';
});

// ui-check (PRD-006) opens a project's interface in a real browser and checks UI rules that hold for any web app.
// The fixtures carry one violation of each rule (bad.html, clicks.html) and the patterns that raised false alarms
// while it was calibrated on Tama OS (good.html: screen-reader-only text, an ellipsis, a line clamp, a button inside
// a field's box, a selected tab, content scrolling under a pinned tab bar). It needs Playwright and a Chromium: without
// them ui-check exits 3 and this check is NOT VERIFIED, never green.
//
// Negative controls (2026-11-16, each applied to ui-check.js, observed, reverted — all exit 1):
//   conversation-starved thresholds 240 px / 40 % lowered to 24 px / 10 % ...........................................
//     "a blocking rule did not exit 2 (exit 0): RESULT: PASS — 9 rule(s) warn"
//   layout shifts filtered on hadRecentInput again ..................................................................
//     "a 300 px block prepended above the content was not reported as abrupt-insert" — the click IS the recent input
//   UNSAFE label pattern emptied ....................................................................................
//     "\"Delete everything\" was not skipped as unsafe (unsafe=0)"
//   srOnly = false (screen-reader-only text counted) ..................................................................
//     "good.html raised a false alarm — text-cut-silently: span.sr-only 435px of text hidden, no ellipsis"
//   the pinned-bar guard in controls-overlap removed ...................................................................
//     "good.html raised a false alarm — controls-overlap: button 68% hidden under a"
//   the field-over-text pass removed (fields = []) ...................................................................
//     "bad.html: a select laid over a heading was not reported as text-over-text"
// The pinned-bar control first came back green: controls were filtered on being painted somewhere, so a control
// hidden whole under another never entered the comparison — the worst case was invisible. Fixed before recording.
// After the independent review (2026-11-17), each also applied to ui-check.js, observed, reverted — all exit 1:
//   the skip selector tested with matches() instead of closest() ..............................................
//     "a destructive or skipped button was pressed: /api/send /api/danger"
//   the unsafe test reads only the first name (aria-label "More" over "Delete account") ...........................
//     "a destructive or skipped button was pressed: /api/send /api/deleted-account /api/confirm"
//   an added role=alert node not counted as announced ............................................................
//     "an announced answer (status text, aria-expanded, its own label, an added role=alert, a focus move) was reported"
//   a focus move not counted as an answer .........................................................................
//     same message — «Edit name» reported as silent-click
//   a partial run allowed to exit 0 ..............................................................................
//     "a route that never became ready still passed (exit 0) — a partial run is NOT VERIFIED"
//   the "something already answers before serve" guard removed ...................................................
//     "a port another server already answers on was checked as if it were the app (exit 0: ui-check: 2 screen(s))"
//   ignore entries no longer validated ...........................................................................
//     "an ignore entry without a known rule (it would silence every rule) in the config did not exit 1 (exit 0)"
//   the retry in a fresh tab removed (2026-11-26; it covers any screen that did not open, not only a stuck goto) ....
//     "a page whose first load hung was not tried again in a fresh tab (exit 3): RESULT: NOT VERIFIED — 1 screen(s) never became ready"
// Not covered by a check: the SIGINT/SIGTERM/SIGHUP handlers that stop the server when ui-check itself is killed.
const UI_CHECK = 'plugins/harness-loops/scripts/ui-check.js';
const UI_SERVE = path.join(ROOT, 'scripts/fixtures/ui-check/serve.js');
// One ui-check run against the fixtures. {port} makes ui-check pick a free port; the fixture server logs its pid and
// every /api/ path to `hits`, so a check can prove a destructive button was never pressed and the server was stopped.
const uiCheckRun = (cfg, extra = []) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-check-'));
  const hits = path.join(tmp, 'hits');
  const conf = path.join(tmp, 'ui-check.json');
  fs.writeFileSync(conf, JSON.stringify({ url: 'http://127.0.0.1:{port}/', serve: `node ${UI_SERVE} {port} ${hits}`, ...cfg }));
  const json = path.join(tmp, 'out.json');
  const r = require('node:child_process').spawnSync('node', [path.join(ROOT, UI_CHECK), '--config', conf, '--json', json, ...extra], { encoding: 'utf8', timeout: 240000 });
  const out = fs.existsSync(json) ? JSON.parse(fs.readFileSync(json, 'utf8')) : null;
  const log = fs.existsSync(hits) ? fs.readFileSync(hits, 'utf8').split('\n').filter(Boolean) : [];
  const pid = Number((log.find((l) => l.startsWith('pid ')) || '').slice(4)) || null;
  let serverAlive = false;
  if (pid) {
    try {
      process.kill(pid, 0);
      // A zombie still answers kill(pid, 0) until its parent reaps it; only a running process counts as alive.
      const state = fs.readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1]?.[0];
      serverAlive = state !== 'Z';
      if (serverAlive) process.kill(pid, 'SIGKILL');
    } catch { /* stopped, as it should be (or no /proc: nothing more to learn) */ }
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  return { code: r.status, stdout: r.stdout || '', out, api: log.filter((l) => l.startsWith('/api/')), serverAlive };
};
const uiHits = (out, rule) => (out?.violations?.[rule]?.hits ?? []).map((h) => `${h.where} ${h.detail}`);
const uiCantRun = (r) => r.code === 3 && /Playwright not found|no browser could start/.test(r.stdout);
check('ui-check finds each static rule on bad.html, nothing on good.html, refuses typos, and a partial run is NOT VERIFIED', () => {
  const bad = uiCheckRun({ routes: ['bad.html', 'good.html'], viewports: [[1280, 800], [390, 800]], rules: { 'conversation-starved': 'block', accessibility: 'off' } });
  if (uiCantRun(bad)) skip(`ui-check could not run here: ${bad.stdout.trim().split('\n')[0]}`);
  if (bad.code !== 2) throw new Error(`a blocking rule did not exit 2 (exit ${bad.code}): ${bad.stdout.trim().split('\n').slice(-1)[0]}`);
  if (bad.serverAlive) throw new Error('the server ui-check started for the run was still running after it exited');
  if (JSON.stringify(bad.out.blocking) !== '["conversation-starved"]') throw new Error(`blocking should be exactly the promoted rule, got ${JSON.stringify(bad.out.blocking)}`);
  const want = ['page-scrolls-sideways', 'scroll-area-squeezed', 'text-cut-silently', 'control-off-screen', 'controls-overlap', 'text-over-text', 'tap-target-small', 'console-error', 'request-failed'];
  const missing = want.filter((r) => !bad.out.warnings.includes(r));
  if (missing.length) throw new Error(`bad.html: no ${missing.join(', ')} — a rule went blind`);
  if (!uiHits(bad.out, 'text-over-text').some((h) => h.includes('hidden under select'))) throw new Error('bad.html: a select laid over a heading was not reported as text-over-text');
  if (!uiHits(bad.out, 'text-cut-silently').some((h) => h.includes('cut off at the bottom'))) throw new Error('bad.html: wrapped text cut at the bottom of a fixed-height box was not reported');
  const room = uiCheckRun({ routes: ['room.html'], viewports: [[1280, 800]], rules: { accessibility: 'off' } });
  if (!uiHits(room.out, 'conversation-starved').some((h) => h.includes('collapsed to its content'))) throw new Error('room.html: a chat panel collapsed to its content over an empty window was not reported — the Tama OS room-thread bug');
  const onGood = Object.entries(bad.out.violations).flatMap(([rule, v]) => v.hits.filter((h) => h.screen.includes('good.html')).map((h) => `${rule}: ${h.where} ${h.detail}`));
  if (onGood.length) throw new Error(`good.html raised a false alarm — ${onGood[0]}`);
  for (const [cfg, what] of [
    [{ routes: ['good.html'], rules: { 'conversation-starve': 'block' } }, 'an unknown rule name'],
    [{ routes: ['good.html'], ignore: [{ rul: 'tap-target-small' }] }, 'an ignore entry without a known rule (it would silence every rule)'],
    [{ routes: ['good.html'], rule: { 'conversation-starved': 'block' } }, 'an unknown top-level key'],
  ]) {
    const r = uiCheckRun(cfg);
    if (r.code !== 1) throw new Error(`${what} in the config did not exit 1 (exit ${r.code}) — a typo would silently switch a check off`);
  }
  const partial = uiCheckRun({ routes: ['good.html', 'missing.html'], ready: 'main', viewports: [[1280, 800]], rules: { accessibility: 'off' } });
  if (partial.code !== 3 || !/RESULT: NOT VERIFIED/.test(partial.stdout)) throw new Error(`a route that never became ready still passed (exit ${partial.code}) — a partial run is NOT VERIFIED`);
  // A navigation that never starts is retried once in a fresh tab (a multi-page app on a dev server, 2026-11-26).
  const stuck = uiCheckRun({ routes: ['good.html', 'stuck-once.html'], viewports: [[1280, 800]], rules: { accessibility: 'off' } });
  if (stuck.code !== 0 || !/2 screen\(s\)/.test(stuck.stdout)) throw new Error(`a page whose first load hung was not tried again in a fresh tab (exit ${stuck.code}): ${stuck.stdout.trim().split('\n').slice(-1)[0]}`);
  const down = require('node:child_process').spawnSync('node', [path.join(ROOT, UI_CHECK), '--url', 'http://127.0.0.1:9/'], { encoding: 'utf8' });
  if (down.status !== 3 || !/NOT VERIFIED/.test(down.stdout)) throw new Error(`an app that never answers did not exit 3 NOT VERIFIED (exit ${down.status})`);
  // With "serve", something already answering on the URL would be checked instead of the app this run starts.
  const taken = execFileSync('node', ['-e', `
    const http = require('http'); const { spawn } = require('child_process');
    // spawn, not spawnSync: a blocked event loop would stop this server answering, and the check would test nothing.
    const srv = http.createServer((q, s) => s.end('<main>other app</main>')).listen(0, '127.0.0.1', () => {
      const port = srv.address().port;
      const c = spawn('node', [process.argv[1], '--url', 'http://127.0.0.1:' + port + '/', '--serve', 'node ' + process.argv[2] + ' ' + port]);
      let out = ''; c.stdout.on('data', (d) => { out += d; });
      c.on('close', (code) => { console.log(JSON.stringify({ code, out: out.trim().split('\\n')[0] })); srv.close(); });
    });`, path.join(ROOT, UI_CHECK), UI_SERVE], { encoding: 'utf8' });
  const t = JSON.parse(taken);
  if (t.code !== 3 || !/already answers/.test(t.out)) throw new Error(`a port another server already answers on was checked as if it were the app (exit ${t.code}: ${t.out})`);
  return `${want.length + 1} static rules fire on bad.html · good.html silent · promoted rule exits 2 · 3 config typos exit 1 · partial run, no app, port taken exit 3 · server stopped`;
});
check('ui-check presses buttons: silent, unannounced, abrupt and loose-red answers are reported, no destructive or skipped button is ever pressed', () => {
  const base = { routes: ['clicks.html'], viewports: [[1280, 800]], interactions: { enabled: true, maxPerScreen: 30, skip: ['[data-danger]'] }, rules: { accessibility: 'off', 'console-error': 'off' } };
  const ok = uiCheckRun(base);
  if (uiCantRun(ok)) skip(`ui-check could not run here: ${ok.stdout.trim().split('\n')[0]}`);
  const failing = uiCheckRun({ ...base, failRequests: ['**/api/send'] });
  const quiet = (label) => !Object.values(ok.out.violations).some((v) => v.hits.some((h) => h.where === `«${label}»`));
  const expect = [
    [!ok.api.some((a) => /wiped|deleted-account|trashed|danger/.test(a)), `a destructive or skipped button was pressed: ${ok.api.join(' ')}`],
    [ok.api.includes('/api/confirm'), 'the benign "Confirm" was not pressed — the skip selector caught the wrong button of two with the same label'],
    [ok.out.stats.unsafe.length === 3, `"Delete everything", aria-label "More" over "Delete account" and a bare 🗑 were not all held back (${ok.out.stats.unsafe.length})`],
    [uiHits(ok.out, 'silent-click').some((h) => h.includes('«Silence»')), 'a button that does nothing was not reported as silent-click'],
    [uiHits(ok.out, 'change-unannounced').some((h) => h.includes('«Mute change»')), 'a change nobody announced was not reported'],
    [uiHits(ok.out, 'abrupt-insert').some((h) => h.includes('«Shove»')), 'a 300 px block prepended above the content was not reported as abrupt-insert'],
    [uiHits(ok.out, 'error-unannounced').some((h) => h.includes('«Loose red»')), 'loose red error text was not reported as error-unannounced'],
    [uiHits(ok.out, 'error-unannounced').some((h) => h.includes('«Dark red»')), 'a dark-theme error colour (#f87171) was not read as an error'],
    [!uiHits(ok.out, 'error-unannounced').some((h) => h.includes('«Orange note»')), 'orange text (#f97316) was read as an error — red is a hue, not a strong red channel'],
    [['Save', 'Menu', 'Load', 'Send to API', 'Alert save', 'Edit name'].every(quiet), 'an announced answer (status text, aria-expanded, its own label, an added role=alert, a focus move) was reported'],
    [ok.out.stats.pressed > 0 && ok.code === 0, `the probe did not complete (exit ${ok.code})`],
    [uiHits(failing.out, 'error-unannounced').some((h) => h.includes('«Send to API»')), 'with failRequests the API error shown as loose red text was not reported — the failing-backend condition does nothing'],
    [!ok.serverAlive && !failing.serverAlive, 'the fixture server outlived ui-check'],
  ];
  const bad = expect.find(([pass]) => !pass);
  if (bad) throw new Error(bad[1]);
  return `${ok.out.stats.pressed} buttons pressed, 3 held back as unsafe, none of them reached the server · 4 interaction rules fire · announced answers stay silent`;
});
check('ui-check accessibility: axe-core reports bad.html and stays silent on good.html', () => {
  const r = uiCheckRun({ routes: ['bad.html', 'good.html'], viewports: [[1280, 800]] });
  if (uiCantRun(r)) skip(`ui-check could not run here: ${r.stdout.trim().split('\n')[0]}`);
  if ((r.out?.skipped ?? []).some((n) => n.startsWith('accessibility'))) skip('axe-core is not installed in the project or the global npm root (npm i -g axe-core)');
  const hits = r.out.violations.accessibility?.hits ?? [];
  if (!hits.some((h) => h.screen.includes('bad.html') && /image-alt/.test(h.detail))) throw new Error('an image with no alt on bad.html was not reported');
  const good = hits.filter((h) => h.screen.includes('good.html'));
  if (good.length) throw new Error(`good.html raised an accessibility alarm — ${good[0].detail}`);
  return 'axe-core runs inside ui-check: image-alt on bad.html, nothing on good.html';
});

// git-sync (2026-12-19): unsaved work reaches GitHub on its own, on a backup branch, without touching the operator's
// branch, index or files; secrets, big files and public repositories stay out; a cloud session's claude/* branch is
// announced. The cases live in scripts/fixtures/git-sync/e2e.sh (a fake remote, a fake gh, a throwaway HOME).
// Negative controls (2026-12-19, each applied, observed, reverted — all exit 1):
//   `set -f` dropped from excluded_name .......... "FAIL a .env.example at the top does not unprotect .env.production"
//   the secret-name list emptied .................. "FAIL snapshot leaves out .env"
//   --no-verify dropped from the backup push ...... "FAIL dirty: backup branch pushed"
//   the nested-repository exclusion removed ....... "FAIL nested worktree kept out of the main snapshot"
//   --cc dropped from the history check ........... "FAIL merge commit secret: <sha>"
//   --cc replaced by -m ........................... "FAIL a merge that brings in pushed files with fake keys is still backed up"
//   the origin/backup/* exclusion dropped .......... "FAIL a commit only on a backup branch is still checked"
//   claude/* skipped among unchecked-out branches . "FAIL claude/x backup lost"
//   the behind-its-origin loop absent (the script as it was before it) . "FAIL behind: " and "FAIL behind hook: "
//   the same-name condition dropped ............... "FAIL a branch with no upstream, an upstream of another name, …"
//   watches_origin made to return 0 ............... "FAIL a repository never pushed to from here was announced"
//   the git-sync-watch mark never written ......... "FAIL reflog gone"
//   the claude/* fetch run every time ............. "FAIL a repository with nothing new was fetched"
//   the empty-rsha guard removed .................. "FAIL a repository with nothing new was fetched"
//   the --notify dedupe removed ................... "FAIL notify"
//   the 30-day cutoff of a behind branch removed .. "FAIL a commit older than 30 days was announced"
//   bare commits of earlier versions not honored .. "FAIL a claude/* branch announced by an earlier version was announced again"
//   bare commits honored for every row ............ "FAIL notify"
//   the hook's network wait left at 15 seconds .... "FAIL slow origin: 9 s"
check('git-sync: backs up unsaved work on a backup branch without touching the real one, leaves secrets out, announces cloud branches', () => {
  for (const tool of ['bash', 'flock', 'git']) {
    try { execFileSync('sh', ['-c', `command -v ${tool}`], { stdio: 'pipe' }); } catch { skip(`${tool} is not installed`); }
  }
  let out;
  try {
    out = execFileSync('bash', [path.join(ROOT, 'scripts/fixtures/git-sync/e2e.sh')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 180000 });
  } catch (e) { out = String(e.stdout || ''); }
  const fails = out.split('\n').filter((l) => l.startsWith('FAIL'));
  const passes = out.split('\n').filter((l) => l.startsWith('PASS')).length;
  if (fails.length || passes < 40) throw new Error(fails[0] || `only ${passes} cases passed`);
  return `${passes} cases: snapshot on top of HEAD, branch and index untouched, secrets and big files out, public repos skipped, worktrees apart, cloud branches announced`;
});

// The hook is inert until `git-sync install` wrote the config; with it, SessionStart names a cloud branch and
// SessionEnd backs up in the background without making the session wait.
check('git-sync hook: silent without config; names a cloud branch at session start; backs up at session end', () => {
  const hook = path.join(ROOT, 'plugins/harness-guards/scripts/hooks/git-sync.js');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'git-sync-hook-'));
  const env = { PATH: process.env.PATH, HOME: path.join(tmp, 'home'), XDG_CONFIG_HOME: path.join(tmp, 'home/.config'), XDG_STATE_HOME: path.join(tmp, 'home/.local/state'), GIT_CONFIG_GLOBAL: path.join(tmp, 'gitconfig') };
  const sh = (cmd, cwd = tmp) => execFileSync('sh', ['-c', cmd], { cwd, env, stdio: 'pipe', encoding: 'utf8' });
  const run = (payload) => execFileSync('node', [hook], { input: JSON.stringify(payload), env, encoding: 'utf8', timeout: 30000 });
  try {
    sh('git config --global user.name t && git config --global user.email t@x && git config --global init.defaultBranch main && git init -q --bare remote.git && git clone -q remote.git roots/app 2>/dev/null');
    const app = path.join(tmp, 'roots/app');
    sh('echo a > a && git add a && git commit -qm init && git push -q origin main && git clone -q ../../remote.git ../../cloud 2>/dev/null', app);
    sh('git checkout -q -b claude/night && echo c > c && git add c && git commit -qm "feat: cloud work" && git push -q origin claude/night', path.join(tmp, 'cloud'));
    const silent = run({ hook_event_name: 'SessionStart', source: 'startup', cwd: app });
    fs.mkdirSync(path.join(tmp, 'home/.config/git-sync'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'home/.config/git-sync/config'), `root=${path.join(tmp, 'roots')}\n`);
    const start = run({ hook_event_name: 'SessionStart', source: 'startup', cwd: app });
    const resumed = run({ hook_event_name: 'SessionStart', source: 'resume', cwd: app });
    sh('echo b >> a', app);
    const t0 = Date.now();
    run({ hook_event_name: 'SessionEnd', cwd: app });
    const took = Date.now() - t0;
    let backed = '';
    for (let i = 0; i < 40 && !backed; i++) {
      try { backed = sh("git --git-dir=remote.git for-each-ref --format='%(refname)' refs/heads/backup").trim(); } catch { /* not yet */ }
      if (!backed) execFileSync('sleep', ['0.25']);
    }
    const ctx = start ? JSON.parse(start).hookSpecificOutput?.additionalContext || '' : '';
    const expect = [
      [silent === '', `without config the hook spoke: ${silent.slice(0, 80)}`],
      [/origin\/claude\/night \(1 commit\(s\)\): feat: cloud work/.test(ctx), `session start did not name the cloud branch: ${ctx.slice(0, 120)}`],
      [/never merge it unasked/.test(ctx), 'the notice does not forbid merging unasked'],
      [resumed === '', 'a resumed session was told again'],
      [took < 3000, `SessionEnd made the session wait ${took} ms`],
      [/refs\/heads\/backup\/.+\/main/.test(backed), 'SessionEnd did not back up the uncommitted edit'],
    ];
    const bad = expect.find(([ok]) => !ok);
    if (bad) throw new Error(bad[1]);
    return `inert without config · cloud branch named at startup only · SessionEnd returned in ${took} ms and the backup landed`;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// catch-up step 5 (baseline 2026.12.19): one deploy script, run by CI after the gate on push to main only, whatever the
// host; deploy-detect finds the host from the files and the hazards that would deploy or build a backup branch.
// Negative controls (2026-12-19, each applied, observed, reverted — all exit 1):
//   the main-only condition struck from step 5 ... "catch-up's deploy step does not say: deploys on push to main only"
//   VERSION left at 2026.12.09 ................... "the baseline VERSION is 2026.12.09, older than 2026.12.19 …"
check('catch-up deploy step and deploy-detect: one deploy script, after the gate, on push to main only, any host', () => {
  const text = read(commandPath('catch-up'));
  const step = (text.split(/^5\. /m)[1] || '').split(/^6\. /m)[0];
  const rules = [
    [/deploy-detect\.js/, 'runs deploy-detect'],
    [/`\.claude\/deploy\.sh` is the only way the project deploys/, '.claude/deploy.sh is the one way to deploy'],
    [/`needs:` the gate job/, 'the deploy job needs the gate job'],
    [/github\.ref ==\s+'refs\/heads\/main'/, 'deploys on push to main only'],
    [/never cancels a deploy in progress/, 'a deploy in progress is never cancelled'],
    [/no\s+SSH key goes into GitHub/, 'a server with its own runner deploys itself'],
    [/Never read, print or write a secret value yourself/, 'secrets go to the operator'],
    [/both is a double deploy/, 'one deploy path'],
    [/backup\/\*\*": false/, 'a native integration must not build backup branches'],
    [/never deploy to try them/, 'catch-up never deploys'],
  ];
  for (const [re, what] of rules) if (!re.test(step)) throw new Error(`catch-up's deploy step does not say: ${what}`);
  const version = read('plugins/harness-guards/baseline/VERSION').trim();
  if (version < '2026.12.19') throw new Error(`the baseline VERSION is ${version}, older than 2026.12.19: projects would not hear of the deploy rules`);
  const entry = (read('plugins/harness-guards/baseline/CHANGELOG.md').split(/^## 2026\.12\.19$/m)[1] || '').split(/^## /m)[0];
  if (!/deploy\.sh/.test(entry) || !/push to `main` only/.test(entry)) throw new Error('the baseline CHANGELOG has no 2026.12.19 entry for the deploy rules');
  if (!/baseline\/deploy-detect\.js/.test(read('plugins/harness-guards/scripts/hooks/baseline-check.js'))) throw new Error('baseline-check does not copy deploy-detect.js where catch-up runs it');

  const detect = path.join(ROOT, 'plugins/harness-guards/baseline/deploy-detect.js');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-detect-'));
  const mk = (name, files) => {
    const d = path.join(tmp, name);
    for (const [f, body] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), body); }
    return JSON.parse(execFileSync('node', [detect, d, '--json'], { encoding: 'utf8' }));
  };
  try {
    const cf = mk('cf', { 'wrangler.jsonc': '{"name":"x"}', 'pnpm-lock.yaml': '', 'package.json': '{"scripts":{"deploy":"astro build && wrangler deploy"}}', '.github/workflows/ci.yml': 'on:\n  push:\n    branches: [main]\njobs: {}\n' });
    const pages = mk('pages', { 'wrangler.toml': 'name = "x"\npages_build_output_dir = "dist"\n' });
    const vc = mk('vc', { 'vercel.json': '{}', 'package-lock.json': '', 'package.json': '{}', '.github/workflows/ci.yml': 'on:\n  push:\njobs: {}\n' });
    const vcOk = mk('vcok', { 'vercel.json': '{"git":{"deploymentEnabled":{"backup/**":false,"claude/**":false}}}' });
    const vcOff = mk('vcoff', { 'vercel.json': '{"git":{"deploymentEnabled":false}}' });
    const vcHalf = mk('vchalf', { 'vercel.json': '{"git":{"deploymentEnabled":{"backup/**":false}}}' });
    const wf = (name, on) => mk(name, { '.github/workflows/w.yml': `${on}\njobs: {}\n` }).hazards;
    const triggers = {
      pushNextToFilteredPr: wf('t1', 'on:\n  push:\n  pull_request:\n    branches: [main]'),
      starStar: wf('t2', "on:\n  push:\n    branches: ['**']"),
      tagsOnly: wf('t3', 'on:\n  push:\n    tags:\n      - v*'),
      mainList: wf('t4', 'on:\n  push:\n    branches:\n      - main\n  pull_request:'),
      inline: wf('t5', 'on: [push, pull_request]'),
      list: wf('t6', 'on:\n  - push\n  - pull_request'),
      quotedList: wf('t7', "on:\n  - 'push'"),
    };
    const srv = mk('srv', { 'compose.yaml': 'services: {}\n', Dockerfile: 'FROM x\n', '.claude/deploy.sh': '#!/bin/sh\n' });
    const lib = mk('lib', { 'README.md': '# a library\n' });
    const expect = [
      [cf.targets[0]?.provider === 'cloudflare-workers' && cf.targets[0].command === 'pnpm exec wrangler deploy', `Cloudflare not found or wrong command: ${JSON.stringify(cf.targets[0])}`],
      [cf.packageScript === 'astro build && wrangler deploy', 'the package.json deploy script was not reported'],
      [pages.targets[0]?.provider === 'cloudflare-pages' && /pages deploy/.test(pages.targets[0].command), `Pages not found: ${JSON.stringify(pages.targets[0])}`],
      [pages.hazards.length === 1 && /preview deployments/.test(pages.hazards[0]) && !pages.hazards.some((h) => /Workers Builds/.test(h)), `Pages got the wrong advice: ${JSON.stringify(pages.hazards)}`],
      [cf.hazards.length === 1 && /non-production branch builds/.test(cf.hazards[0]), `Cloudflare: expected only the Workers Builds note, got ${JSON.stringify(cf.hazards)}`],
      [vc.targets[0]?.provider === 'vercel' && vc.targets[0].secrets.includes('VERCEL_TOKEN'), 'Vercel not found with its token'],
      [vc.hazards.some((h) => /runs on every push/.test(h)) && vc.hazards.some((h) => /deploymentEnabled/.test(h)), `Vercel hazards missing: ${JSON.stringify(vc.hazards)}`],
      [vcOk.hazards.length === 0, 'a vercel.json that stops backup previews was flagged'],
      [vcOff.hazards.length === 0, 'a vercel.json with Git builds off entirely (deploymentEnabled: false) was flagged'],
      [vcHalf.hazards.some((h) => /deploymentEnabled/.test(h)), 'a vercel.json that still builds claude/** previews passed'],
      [triggers.pushNextToFilteredPr.length === 1, 'an unfiltered push next to a filtered pull_request was not flagged'],
      [triggers.starStar.length === 1, "branches: ['**'] passed as filtered"],
      [triggers.tagsOnly.length === 0, 'a tag-only push was flagged'],
      [triggers.mainList.length === 0, 'a push limited to main (block list) was flagged'],
      [triggers.inline.length === 1, 'on: [push, pull_request] was not flagged'],
      [triggers.list.length === 1, 'on: as a block list (- push) was not flagged'],
      [triggers.quotedList.length === 1, "on: as a quoted block list (- 'push') was not flagged"],
      [srv.targets[0]?.provider === 'server-docker' && srv.deployScript === true, 'a server project or its deploy.sh was missed'],
      [lib.targets.length === 0, 'a library got a deploy target'],
    ];
    const bad = expect.find(([ok]) => !ok);
    if (bad) throw new Error(bad[1]);
    return `${rules.length} rules in step 5 · baseline ${version} · deploy-detect: Workers, Pages, Vercel, server, library, 7 trigger shapes, half a Vercel rule, Git builds off`;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

const GLYPH = { pass: '✓', fail: '✗', skip: '⊘' };
let failed = 0, skipped = 0;
for (const r of results) {
  if (r.state === 'fail') failed++;
  if (r.state === 'skip') skipped++;
  console.log(`${GLYPH[r.state]} ${r.name}${r.detail ? ` — ${r.detail}` : ''}`);
}
const passed = results.length - failed - skipped;
console.log(`${passed}/${results.length} checks passed${skipped ? ` · ${skipped} NOT VERIFIED (⊘ above — not green, just unrun)` : ''}`);
process.exit(failed ? 1 : 0);
