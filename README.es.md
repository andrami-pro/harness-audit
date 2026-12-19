<h1 align="center">harness-audit</h1>

<p align="center"><b>El arnés alrededor de tus agentes de código: un revisor que no escribió el código, una puerta que decide por código de salida y un panel semanal que dice si todo eso sirve.</b></p>

<p align="center">
  <img src="https://img.shields.io/badge/Claude%20Code-3%20plugins-047857" alt="Claude Code, tres plugins">
  <img src="https://img.shields.io/badge/Pi-bucles%20%2B%20oleadas-047857" alt="Pi: bucles y oleadas">
  <img src="https://img.shields.io/badge/panel-local%20%C2%B7%20cero%20tokens-14201a" alt="Panel: local, cero tokens">
  <a href="LICENSE"><img src="https://img.shields.io/badge/licencia-MIT-blue" alt="Licencia MIT"></a>
</p>

<p align="center"><a href="README.md">English</a> · <a href="README.fr.md">Français</a> · <b>Español</b> · <a href="#instalar">Instalar</a> · <a href="docs/loops.md">Bucles</a> · <a href="WHITEPAPER.md">Whitepaper</a></p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/img/panel.es.dark.png">
    <img src="docs/img/panel.es.light.png" alt="El panel semanal del arnés: tickets entregados, fallos que atrapó el portero, misiones verdes en CI, coste por ticket verificado, misiones por semana, por qué se bloquean los tickets y tres cosas que cambiar esta semana" width="900">
  </picture>
</p>
<p align="center"><sub>El panel, dibujado con datos de ejemplo. El tuyo se construye con los transcripts que ya están en tu máquina y nunca sale de ella.</sub></p>

## El problema

Le pides una funcionalidad a tu agente. La construye mal. Se disculpa, la rehace, y ahora algo que funcionaba está roto. La sesión de mañana no recuerda nada. Es un problema de retroalimentación, no del modelo:

| Lo que tu agente tiene hoy | Lo que le da este arnés |
|---|---|
| Revisa su propio trabajo | Un revisor de **otra familia de modelos**, que ve el diff y la rúbrica, nunca el razonamiento del implementador |
| «Suficientemente bueno» es una sensación | Una rúbrica donde cada fila es un comando: código 0, o no está hecho |
| Nada dice «para» | Cinco rondas como máximo, luego decide la persona |
| Una funcionalidad cada vez, vigilada | Una carpeta de tickets, trabajada **en oleadas**, cada ticket en su propio worktree de git |
| Ni idea de si sirve | Un **panel semanal**: qué atrapó la puerta, cuánto costó cada ticket, qué cambiar en tu forma de trabajar |

## Cómo pasa un ticket por el bucle

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/img/loop.es.dark.png">
    <img src="docs/img/loop.es.light.png" alt="develop-phase: explorador, analista, implementador, dos revisores de otra familia de modelos, preflight, commit; un rechazo o la puerta en rojo devuelven el ticket al implementador, cinco rondas como máximo" width="900">
  </picture>
</p>

Una corrida que los revisores aprueban pero cuyo preflight se saltó una prueba termina **NO VERIFICADA** y no hace commit, y `unverified-guard` impide hacer ese commit a mano. Cada bucle, su condición de parada y la corrida que lo respalda: [docs/loops.md](docs/loops.md) (en inglés).

**Un camino más ligero.** `claude-min` arranca Claude Code con un prompt corto, cuatro herramientas y las guardias. `--review` añade un revisor en un contexto limpio y una ronda de correcciones, `--review-only` corre solo ese revisor sobre el cambio de tu árbol, y `develop-spec-min.js` trabaja con él una carpeta de tickets en oleadas, sin el motor de Workflows: [docs/claude-min.md](docs/claude-min.md) (en inglés).

## El panel semanal

`harness-panel` lee los transcripts de Claude Code, el registro de la puerta y el de CI en tu máquina, y escribe una página. Cuenta, no gasta tokens y no hace ninguna petición de red. Una vez por semana `weekly-review` la regenera y te invita a abrirla.

- **¿Me ayuda el arnés?** Tickets entregados y bloqueados, fallos que la puerta atrapó antes de terminar el turno, misiones cuyo commit pasó el CI y coste por ticket verificado, cada uno con su tendencia de 8 semanas.
- **¿Dónde se atasca?** Por qué se bloquean los tickets (fontanería del arnés o revisión real), qué tan paralelas son tus oleadas y tu cuota semanal frente a la semana.
- **¿Qué deberías cambiar?** Tarjetas con la regla o el comando para pegar: un prompt que repites, un skill que corriges una y otra vez, un hábito que te cuesta turnos. Con `"coach": true`, un agente las escribe una vez por semana a partir de tus sesiones.

