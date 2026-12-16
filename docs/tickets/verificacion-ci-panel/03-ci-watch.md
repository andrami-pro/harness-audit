# 03 — Lector de CI: el resultado de GitHub vuelve a la sesión

Status: done
Blocked by: None

Contexto común: `docs/harness-dev/coaching-2026-12-06.md` (chequeo y plan del 2026-12-06).
Antes de leer código, `graphify query "<pregunta>"`. Paridad con Pi según las convenciones del repo. `node scripts/validate.js` verde antes de cada commit (tarda ~3 min); haz commit antes de correr controles negativos que usan `git checkout --`. Commits SIN `Co-Authored-By` ni menciones de IA. Sube versiones de plugin y CHANGELOG según las convenciones del repo.

## Contexto
Nada del arnés lee el CI después de un push. En forks, `gh` sin `-R` apunta al upstream (elsa-agents).

## Qué hacer
- Script en `plugins/harness-guards/scripts/` (p. ej. `ci-watch.js`): saca `owner/repo` del remoto `origin`
  (nunca de `gh repo set-default`), llama a `gh run list -R owner/repo --branch main` y añade
  `{ts, repo, branch, sha, workflow, conclusion, minutes}` a `~/.claude/ci-log.ndjson`.
- Hook SessionStart: si el último run de `main` del repo está en rojo, una línea «CI rojo en main: <workflow> en
  <sha>, desde <fecha>». Si `gh` no está o falla, silencio; nunca bloquea.
- Tras un `git push` (PostToolUse), apunta el sha para comprobarlo en la siguiente sesión.

## Criterios de aceptación
- Fixture con salida de `gh` grabada; validate.js cubre verde, rojo y gh ausente.

## Comments

- 2026-12-09: hecho. `ci-watch` (SessionStart + PostToolUse) en guards 1.6.0; veredicto por workflow, una fila por resultado (las re-ejecuciones cuentan); validate.js 95/99 (4 sin correr: clave de API o private-terms.json). Revisión independiente: aprobada tras corregir 2 fallos.
