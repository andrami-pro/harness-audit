# 05 — Panel: misiones, CI y coste por ticket

Status: ready-for-agent
Blocked by: 03

Contexto común: `docs/harness-dev/coaching-2026-12-06.md` (chequeo y plan del 2026-12-06).
Antes de leer código, `graphify query "<pregunta>"`. Paridad con Pi según las convenciones del repo. `node scripts/validate.js` verde antes de cada commit (tarda ~3 min); haz commit antes de correr controles negativos que usan `git checkout --`. Commits SIN `Co-Authored-By` ni menciones de IA. Sube versiones de plugin y CHANGELOG según las convenciones del repo.

## Qué hacer
1. `plugins/harness-guards/scripts/loop-stats.js` `PRICE_PER_MTOK` (línea ~28): añadir, USD por MTok
   entrada/salida (lectura de caché): claude-opus-5-5 4/20 (0,20); claude-fable-5-2 8/40 (0,20);
   claude-sonnet-5-5 2/10 (0,10); claude-haiku-5-5 0,10/0,50 (0,01). Escritura de caché 1,25× la entrada (5 min) y
   2× (1 h), como ya hace el script.
2. loop-stats y harness-panel leen también los slugs de worktree (`<slug>--claude-worktrees-*`) y los
   `workflows/wf_*.json` (status, durationMs, totalTokens, agentCount, result.approved, result.preflightPassed,
   iterations).
3. harness-panel (`--lang es`) gana tres bloques para TODOS los proyectos:
   - Misiones: aprobadas / verificadas / verdes en CI (cruzando con `~/.claude/ci-log.ndjson` del ticket 03).
   - CI por repo: días con main en rojo y minutos; si `gh api "/users/<u>/settings/billing/usage?year=&month="`
     responde, minutos gastados de la cuota gratis (2.000/mes) y lo facturado.
   - Coste por ticket entregado en verde.
   La cifra de arriba: «% de misiones aprobadas cuyo commit pasó el CI». Cero tokens. Mismo estilo de la página.
4. Fixtures y validate.js.

## Criterios de aceptación
- Sobre los datos reales de esta máquina (VPS: los que haya), `loop-stats` no muestra «n/a» para estos modelos y el
  panel enseña los tres bloques. Captura o salida en la PR.