`harness-panel --lang es --open`. Detalles en [plugins/harness-guards/README.md](plugins/harness-guards/README.md) (en inglés).

## ¿Qué plugin necesito?

| Plugin | Para qué |
|---|---|
| `harness-audit` | Audita un repo según cuatro pilares, escribe una **rúbrica ejecutable** (cada fila, un comando) y un plan adaptado al stack; las herramientas del reparto de modelos |
| `harness-loops` | Los seis bucles, los agentes críticos y el puntuador, `develop-phase` para una funcionalidad, `develop-spec` para una carpeta de tickets, el enrutador de misiones de Pi |
| `harness-guards` | Guardias en cada sesión, la puerta del proyecto, el lector de CI, la telemetría, `harness-panel`, `/session-review` |

## Los seis bucles

| Tu situación | Bucle | Comando | Para cuando |
|---|---|---|---|
| «Cada commit verificado, sin vigilar» | 1 · Sin estado | smoke tests + `wip-green` | tests en verde |
| «Mis skills deben mejorar cada semana, con pruebas» | 2 · Aprendizaje | `/skill-loop <skill>` | ganancia A/B ≤ +1 durante 2 rondas (máx. 4) |
| «Cuatro revisores especialistas sobre este borrador o PR» | 3 · Revisión multiagente | `/orchestrate <rutas>` | ningún bloqueo o fallo mayor nuevo (máx. 3) |
| «Auditoría a fondo de toda la app» | 4 · Verificación | `/review-loop` · `develop-phase` por funcionalidad | nota ≥ 90 y 0 bloqueos (máx. 5) |
| «Mejorar el *proceso* que construye el producto» | 5 · Mejora del flujo | `/iterate <tarea>` | nota ≥ 90 y el optimizador sin ideas (máx. 5) |
| «Mejorar cómo *yo* dirijo al agente» | 6 · Operador | `/session-review` | una pasada; repetir cada semana |

Cada fila tiene al menos una corrida registrada. Oleadas, informes, evaluaciones y dónde corre hoy: [docs/overview.md](docs/overview.md) (en inglés).

## Instalar

### Plugins de Claude Code

```
/plugin marketplace add andrami-pro/harness-audit
/plugin install harness-audit@harness-audit     # diagnosticar
/plugin install harness-loops@harness-audit     # construir
/plugin install harness-guards@harness-audit    # proteger y observar
```

`harness-guards` instala seis guardias que corren en cada sesión:

| Hook | Qué bloquea |
|---|---|
| `destructive-guard` | `rm -rf` contra la raíz o el home, `git checkout --force`, la limpieza forzada de archivos sin seguimiento, `git reset --hard origin/*`, escrituras en dispositivos de bloque |
| `secret-scan` | Escribir archivos con patrones de credenciales (`sk-…`, `ghp_…`, `AKIA…`, claves privadas PEM, tokens de Slack) |
| `secret-file-guard` | Cualquier llamada a una herramienta que nombre un archivo declarado secreto en `~/.claude/secret-files` o en `.claude/secret-files` del proyecto |
| `block-no-verify` | `git commit/push --no-verify`: la puerta de pre-commit no se puede saltar en silencio |
| `unverified-guard` | `git commit` y `git push` cuando la última corrida de develop-phase o develop-spec de este checkout terminó NO VERIFICADA; `HARNESS_ALLOW_UNVERIFIED=1` delante del comando lo hace a propósito |
| `repeat-tool-guard` | Nada, solo avisa. Tras 3, 5 y 8 llamadas idénticas seguidas recuerda al modelo releer el último resultado y cambiar de enfoque; un prompt humano reinicia la cuenta |

Diez hooks más (siete con `harness-guards`, tres con `harness-loops`). Solo `project-gate` puede retener un turno; el resto no bloquea nada:

