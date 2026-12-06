# 07 — Aprobar permisos desde el móvil con ntfy

Status: ready-for-agent
Blocked by: 02, 04, 05

Contexto común: `docs/harness-dev/coaching-2026-12-06.md` (chequeo y plan del 2026-12-06).
Antes de leer código, `graphify query "<pregunta>"`. Paridad con Pi según las convenciones del repo. `node scripts/validate.js` verde antes de cada commit (tarda ~3 min); haz commit antes de correr controles negativos que usan `git checkout --`. Commits SIN `Co-Authored-By` ni menciones de IA. Sube versiones de plugin y CHANGELOG según las convenciones del repo.

## Qué hacer
Un hook opcional de harness-guards sobre el evento `PermissionRequest` de Claude Code. Antes de escribir código,
verifica en la documentación de hooks de Claude Code que el evento existe y qué JSON recibe y devuelve.

- Cuando Claude Code iba a preguntar un permiso, el hook publica en ntfy un mensaje con la herramienta, el comando
  resumido y el repo, y dos botones de acción (Permitir / Denegar) que publican la respuesta en un segundo canal
  con un id de petición.
- El hook espera la respuesta (10 min por defecto, configurable) leyendo ese canal y devuelve allow o deny. Sin
  respuesta o con cualquier error, no decide y Claude Code pregunta como siempre.
- APAGADO salvo que exista configuración (servidor ntfy, canal, token) en `~/.agents/secrets.env` o en un archivo
  de config fuera de los repos. Nunca un secreto en el repo.
- El canal debe ser aleatorio y con token. Documenta el riesgo: quien conozca el canal aprueba.
- Nunca aprueba solo: sin pulsación humana no hay allow.
- Comprueba si este hook ve las negativas del clasificador del modo automático, y deja la respuesta escrita en
  `docs/harness-dev/permisos-ntfy.md` (irá a la descripción de la PR).
- README de harness-guards: cómo activarlo en 5 pasos. El README raíz nombra el hook en su tabla de hooks.

## Criterios de aceptación
- Fixture con un servidor ntfy simulado; `validate.js` cubre allow, deny, timeout y config ausente.
- Sin configuración, el hook sale sin salida y sin tocar la red.
