#!/usr/bin/env node
// readme-figures — the pictures of the README, in English, French and Spanish, light and dark:
//   docs/img/panel.<lang>.<theme>.png   the weekly panel, drawn by harness-panel's own view from example data
//   docs/img/loop.<lang>.<theme>.png    how one ticket goes through develop-phase
// Example data only: no figure here comes from anyone's machine, and every panel says so in its footer.
// Needs Chrome or Chromium (CHROME=<path> to pick one). Run it after changing panel-view.js or this file:
//   node scripts/readme-figures.js

'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const view = require('../plugins/harness-guards/scripts/panel-view.js');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'docs', 'img');
const CHROME = process.env.CHROME || ['google-chrome', 'chromium', 'chromium-browser'].find((c) => { try { execFileSync('which', [c], { stdio: 'ignore' }); return true; } catch { return false; } });
if (!CHROME) { console.error('readme-figures: no Chrome or Chromium found (set CHROME)'); process.exit(3); }
const FONTS = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Source+Serif+4:opsz,wght@8..60,400&family=Archivo:wght@400;500;600&family=Martian+Mono:wght@400;500&display=swap">';

// ---- the panel, from example data ----------------------------------------------------------------------
const NOW = Date.parse('2026-12-14T09:00:00Z');
const CARDS = {
  en: [
    { kind: 'prompt', count: '7 times in 5 sessions', title: 'You ask for the weekly report with the same words', action: 'turn it into a skill, so one word does the job.', snippet: '/session-review' },
    { kind: 'skill', count: '6 corrections in 18 uses', title: 'You correct one in three results of client-report', action: 'run it blind against no skill and keep the better version.', snippet: '/skill-loop client-report' },
    { kind: 'rule', count: '', title: 'One prompt in four only says "go on"', action: 'give the agent one rule about when it may go on alone.', snippet: 'Inside a task I already approved, go on without asking at each step. Stop only before something irreversible.' },
  ],
  es: [
    { kind: 'prompt', count: '7 veces en 5 sesiones', title: 'Pides el informe semanal con las mismas palabras', action: 'conviértelo en un skill y bastará una palabra.', snippet: '/session-review' },
    { kind: 'skill', count: '6 correcciones en 18 usos', title: 'Corriges una de cada tres entregas de informe-cliente', action: 'compáralo a ciegas contra no usarlo y quédate con la mejor versión.', snippet: '/skill-loop informe-cliente' },
    { kind: 'rule', count: '', title: 'Uno de cada cuatro prompts solo dice «sigue»', action: 'dale al agente una regla sobre cuándo puede seguir solo.', snippet: 'Dentro de una tarea que ya aprobé, sigue sin pedir confirmación en cada paso. Para solo ante algo irreversible.' },
  ],
  fr: [
    { kind: 'prompt', count: '7 fois dans 5 sessions', title: 'Vous demandez le rapport hebdomadaire avec les mêmes mots', action: 'faites-en un skill : un mot suffira.', snippet: '/session-review' },
    { kind: 'skill', count: '6 corrections sur 18 utilisations', title: 'Vous corrigez un résultat sur trois de rapport-client', action: 'comparez-le à l\'aveugle avec et sans, et gardez la meilleure version.', snippet: '/skill-loop rapport-client' },
    { kind: 'rule', count: '', title: 'Un prompt sur quatre dit seulement « continue »', action: 'donnez à l\'agent une règle qui dit quand il peut continuer seul.', snippet: 'Dans une tâche que j\'ai déjà approuvée, continue sans demander à chaque étape. Arrête-toi seulement avant une action irréversible.' },
  ],
};
const PROPOSAL = {
  en: ['21 tickets were blocked by plumbing, not by their code.', "Check that the project's gate passes in a clean checkout.", 'preflight, in a clean worktree'],
  es: ['21 tickets se bloquearon por fontanería, no por su código.', 'Comprueba que las pruebas del proyecto pasan en un checkout limpio.', 'preflight, en un worktree limpio'],
  fr: ['21 tickets bloqués par la plomberie, pas par leur code.', 'Vérifiez que la porte du projet passe dans un checkout propre.', 'preflight, dans un worktree propre'],
};
const example = (lang) => ({
  lang, now: NOW, days: 60, sessions: 184, sample: true,
  series: { labels: [43, 44, 45, 46, 47, 48, 49, 50], approved: [3, 4, 2, 5, 6, 4, 7, 5], other: [2, 3, 4, 2, 3, 1, 2, 1], catches: [1, 2, 4, 3, 2, 5, 3, 2], ciPct: [70, 75, 72, 80, 84, 82, 88, 86], cost: [38, 35, 33, 30, 29, 27, 25, 24.6] },
  kpi: { delivered: { landed: 36, blocked: 18 }, caught: { catches: 22, fixed: 20, since: '2026-10-19' } },
  missions: { tickets: 54, approved: 43, verified: 39, ciChecked: 43, ciGreen: 37, greenPct: 86, spentUsd: 1061, reworkPct: 31, perApproved: 22.4, perVerified: 24.6, perGreen: 28.7, unpriced: 0,
    projects: [{ name: 'shop-api', approved: 18, tickets: 22, costUsd: 452 }, { name: 'billing', approved: 14, tickets: 17, costUsd: 341 }, { name: 'docs-site', approved: 11, tickets: 15, costUsd: 268 }] },
  ci: { repos: [{ repo: 'shop-api', redDays: 2, minutes: 214, runs: 61 }, { repo: 'billing', redDays: 1, minutes: 133, runs: 40 }, { repo: 'docs-site', redDays: 0, minutes: 41, runs: 22 }], billing: null },
  causes: [{ key: 'review', n: 12 }, { key: 'preflight', n: 10 }, { key: 'setup', n: 6 }, { key: 'dead', n: 3 }, { key: 'conflict', n: 2 }, { key: 'ticket', n: 2 }], friction: 21, working: 14,
  waves: { widths: [21, 11, 6, 2], total: 40, plans: 14, withBlocker: 31, tickets: 67 },
  skills: [['develop-phase', 61], ['frontend-design', 48], ['grilling', 33], ['session-review', 12], ['skill-loop', 6]], unused: ['iterate', 'review-loop'],
  quota: { used: 58, elapsed: 51, ahead: 7, daysLeft: 3.4 },
  how: { continuationPct: 24, corrections: 41, sessions: 184, status: 14, model: 13, simpler: 6 },
  proposal: PROPOSAL[lang], cards: CARDS[lang], followUp: [], coach: null,
});

