# 02 — Guard: no commit ni push tras una misión no verificada

Status: done
Blocked by: 01

Contexto común: `docs/harness-dev/coaching-2026-12-06.md` (chequeo y plan del 2026-12-06).
Antes de leer código, `graphify query "<pregunta>"`. Paridad con Pi según las convenciones del repo. `node scripts/validate.js` verde antes de cada commit (tarda ~3 min); haz commit antes de correr controles negativos que usan `git checkout --`. Commits SIN `Co-Authored-By` ni menciones de IA. Sube versiones de plugin y CHANGELOG según las convenciones del repo.

## Qué hacer
Un hook PreToolUse de harness-guards sobre `git commit` y `git push` en Bash: si la última ejecución de develop-phase
o develop-spec de este repo y rama (los `workflows/wf_*.json` en `~/.claude/projects/<slug>*/` — ojo, los worktrees
tienen slug propio, `<repo>--claude-worktrees-<nombre>`) terminó `not-verified`, bloquea con un mensaje que dice
qué check se saltó y cómo saltarse el guard a propósito (variable de entorno explícita). Nada de red, nada de tokens.

## Criterios de aceptación
- Fixture: con un wf no verificado, el hook bloquea `git push`; con uno verificado, deja pasar.

## Comments

- 2026-12-09: hecho. `unverified-guard` (PreToolUse Bash) en guards 1.7.0. Bloquea commit y push tras una misión NO VERIFICADA de este checkout; se salta con `HARNESS_ALLOW_UNVERIFIED=1`. validate.js 96/100 (4 sin correr: clave de API o private-terms.json). Revisión independiente: aprobada en la tercera vuelta (waves lanzadas por wrapper, reintento en curso, `cd`/`-C`).