| Hook | Evento | Qué hace |
|---|---|---|
| `loop-telemetry` | `SubagentStop`, `Stop` | Añade una línea por cada límite de agente para `/dashboard-harness`. Archivo local, nunca se envía |
| `weekly-review` | `SessionStart` | Una vez por semana regenera la página local de `harness-panel` y te invita a abrirla. No llama a ningún modelo salvo con `"coach": true` en `~/.claude/harness-weekly.json`; `"enabled": false` lo silencia |
| `quota-watch` | `SessionStart` | **Callado salvo que indiques una foto de tu cuota** (`quotaFile`). Avisa cuando la cuota semanal va por delante de la semana y propone el modo economía; no cambia nada por sí mismo |
| `project-gate` | `Stop` | Ejecuta la puerta del proyecto (`.claude/verify.sh`, si no el script `preflight`) cuando el árbol cambió. En rojo devuelve al agente, una vez por respuesta, solo donde la puerta estuvo en verde antes |
| `baseline-check` | `SessionStart` | Avisa cuando la base del arnés del proyecto está atrasada y ofrece `/harness-guards:catch-up` |
| `ci-watch` | `SessionStart`, `PostToolUse` | Lee `gh run list` de `main` del repo de `origin` y dice una línea cuando está en rojo; registra cada corrida en `~/.claude/ci-log.ndjson`. Sin `gh`, no dice nada |
| `git-sync` | `SessionStart`, `SessionEnd` | **Inactivo hasta `git-sync install`.** Desde entonces tu trabajo sin subir va a una rama `backup/<host>/<rama>` en GitHub al cerrar cada sesión, cada 15 minutos y al apagar, sin tocar tu rama; los secretos y los repos públicos quedan fuera. Al abrir una sesión nombra las ramas `claude/*` que dejó una sesión en la nube; `/harness-guards:integrate` trae una: [docs/git-sync.md](docs/git-sync.md) (en inglés) |
| `prompt-router` | `UserPromptSubmit` | **Apagado sin clave de TypeSafe.** Sugiere qué skill y qué nivel de subagente encajan con el prompt, en una línea. Envía los primeros 1500 caracteres del prompt |
| `jev-nudge` | `SessionStart` | Sin clave, avisa una vez al día de que Jev está apagado. Con clave, callado |
| `sync-workflows` | `SessionStart` | Mantiene una copia del bucle global `develop-phase` en `~/.claude/harness/` y en `.claude/harness/` (ignorado por git) de cada proyecto con wrapper |

`/harness-guards:catch-up` también configura el despliegue: `.claude/deploy.sh`, que el CI ejecuta tras la puerta y solo en push a `main`, esté el proyecto en Cloudflare, Vercel, Netlify, Fly o un servidor tuyo: [docs/deploy.md](docs/deploy.md) (en inglés).

### Pi: todos los bucles, las oleadas y el enrutado de misiones

```bash
pi install npm:pi-subagents
./install.sh --target pi           # prompts de los bucles y críticos en el .pi/ del proyecto
./install.sh --target pi --lineup  # lo mismo, con el modelo de cada agente fijado desde tu reparto
cp plugins/harness-loops/pi/jev-router.ts ~/.pi/agent/extensions/
```

El enrutador de misiones propone un camino y un modelo para cada tarea; nada cambia hasta que lo apruebas.

### Otros agentes (solo skills)

```bash
./install.sh --target claude | claude-user | cursor | kilo | antigravity
./install.sh --target opencode | kilo-loops   # los bucles, portados
```

Lo que pierde cada port está en [docs/compatibility.md](docs/compatibility.md). Las guardias y el panel son solo para Claude Code.

## Qué está medido y qué no

- **A/B de revisores:** sonnet y fable como revisores atraparon 24 de 24 bugs en 15 diffs etiquetados, sin ninguna falsa alarma. Los diffs son cortos; una diferencia quizá solo aparezca en cambios grandes.
- **Verificador contra autocrítica:** el andamio está publicado ([benchmarks/](benchmarks/README.md)); el 62 % → 89 % que tanto se cita sigue siendo orientativo hasta que exista una corrida con K ≥ 30.
- **claude-min frente al bucle completo:** en seis tickets de un proyecto, un juez ciego le dio 88-89 a `claude-min --review`, frente a 82 de develop-phase en tickets pequeños y 76 de Claude sin arnés en los grandes. Unos 2,90 $ por ticket pequeño y 5,50 $ por uno grande, donde Claude sin arnés costó 3,00 $. Seis tickets son una señal, no un benchmark.
- **El panel** dice qué hizo el arnés y cómo trabajaste. No compara contra una sesión sin arnés.

## Para leer más

[docs/whats-new.md](docs/whats-new.md) · [docs/loops.md](docs/loops.md) · [docs/claude-min.md](docs/claude-min.md) · [docs/overview.md](docs/overview.md) · [WHITEPAPER.md](WHITEPAPER.md) · artículos en [español](https://andrami.pro/blog/auditoria-de-arnes-ia) y [francés](https://andrami.pro/fr/blog/audit-harnais-ia)

Issues y PR bienvenidos, sobre todo una corrida independiente del benchmark del verificador. Las imágenes del README se regeneran con `node scripts/readme-figures.js`.
Por **Andrés Ramírez · andrami**, https://andrami.pro · [Licencia MIT](LICENSE).