// ---- the loop, as a diagram -------------------------------------------------------------------------
const LOOP = {
  en: { title: 'One ticket through develop-phase', sub: 'Every seat is a separate agent. The reviewers never see how the implementer reasoned.',
    seats: [['Scout', 'reads the repo, writes a short brief'], ['Analyst', 'plans, names the seams to test'], ['Implementer', 'writes the tests first, then the code'], ['Two reviewers', 'code against the rubric, change against the spec'], ['Preflight', "the project's own gate: exit 0 or not done"], ['Commit', 'only what this run wrote']],
    family: 'another model family than the implementer', back: 'rejected, or the gate is red: back to the implementer, 5 rounds at most, then the human decides',
    waves: 'develop-spec: a folder of tickets, worked in waves, two at a time, each in its own git worktree',
    guards: 'harness-guards, on every session: no destructive command, no secret written, no --no-verify, no commit after an unverified run',
    panel: 'harness-panel, every week: what the gate caught, what each ticket cost, what to change' },
  es: { title: 'Un ticket a través de develop-phase', sub: 'Cada puesto es un agente distinto. Los revisores nunca ven cómo razonó el implementador.',
    seats: [['Explorador', 'lee el repo y escribe un resumen corto'], ['Analista', 'planifica y nombra las costuras a probar'], ['Implementador', 'escribe primero los tests, luego el código'], ['Dos revisores', 'código contra la rúbrica, cambio contra la spec'], ['Preflight', 'la puerta del propio proyecto: código 0 o no está hecho'], ['Commit', 'solo lo que escribió esta corrida']],
    family: 'otra familia de modelos que el implementador', back: 'rechazado, o la puerta en rojo: vuelve al implementador, 5 rondas como máximo, luego decide la persona',
    waves: 'develop-spec: una carpeta de tickets, en oleadas de dos a la vez, cada uno en su propio worktree de git',
    guards: 'harness-guards, en cada sesión: ningún comando destructivo, ningún secreto escrito, nada de --no-verify, ningún commit tras una corrida sin verificar',
    panel: 'harness-panel, cada semana: qué atrapó la puerta, cuánto costó cada ticket, qué cambiar' },
  fr: { title: 'Un ticket dans develop-phase', sub: 'Chaque poste est un agent distinct. Les relecteurs ne voient jamais le raisonnement de l\'implémenteur.',
    seats: [['Éclaireur', 'lit le dépôt, écrit un court résumé'], ['Analyste', 'planifie, nomme les coutures à tester'], ['Implémenteur', 'écrit d\'abord les tests, puis le code'], ['Deux relecteurs', 'le code face à la grille, le changement face à la spec'], ['Preflight', 'la porte du projet : code 0 ou pas fini'], ['Commit', 'seulement ce que ce passage a écrit']],
    family: 'une autre famille de modèles que l\'implémenteur', back: 'rejeté, ou porte rouge : retour à l\'implémenteur, 5 tours au plus, puis l\'humain décide',
    waves: 'develop-spec : un dossier de tickets, en vagues de deux à la fois, chacun dans son propre worktree git',
    guards: 'harness-guards, à chaque session : aucune commande destructrice, aucun secret écrit, pas de --no-verify, pas de commit après un passage non vérifié',
    panel: 'harness-panel, chaque semaine : ce que la porte a arrêté, le coût de chaque ticket, quoi changer' },
};
const escX = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
function wrap(text, n) { const out = []; let line = ''; for (const w of text.split(' ')) { if ((line + ' ' + w).trim().length > n) { out.push(line.trim()); line = w; } else line += ` ${w}`; } out.push(line.trim()); return out; }
function loop(lang, theme) {
  const t = LOOP[lang];
  const W = 1200, bw = 168, gap = 30, x0 = 24, y0 = 206, bh = 150;
  const xs = t.seats.map((_, i) => x0 + i * (bw + gap));
  const box = ([name, what], i) => {
    const rev = i === 3, x = xs[i];
    return `<rect x="${x}" y="${y0}" width="${bw}" height="${bh}" class="${rev ? 'rv' : 'bx'}"/><text x="${x + 16}" y="${y0 + 34}" class="nm">${escX(name)}</text>${wrap(what, 20).map((l, k) => `<text x="${x + 16}" y="${y0 + 64 + k * 19}" class="wh">${escX(l)}</text>`).join('')}${i < 5 ? `<path d="M${x + bw + 4} ${y0 + bh / 2}H${x + bw + gap - 6}" class="ar"/>` : ''}`;
  };
  const back = `<path d="M${xs[4] + bw / 2} ${y0 + bh + 6}V${y0 + bh + 40}H${xs[2] + bw / 2}V${y0 + bh + 10}" class="bk"/>${wrap(t.back, 70).map((l, k) => `<text x="${xs[2] + bw / 2 + 14}" y="${y0 + bh + 64 + k * 20}" class="wh">${escX(l)}</text>`).join('')}`;
  const fam = `<path d="M${xs[3]} ${y0 - 14}H${xs[3] + bw}" class="fm"/><text x="${xs[3] + bw / 2}" y="${y0 - 24}" text-anchor="middle" class="sm">${escX(t.family)}</text>`;
  const band = (y, text, cls) => `<rect x="${x0}" y="${y}" width="${W - 2 * x0}" height="44" class="${cls}"/><text x="${x0 + 18}" y="${y + 28}" class="bt">${escX(text)}</text>`;
  const H = 600;
  const svg = `<svg viewBox="0 0 ${W} ${H}" width="${W}" role="img" aria-label="${escX(t.title)}"><text x="${x0}" y="52" class="h">${escX(t.title)}</text><text x="${x0}" y="82" class="sb">${escX(t.sub)}</text>${band(104, t.waves, 'bd')}${fam}${t.seats.map(box).join('')}<defs><marker id="m" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" class="mk"/></marker></defs>${back}${band(H - 112, t.guards, 'bd')}${band(H - 58, t.panel, 'bd')}</svg>`;
  const dark = theme === 'dark';
  const css = `body{margin:0;background:${dark ? '#0A1F14' : '#FAFAF6'}}svg{display:block;font-family:Archivo,system-ui,sans-serif}
.h{font:400 34px 'Source Serif 4',Georgia,serif;fill:${dark ? '#FAFAF6' : '#14201A'}}.sb,.wh{font-size:15px;fill:${dark ? '#C3CBC5' : '#43504A'}}.sm{font:500 12px 'Martian Mono',monospace;fill:${dark ? '#00E599' : '#047857'}}
.bx{fill:${dark ? '#11291C' : '#fff'};stroke:${dark ? 'rgba(250,250,246,.2)' : 'rgba(20,32,26,.18)'}}.rv{fill:${dark ? '#11291C' : '#fff'};stroke:${dark ? '#00E599' : '#047857'};stroke-width:2}
.nm{font:400 20px 'Source Serif 4',Georgia,serif;fill:${dark ? '#FAFAF6' : '#14201A'}}.ar,.fm{stroke:${dark ? '#00E599' : '#047857'};stroke-width:2;fill:none;marker-end:url(#m)}.fm{marker-end:none;stroke-dasharray:3 3}.mk{fill:${dark ? '#00E599' : '#047857'}}
.bk{stroke:${dark ? '#F5A524' : '#C2410C'};stroke-width:2;fill:none;stroke-dasharray:6 4;marker-end:url(#m)}.bd{fill:${dark ? '#14201A' : '#E8F5EC'}}.bt{font:500 14.5px Archivo,system-ui,sans-serif;fill:${dark ? '#FAFAF6' : '#14201A'}}`;
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8">${FONTS}<style>${css}</style></head><body>${svg.replace('class="bk"/>', 'class="bk" style="stroke:' + (dark ? '#F5A524' : '#C2410C') + '"/>')}</body></html>`;
}

