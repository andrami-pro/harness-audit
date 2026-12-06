# 04 — catch-up deja el CI en el VPS y la verificación sin saltos

Status: ready-for-agent
Blocked by: 03

Contexto común: `docs/harness-dev/coaching-2026-12-06.md` (chequeo y plan del 2026-12-06).
Antes de leer código, `graphify query "<pregunta>"`. Paridad con Pi según las convenciones del repo. `node scripts/validate.js` verde antes de cada commit (tarda ~3 min); haz commit antes de correr controles negativos que usan `git checkout --`. Commits SIN `Co-Authored-By` ni menciones de IA. Sube versiones de plugin y CHANGELOG según las convenciones del repo.

## Qué hacer
Ampliar `plugins/harness-guards/commands/catch-up.md` (paso 4, CI) y lo que use:
- El CI es un único workflow que llama al mismo `preflight` que la comprobación de fin de turno.
- Si el repo tiene runner propio (`gh api repos/<o>/<r>/actions/runners --jq .total_count` > 0):
  `runs-on: [self-hosted, vps]`; si no, decirle al operador cómo instalarlo
  (`~/.claude/skills/lanzar-vps/install-runner.sh <repo>`, como root, lo hace él).
- CI solo en push a `main` y en PRs. Workflows heredados de un upstream: listarlos y proponer quitarlos.
- El preflight falla (no avisa) si falta una herramienta; las misiones tienen el ajuste de worktree que instala
  dependencias.
- Sube BASELINE (plugins/harness-guards/baseline/VERSION + CHANGELOG) para que los proyectos reciban el aviso.

## Criterios de aceptación
- validate.js comprueba que el texto del comando nombra estas reglas; CHANGELOG del baseline explica qué trae.
