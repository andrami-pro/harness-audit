# 06 — El CI de los 5 repos de producto en el runner del VPS

Status: ready-for-agent
Blocked by: None

Contexto común: `docs/harness-dev/coaching-2026-12-06.md` (chequeo y plan del 2026-12-06).
Antes de leer código, `graphify query "<pregunta>"`. Paridad con Pi según las convenciones del repo. `node scripts/validate.js` verde antes de cada commit (tarda ~3 min); haz commit antes de correr controles negativos que usan `git checkout --`. Commits SIN `Co-Authored-By` ni menciones de IA. Sube versiones de plugin y CHANGELOG según las convenciones del repo.

## Contexto
moncabi, tama-os, mtc-platform, andrami-pro y hermes-andrami-agency ya tienen runner propio en el VPS (etiqueta
`vps`, usuario `gh-runner` sin sudo ni docker), pero su workflow en `main` sigue con `runs-on: ubuntu-latest` y gasta
la cuota gratis compartida. moncabi ya tiene la rama `origin/ci/vps-runner`; la de tama-os solo existió en el
portátil: rehazla desde `origin/main`.

## Qué hacer, en cada repo (clónalo con `gh repo clone andrami-pro/<repo>` fuera de este repo)
- Rama `ci/vps-runner` desde `origin/main` (o la existente, rebasada): `runs-on: [self-hosted, vps]`; CI solo en
  push a `main` y PRs. Push de la rama y PR. NUNCA push ni merge a `main`.
- Espera al run de la PR. Si falla por algo que pide root (apt, docker), escribe en la PR el comando exacto para
  Andrés y no lo esquives.

## Criterios de aceptación
- 5 PRs abiertas, cada una con el enlace a su run en el runner `vps` y su resultado.