// ---- shoot -------------------------------------------------------------------------------------------
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'readme-figures-'));
function shoot(html, out, width) {
  const file = path.join(tmp, 'page.html');
  fs.writeFileSync(file, html.replace('</body>', '<script>document.body.dataset.h=Math.ceil(document.documentElement.getBoundingClientRect().height)</script></body>'));
  const flags = ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--virtual-time-budget=8000', `--window-size=${width},2000`];
  const dom = execFileSync(CHROME, [...flags, '--dump-dom', `file://${file}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const height = Number((/data-h="(\d+)"/.exec(dom) || [])[1]);
  if (!height) throw new Error(`could not measure ${out}`);
  execFileSync(CHROME, [...flags.slice(0, -1), `--window-size=${width},${height}`, '--force-device-scale-factor=1.5', `--screenshot=${out}`, `file://${file}`], { stdio: 'ignore' });
  return height;
}
fs.mkdirSync(OUT, { recursive: true });
for (const lang of ['en', 'es', 'fr']) {
  for (const theme of ['light', 'dark']) {
    const page = view.render(example(lang), { theme, webFonts: true, still: true, compact: true }).replace('<body>', `<body style="padding:0;background:${theme === 'dark' ? '#0A1F14' : '#FAFAF6'}">`).replace('class="dash"', 'class="dash" style="border:0"');
    const h1 = shoot(page, path.join(OUT, `panel.${lang}.${theme}.png`), 1240);
    const h2 = shoot(loop(lang, theme), path.join(OUT, `loop.${lang}.${theme}.png`), 1200);
    console.log(`${lang} ${theme}: panel ${h1}px, loop ${h2}px`);
  }
}
fs.rmSync(tmp, { recursive: true, force: true });
