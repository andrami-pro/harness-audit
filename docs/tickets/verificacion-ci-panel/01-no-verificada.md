# 01 — develop-phase: aprobado sin verificar no es aprobado

Status: done
Blocked by: None

Contexto común: `docs/harness-dev/coaching-2026-12-06.md` (chequeo y plan del 2026-12-06).
Antes de leer código, `graphify query "<pregunta>"`. Paridad con Pi según las convenciones del repo. `node scripts/validate.js` verde antes de cada commit (tarda ~3 min); haz commit antes de correr controles negativos que usan `git checkout --`. Commits SIN `Co-Authored-By` ni menciones de IA. Sube versiones de plugin y CHANGELOG según las convenciones del repo.

## Contexto
`plugins/harness-loops/workflows/develop-phase.js` (líneas ~540–640) ya no hace commit cuando el preflight tiene
checks saltados y devuelve `continue`, pero el resultado sigue diciendo `approved: true` y el resumen
«Code and spec reviews approved… preflight NOT VERIFIED (2 skipped)». La conversación principal leyó «approved» e
hizo el commit y el push igual (4 de 4 veces en elsa-agents).

## Qué hacer
- Cuando `approved && !preflightPassed`: estado explícito `not-verified` en el resultado y en el handoff. La primera
  línea del resumen empieza con «NO VERIFICADA —» y nombra los checks saltados. La palabra «approved» no aparece sola.
- Igual en develop-spec: un ticket no verificado no se fusiona ni se marca done.
- Fixture y aserción en validate.js.

## Criterios de aceptación
- validate.js cubre el caso aprobado + saltado → `not-verified`, sin commit ni merge.

## Comments

- 2026-12-09: hecho. `verification: not-verified` y resumen «NO VERIFICADA —» en develop-phase, develop-spec y Pi (loops 1.12.1); validate.js 94/98 (4 sin correr: necesitan clave de API o private-terms.json).
