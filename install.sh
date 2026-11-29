#!/bin/sh
# harness-audit installer — copies the skill folder to the directory your
# coding agent reads, then bootstraps the Graphify code graph the loops query
# instead of grepping the repo cold. The plugin path (Claude Code) needs no
# installer for the loops/agents themselves — three plugins, each installs alone:
#   /plugin marketplace add andrami-pro/harness-audit
#   /plugin install harness-audit@harness-audit     # diagnose: the audit skill
#   /plugin install harness-loops@harness-audit     # build: loops, critics, loop-gate
#   /plugin install harness-guards@harness-audit    # protect + observe: guards, dashboard
#
# Usage:
#   ./install.sh --target claude       # project-level  .claude/skills/
#   ./install.sh --target claude-user  # user-level     ~/.claude/skills/
#   ./install.sh --target cursor       # project-level  .cursor/skills/
#   ./install.sh --target kilo         # user-level     ~/.kilo/skills/
#   ./install.sh --target antigravity  # project-level  .agents/skills/
#   ./install.sh --target pi           # project-level  .pi/skills/ + .pi/prompts/ (4) + .pi/agents/ (7) — see NOTE below
#   ./install.sh --target opencode     # project-level  .opencode/{commands,agents}/ — the 5 loop
#                                       # commands + 7 agents, native (OpenCode has Task tool)
#   ./install.sh --target kilo-loops   # project-level  .kilo/{commands,agents}/ — same port,
#                                       # separate from the `kilo` skill-only target above
#
#   --skip-graphify   degraded mode: skip the Graphify check entirely.
#                      The audit still runs but marks the Graphify criterion
#                      FAIL instead of aborting — critics fall back to grep.
#   --yes             non-interactive: answer yes to the Graphify install
#                      prompt without asking (for CI); also auto-confirms a
#                      SOFT model-lineup guardrail (see --lineup below).
#                      Does NOT bypass the --target pi subagent gate below —
#                      that gate is hard, not confirmable (see NOTE on pi).
#   --lineup [path]   resolve scripts/model-lineup.js (D25) for $TARGET and
#                      re-stamp the `model:` frontmatter of commands/*.md and
#                      agents/*.md before copying them alongside the skill.
#                      Without a path: merges ~/.agents/model-lineup.json
#                      (global) with .agents/model-lineup.json (this project,
#                      overrides the global). With a path: uses that file
#                      as-is, no merge — meant for a specific test lineup.
#                      Omitting --lineup entirely leaves today's defaults
#                      intact: no lineup resolution, no frontmatter rewrite.
#   --skip-jev        skip the TypeSafe Jev key prompt. Interactive installs
#                      ask once whether you have a key (stored in
#                      ~/.agents/secrets.env, never in the repo); --yes and
#                      non-TTY shells never ask. No key = Jev stays off and
#                      the loops run exactly as before.
#   --skip-subagent-check   --target pi only. Generate .pi/agents/ even
#                      though the pi-subagents extension isn't detected.
#                      These agents WILL NOT dispatch until it's installed —
#                      this flag exists for testing the port, not for normal
#                      use. See NOTE on pi below.
#
# NOTE on --target pi: Pi's core has no Task tool — per pi.dev, "Pi ships with
# powerful defaults but skips features like sub-agents". All 5 loop commands
# in this repo dispatch subagents, so a Pi port only works through the
# third-party pi-subagents extension (github.com/nicobailon/pi-subagents,
# `pi install npm:pi-subagents`). --target pi checks for it before writing
# anything: found → ports 4 of the 6 commands/*.md to .pi/prompts/ (Pi's own
# prompt-template format, a native discovery location, invoked the same way,
# by typing /orchestrate etc.) and all 7 agents/*.md to .pi/agents/ in the
# pi-subagents schema; missing → fails with the install command, unless
# --skip-subagent-check is passed, in which case it writes the same files
# with a loud warning that they are inert without the extension — nothing
# here dispatches a subagent without it, commands included.
# session-review and dashboard do NOT port: both shell out to
# ${CLAUDE_PLUGIN_ROOT}/scripts/loop-stats.js and read Claude Code's own
# transcripts. See PI_UNPORTABLE_COMMANDS in scripts/port-loops.js.
#
# Project-level targets install into the CURRENT working directory's project.

set -eu

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
AUDIT_DIR="$ROOT_DIR/plugins/harness-audit"
LOOPS_DIR="$ROOT_DIR/plugins/harness-loops"
GUARDS_DIR="$ROOT_DIR/plugins/harness-guards"
SRC_DIR="$AUDIT_DIR/skills/harness-audit"
TARGET=""
SKIP_GRAPHIFY=0
ASSUME_YES=0
SKIP_SUBAGENT_CHECK=0
SKIP_JEV=0
LINEUP_REQUESTED=0
LINEUP_FILE=""

while [ $# -gt 0 ]; do
  case "$1" in
    --target) TARGET="${2:-}"; shift 2 ;;
    --skip-graphify) SKIP_GRAPHIFY=1; shift ;;
    --yes) ASSUME_YES=1; shift ;;
    --skip-subagent-check) SKIP_SUBAGENT_CHECK=1; shift ;;
    --skip-jev) SKIP_JEV=1; shift ;;
    --lineup)
      LINEUP_REQUESTED=1
      shift
      case "${1:-}" in
        ''|--*) ;;
        *) LINEUP_FILE="$1"; shift ;;
      esac
      ;;
    *) echo "error: unknown argument '$1'" >&2; exit 1 ;;
  esac
done

[ -n "$TARGET" ] || { echo "Usage: ./install.sh --target {claude|claude-user|cursor|kilo|antigravity|pi|opencode|kilo-loops} [--skip-graphify] [--yes] [--lineup [path]] [--skip-subagent-check] [--skip-jev]" >&2; exit 1; }
[ -d "$SRC_DIR" ] || { echo "error: $SRC_DIR not found (run from the repo root)" >&2; exit 1; }

case "$TARGET" in
  claude)       DEST=".claude/skills/harness-audit" ;;
  claude-user)  DEST="$HOME/.claude/skills/harness-audit" ;;
  cursor)       DEST=".cursor/skills/harness-audit" ;;
  kilo)         DEST="$HOME/.kilo/skills/harness-audit" ;;
  antigravity)  DEST=".agents/skills/harness-audit" ;;
  pi)           DEST=".pi/skills/harness-audit" ;;
  # loops-only targets: no skill copy here. OpenCode/Kilo already read .claude/skills/ natively
  # (per the PRD's F9 research), and Kilo's skill-only path lives under the `kilo` target above.
  opencode)     DEST="" ;;
  kilo-loops)   DEST="" ;;
  *) echo "error: unknown target '$TARGET' (use claude|claude-user|cursor|kilo|antigravity|pi|opencode|kilo-loops)" >&2; exit 1 ;;
esac

if [ -n "$DEST" ]; then
  mkdir -p "$DEST"
  cp -R "$SRC_DIR"/. "$DEST"/
  # The wrapper template used to ship as develop-phase-wrapper.js: a project linter or typecheck read its
  # __PLACEHOLDERS__ as code and went red (Kandelio's eslint over .pi/, 2026-11-29). It is .js.tpl now; drop the old copy.
  rm -f "$DEST/develop-phase-wrapper.js"

  echo "✓ harness-audit installed at $DEST"
  echo "  Files: $(ls "$DEST" | tr '\n' ' ')"
  case "$TARGET" in
    claude|claude-user) echo "  Invoke with: /harness-audit (or just ask for a harness audit)" ;;
    kilo) echo "  Tip: Kilo can also read ~/.claude/skills — see kilo.jsonc 'skills.paths'." ;;
    *) echo "  The skill follows the open Agent Skills standard (agentskills.io)." ;;
  esac
  echo "  Note: the security hooks only load via the Claude Code plugin install, not via skill copy."
  # The develop-phase wrapper the skill writes into a project calls the global loop by an absolute path.
  # The harness-loops plugin keeps that copy current at every session start; without the plugin, this is it.
  case "$TARGET" in
    claude|claude-user)
      WF_DEST="${HARNESS_WORKFLOWS_DIR:-$HOME/.claude/harness}"
      mkdir -p "$WF_DEST"
      cp "$LOOPS_DIR"/workflows/*.js "$WF_DEST"/
      # routeByJev's seat runs `node ~/.claude/harness/jev.js route`; uiCheck's runs ~/.claude/harness/ui-check.js.
      cp "$LOOPS_DIR"/scripts/jev.js "$LOOPS_DIR"/scripts/ui-check.js "$WF_DEST"/
      echo "✓ global develop-phase loop copied to $WF_DEST — re-run after pulling to update it"
      ;;
  esac
fi

# ── Graphify bootstrap (D21) ──────────────────────────────────────────────
# The critics, scorer, and the audit itself query the Graphify graph instead
# of grepping the repo. Missing it is not fatal — it degrades the audit
# (Graphify criterion FAILs, critics fall back to grep) but never aborts.
echo ""
if [ "$SKIP_GRAPHIFY" -eq 1 ]; then
  echo "⚠ --skip-graphify: running in degraded mode. The audit will mark the"
  echo "  Graphify criterion FAIL and critics will grep the repo cold instead"
  echo "  of querying a graph. Install later with: uv tool install graphifyy"
elif command -v graphify >/dev/null 2>&1; then
  if [ -f "graphify-out/graph.json" ]; then
    echo "✓ Graphify CLI found, graph already exists at graphify-out/graph.json"
  else
    echo "→ Graphify CLI found, no graph yet — bootstrapping (local AST, no network)…"
    graphify extract . --code-only
  fi
else
  DO_INSTALL=0
  if [ "$ASSUME_YES" -eq 1 ]; then
    DO_INSTALL=1
  elif [ -t 0 ]; then
    printf '%s' "Graphify not found. Install now via 'uv tool install graphifyy'? [Y/n] "
    read -r REPLY || REPLY=""
    case "$REPLY" in
      [nN]*) DO_INSTALL=0 ;;
      *) DO_INSTALL=1 ;;
    esac
  else
    # Non-interactive shell without --yes or --skip-graphify: default to install,
    # same as an interactive Enter — this installer never silently skips the check.
    DO_INSTALL=1
  fi

  if [ "$DO_INSTALL" -eq 1 ]; then
    if command -v uv >/dev/null 2>&1; then
      echo "→ uv tool install graphifyy"
      uv tool install graphifyy
    elif command -v pipx >/dev/null 2>&1; then
      echo "→ uv not found, falling back to: pipx install graphifyy"
      pipx install graphifyy
    elif command -v pip >/dev/null 2>&1; then
      echo "→ uv/pipx not found, falling back to: pip install graphifyy"
      pip install graphifyy
    else
      echo "⚠ none of uv/pipx/pip found — cannot install Graphify automatically."
      echo "  Install one of them, then: uv tool install graphifyy"
      echo "  Continuing in degraded mode (Graphify criterion will FAIL)."
    fi
    if command -v graphify >/dev/null 2>&1; then
      echo "→ Graphify installed — bootstrapping the graph (local AST, no network)…"
      graphify extract . --code-only
    fi
  else
    echo "⚠ Skipping Graphify install. Continuing in degraded mode — the audit"
    echo "  will mark the Graphify criterion FAIL and critics will grep the repo"
    echo "  cold. Install later with: uv tool install graphifyy"
  fi
fi

# ── Loop port: OpenCode / Kilo Code / Pi (F9) ───────────────────────────────
# opencode and kilo-loops are a mechanical frontmatter transform (both share one schema — see
# scripts/port-loops.js). pi is gated: its core has no Task tool, so the port only means anything
# with the third-party pi-subagents extension installed — see the NOTE at the top of this file.
case "$TARGET" in
  opencode|kilo-loops|pi)
    echo ""
    PORTER="$ROOT_DIR/scripts/port-loops.js"
    [ -f "$PORTER" ] || { echo "error: $PORTER not found (run from the repo root)" >&2; exit 1; }
    command -v node >/dev/null 2>&1 || { echo "error: --target $TARGET needs Node >= 18 to port commands/agents" >&2; exit 1; }

    if [ "$TARGET" = "pi" ]; then
      PI_SUBAGENTS_FOUND=0
      for f in "$HOME/.pi/agent/settings.json" "$(pwd)/.pi/settings.json"; do
        if [ -f "$f" ] && grep -q "pi-subagents" "$f" 2>/dev/null; then PI_SUBAGENTS_FOUND=1; fi
      done
      # `pi install npm:<pkg>` installs under npm/ — so the package lands in npm/node_modules/<pkg>,
      # not npm/<pkg>. Checking the latter is a check that can never fire.
      [ -d "$HOME/.pi/agent/npm/node_modules/pi-subagents" ] && PI_SUBAGENTS_FOUND=1
      [ -d "$(pwd)/.pi/npm/node_modules/pi-subagents" ] && PI_SUBAGENTS_FOUND=1

      if [ "$PI_SUBAGENTS_FOUND" -eq 0 ]; then
        echo "⚠ pi-subagents extension not found (checked ~/.pi/agent/settings.json,"
        echo "  ./.pi/settings.json, and both npm/ install dirs)."
        echo "  Pi's core has no sub-agent support — per pi.dev: \"Pi ships with powerful"
        echo "  defaults but skips features like sub-agents\". Every loop command in this"
        echo "  repo dispatches subagents (via the ported .pi/prompts/*.md), and all 7 agents"
        echo "  are just their dispatch targets — both would look like a working port and"
        echo "  dispatch nothing without it."
        echo "  Install it, then re-run this command:"
        echo "    pi install npm:pi-subagents"
        echo "  Verify with: pi list   (or: grep pi-subagents ~/.pi/agent/settings.json)"
        if [ "$SKIP_SUBAGENT_CHECK" -eq 1 ]; then
          echo ""
          echo "⚠⚠⚠ --skip-subagent-check: writing .pi/prompts/ and .pi/agents/ ANYWAY. Neither"
          echo "    dispatches until pi-subagents is installed — this port is INERT until then. ⚠⚠⚠"
        else
          echo ""
          # Hard, not confirmable (same shape as D25a): --yes is for SOFT prompts elsewhere in
          # this script, never for shipping files that silently don't do what they look like.
          echo "error: --target pi aborted — no working subagent dispatch without pi-subagents." >&2
          echo "  Re-run with --skip-subagent-check to write the (inert) files anyway." >&2
          exit 1
        fi
      else
        echo "✓ pi-subagents extension found"
      fi
    fi

    node "$PORTER" --target "$TARGET" --root "$ROOT_DIR"

    # No .pi/settings.json is written for --target pi, and that is a decision, not an omission: an
    # earlier draft of this installer merged a `prompts` entry into it and told the user that entry was
    # what made /orchestrate resolve. It is not. `.pi/prompts/*.md` is a NATIVE discovery location
    # (docs/prompt-templates.md), measured: deleting settings.json entirely and re-running
    # `pi --mode rpc` + get_commands still lists every template. The merge was real code doing nothing,
    # sold as the mechanism — so it is gone, along with the invalid-JSON edge case it needed.

    case "$TARGET" in
      opencode|kilo-loops)
        # Every loss below is printed from HARNESS_CAPABILITIES in port-loops.js, which is also what
        # validate.js binds the README's disclosures to. One table, three readers — an install-time
        # warning can no longer drift away from the caveat the README makes.
        echo ""
        node "$PORTER" --capabilities "$TARGET"
        ;;
      pi)
        echo ""
        echo "✓ You got 4 of the 5 loop commands: /orchestrate, /skill-loop, /review-loop and /iterate are now"
        echo "  Pi prompt templates (.pi/prompts/*.md) — type /orchestrate etc. exactly as in Claude"
        echo "  Code. Each instructs the parent Pi session to dispatch the 7 ported agents"
        echo "  (.pi/agents/*.md) via the pi-subagents 'subagent' tool; rounds, stop conditions and"
        echo "  findings aggregation are unchanged from the source command. /session-review is NOT"
        echo "  among them — see the warning printed above."
        echo ""
        echo "⚠ Pi only loads project .pi/ resources AFTER you TRUST the project. Interactive Pi asks"
        echo "  on first start (or run /trust); non-interactive modes (-p, --mode json, --mode rpc)"
        echo "  never ask and skip them unless defaultProjectTrust is 'always' or you pass --approve."
        echo "  Until then these templates and agents are on disk and invisible."
        echo ""
        echo "⚠ This repo's /review-loop SHADOWS the /review-loop that pi-subagents itself ships"
        echo "  (project prompts win over package prompts). If you were using the extension's own"
        echo "  review loop, that name is now this repo's Loop 4. Rename either file to keep both."
        echo ""
        echo "⚠ The manual-only guardrail is preserved by CONSTRUCTION here, not by a matching field:"
        echo "  a prompt template only ever expands when something types /name — nothing exposed to"
        echo "  the model (no builtin tool, no pi-subagents tool) lets it invoke one itself. So"
        echo "  /review-loop and /iterate stay human-fired on Pi, unlike on OpenCode/Kilo Code where"
        echo "  the equivalent field is dropped outright."
        # Same table, same reason as the OpenCode/Kilo branch above: the capability losses are read
        # from port-loops.js, not restated here. The three notes above stay inline because none of them
        # is a loss — trust, shadowing and the preserved veto are facts about how Pi loads things.
        echo ""
        node "$PORTER" --capabilities pi
        ;;
    esac
    ;;
esac

# ── Model line-up (D25/F11) ─────────────────────────────────────────────────
# Resolution happens HERE, at install time — the copies this writes are static, portable
# frontmatter, not a runtime indirection. Without --lineup none of this runs and today's
# defaults (whatever model: each agent already ships with) are untouched.
if [ "$LINEUP_REQUESTED" -eq 1 ]; then
  echo ""
  RESOLVER="$AUDIT_DIR/scripts/model-lineup.js"
  [ -f "$RESOLVER" ] || { echo "error: $RESOLVER not found (run from the repo root)" >&2; exit 1; }
  command -v node >/dev/null 2>&1 || { echo "error: --lineup needs Node >= 18" >&2; exit 1; }

  if [ -n "$LINEUP_FILE" ]; then
    RESOLVE_ARGS="--file $LINEUP_FILE"
  else
    RESOLVE_ARGS="--global $HOME/.agents/model-lineup.json --project $(pwd)/.agents/model-lineup.json"
  fi

  LINEUP_TMP="${TMPDIR:-/tmp}/harness-audit-lineup.$$.json"
  trap 'rm -f "$LINEUP_TMP"' EXIT

  set +e
  # shellcheck disable=SC2086 — RESOLVE_ARGS is a controlled, space-separated flag pair.
  node "$RESOLVER" resolve --target "$TARGET" $RESOLVE_ARGS >"$LINEUP_TMP"
  RESOLVE_STATUS=$?
  set -e

  if [ "$RESOLVE_STATUS" -eq 2 ]; then
    # node already printed the HARD-violation reason to stderr — nothing left to say, and
    # nothing to prompt: D25a has no confirmable path.
    exit 1
  elif [ "$RESOLVE_STATUS" -ne 0 ]; then
    echo "error: model-lineup.js could not resolve the line-up (see above)." >&2
    exit 1
  fi
  echo "✓ model line-up resolved for target '$TARGET'"

  lineup_get() {
    node -e "const d=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')); process.stdout.write(String($1))" "$LINEUP_TMP"
  }

  FALLBACK_COUNT="$(lineup_get 'd.providerFallbacks.length')"
  if [ "$FALLBACK_COUNT" -gt 0 ]; then
    echo "⚠ provider not supported by target '$TARGET' — falling back to the Anthropic default:"
    lineup_get 'd.providerFallbacks.map(f => `  role "${f.role}": provider "${f.provider}" (${f.model}) ignored`).join("\n")+"\n"'
  fi

  UNKNOWN_COUNT="$(lineup_get 'd.unknownModels.length')"
  if [ "$UNKNOWN_COUNT" -gt 0 ]; then
    echo "⚠ unrecognized model id(s), no guardrail data — proceeding: $(lineup_get 'd.unknownModels.join(", ")')"
  fi

  SOFT_COUNT="$(lineup_get 'd.softViolations.length')"
  i=0
  while [ "$i" -lt "$SOFT_COUNT" ]; do
    MSG="$(lineup_get "d.softViolations[$i].message")"
    S_ROLE="$(lineup_get "d.softViolations[$i].role")"
    S_MODEL="$(lineup_get "d.softViolations[$i].model")"
    echo ""
    echo "⚠ SOFT guardrail (D25b, confirmable — per project, never edits validate.js's invariant):"
    echo "  $MSG"
    CONFIRMED=0
    if [ "$ASSUME_YES" -eq 1 ]; then
      CONFIRMED=1
      echo "  --yes: auto-confirmed for this project."
    elif [ -t 0 ]; then
      printf '%s' "  Confirm for THIS project only? [y/N] "
      read -r REPLY || REPLY=""
      case "$REPLY" in
        [yY]*) CONFIRMED=1 ;;
        *) CONFIRMED=0 ;;
      esac
    else
      echo "  error: non-interactive shell without --yes — a SOFT guardrail cannot be confirmed" >&2
      echo "  silently. Re-run with --yes, or interactively, or fix the line-up." >&2
      exit 1
    fi
    if [ "$CONFIRMED" -eq 1 ]; then
      PROJECT_LINEUP_OUT="$(pwd)/.agents/model-lineup.json"
      node "$RESOLVER" record-exception --project "$PROJECT_LINEUP_OUT" --role "$S_ROLE" --model "$S_MODEL" \
        --note "confirmed via install.sh --lineup ($TARGET)" >/dev/null
      echo "  → confirmed, recorded in $PROJECT_LINEUP_OUT (this project only)."
    else
      echo "  error: install cancelled — SOFT guardrail not confirmed for role '$S_ROLE'." >&2
      exit 1
    fi
    i=$((i + 1))
  done

  # ── Re-stamp commands/*.md and agents/*.md, then install them alongside the skill ────
  case "$TARGET" in
    claude)      CMD_DEST=".claude/commands"; AGENT_DEST=".claude/agents" ;;
    claude-user) CMD_DEST="$HOME/.claude/commands"; AGENT_DEST="$HOME/.claude/agents" ;;
    # F9: pi/opencode/kilo-loops already have their own port step above (schema-transformed,
    # commands/ absent for pi) — this section only re-stamps model: on top of it, never re-copies.
    pi)          CMD_DEST=""; AGENT_DEST=".pi/agents" ;;
    opencode)    CMD_DEST=".opencode/commands"; AGENT_DEST=".opencode/agents" ;;
    kilo-loops)  CMD_DEST=".kilo/commands"; AGENT_DEST=".kilo/agents" ;;
    *)           CMD_DEST=""; AGENT_DEST="" ;;
  esac

  if [ -n "$AGENT_DEST" ]; then
    case "$TARGET" in
      pi|opencode|kilo-loops)
        # Re-copying commands/agents/. here would overwrite the F9 port's schema-transformed
        # files with raw Claude Code frontmatter — incompatible with OpenCode/Kilo/pi-subagents.
        [ -d "$AGENT_DEST" ] || { echo "error: $AGENT_DEST missing — the F9 port step must run before --lineup can re-stamp it" >&2; exit 1; }
        ;;
      *)
        mkdir -p "$CMD_DEST" "$AGENT_DEST"
        cp -R "$LOOPS_DIR"/commands/. "$GUARDS_DIR"/commands/. "$CMD_DEST"/
        # Agents are copied one by one, and an existing project file that DIFFERS is kept rather than
        # overwritten. README §domain-critic tells you to customize that seat by dropping a file of the
        # same name into .claude/agents/ — and the `cp -R agents/.` that used to be here deleted it
        # without a word, inside the one command a user runs in order to pin their own models. Measured
        # against a planted fixture, not reasoned about: the custom body was gone after one run.
        KEPT=0
        for a in "$LOOPS_DIR"/agents/*.md; do
          [ -f "$a" ] || continue
          AGENT_FILE="$AGENT_DEST/$(basename "$a")"
          if [ -f "$AGENT_FILE" ] && ! cmp -s "$a" "$AGENT_FILE"; then
            echo "⚠ kept your $(basename "$a") — it differs from the plugin's copy and was NOT overwritten"
            KEPT=$((KEPT + 1))
            continue
          fi
          cp "$a" "$AGENT_FILE"
        done
        [ "$KEPT" -gt 0 ] && echo "  ($KEPT customized agent(s) preserved — diff against $LOOPS_DIR/agents/ to pick up the newer version by hand)"
        # The commands call `node "${CLAUDE_PLUGIN_ROOT:-.claude}/scripts/loop-gate.js"`. That variable
        # is set only inside the Claude Code plugin runtime, so a copied-commands install falls back to
        # `.claude/scripts` — and until this copy existed, that path held nothing: /orchestrate and
        # /review-loop ran ungated in exactly the install mode you choose in order to pin your own
        # models. Copying the scripts beside the commands is what removes that trade-off.
        SCRIPT_DEST="$(dirname "$CMD_DEST")/scripts"
        mkdir -p "$SCRIPT_DEST"
        # Every plugin's top-level scripts, flattened: the shared modules (model-lineup.js,
        # skill-inventory.js) ship identical in each plugin that needs them, so the copies agree.
        for s in "$AUDIT_DIR"/scripts/*.js "$LOOPS_DIR"/scripts/*.js "$GUARDS_DIR"/scripts/*.js; do [ -f "$s" ] && cp "$s" "$SCRIPT_DEST"/; done
        echo "✓ scripts/ copied to $SCRIPT_DEST — the loop gate resolves without the plugin runtime"
        if [ "$TARGET" = "claude-user" ]; then
          echo "⚠ user-level install: the commands fall back to the PROJECT's ./.claude/scripts, not to"
          echo "  $SCRIPT_DEST. Per project, either install the plugin or re-run this with --target claude."
        fi
        ;;
    esac

    # Static role→file convention (not a frontmatter field): the four critics share one role,
    # the scorer is its own, skill-improver plays the editor/implementer role for Loop 2.
    # process-optimizer is intentionally absent — its model is pinned to sonnet (D8) and the
    # line-up never touches it. commands/*.md carry no model: field at all (they run in the
    # session's own model by design), so only agents/ is stamped.
    # The role→file map covers the PROJECT's own agents too, not just the plugin's. It did not, and
    # implementer.md and reviewer.md — the two roles the entire D25a independence rule is about — were
    # the two files this loop skipped: a line-up could resolve clean while the only agents it actually
    # governs kept whatever model they shipped with. process-optimizer.md stays out on purpose (D8
    # pins it to sonnet; the line-up never touches it).
    STAMPED=0
    NO_FRONTMATTER=0
    for f in "$AGENT_DEST"/*.md; do
      [ -f "$f" ] || continue
      case "$(basename "$f")" in
        correctness-critic.md|domain-critic.md|safety-critic.md|style-critic.md) ROLE=critic ;;
        scorer.md) ROLE=scorer ;;
        skill-improver.md|implementer.md) ROLE=implementer ;;
        reviewer.md) ROLE=reviewer ;;
        orchestrator.md) ROLE=orchestrator ;;
        architect.md) ROLE=architect ;;
        preflight.md) ROLE=preflight ;;
        judge.md) ROLE=judge ;;
        explainer.md) ROLE=explainer ;;
        scout.md) ROLE=scout ;;
        analyst.md) ROLE=architect ;;
        *) ROLE="" ;;
      esac
      [ -n "$ROLE" ] || continue
      STAMP="$(lineup_get "(d.resolved['$ROLE'] && d.resolved['$ROLE'].stamp) || ''")"
      [ -n "$STAMP" ] || continue
      # No frontmatter at all is not a stamping problem, it is a REGISTRATION problem: Claude Code
      # keys subagents on the `---` block's name/description, so a file without one is not an agent
      # with a missing model — it is a file the harness never loads. Stamping it would write a model:
      # line into prose and leave the agent just as absent. Found in the wild, in a repo whose
      # implementer and reviewer had both been silently inert.
      if [ "$(head -n 1 "$f")" != "---" ]; then
        echo "⚠ $(basename "$f") has NO frontmatter — Claude Code does not register it as a subagent at all."
        echo "  Nothing to stamp. Add a --- block with name: and description: before it can run."
        NO_FRONTMATTER=$((NO_FRONTMATTER + 1))
        continue
      fi
      if grep -q '^model:' "$f"; then
        sed -i "s#^model:.*#model: $STAMP#" "$f"
      else
        # An agent with no model: line inherits whatever model expanded it — which for implementer and
        # reviewer means both become the session's model, and "independent review" turns into one
        # model reviewing itself. The line-up has an opinion; write it in.
        awk -v m="model: $STAMP" '
          NR == 1 && $0 == "---" { print; infm = 1; next }
          infm && $0 == "---"    { print m; print; infm = 0; next }
          { print }
        ' "$f" > "$f.tmp" && mv "$f.tmp" "$f"
      fi
      STAMPED=$((STAMPED + 1))
    done
    [ "$NO_FRONTMATTER" -gt 0 ] && echo "⚠ $NO_FRONTMATTER agent file(s) above are inert until they get a frontmatter block."
    if [ -n "$CMD_DEST" ]; then
      echo "✓ commands/ + agents/ installed at $CMD_DEST and $AGENT_DEST — $STAMPED agent(s) re-stamped for target '$TARGET'"
    else
      echo "✓ agents/ installed at $AGENT_DEST — $STAMPED agent(s) re-stamped for target '$TARGET' (no commands/ port for this target)"
    fi
  else
    echo "⚠ --lineup: no commands/agents install path for target '$TARGET' yet (that target gets loops via"
    echo "  the Claude Code plugin marketplace instead) — the skill copy above is unaffected."
  fi
fi

# ── TypeSafe Jev (optional) ─────────────────────────────────────────────────────────────────────
# One question, only on a TTY, only when no key is stored yet. The key is global (one machine, every
# project) and lives in ~/.agents/secrets.env — never in this repo, never in the target project.
# Without a key every Jev path is a no-op and nothing leaves the machine. --yes never answers this
# for you: consenting to send prompts and findings to a third party is not a CI default.
if [ "$SKIP_JEV" -eq 0 ] && [ "$ASSUME_YES" -eq 0 ] && [ -t 0 ] && command -v node >/dev/null 2>&1; then
  if ! node "$LOOPS_DIR/scripts/jev-setup.js" --status >/dev/null 2>&1; then
    echo ""
    echo "TypeSafe Jev (optional): a fast classifier that dedupes panel findings between rounds and"
    echo "suggests a skill/model tier per prompt. Sends finding text and prompt text to api.typesafe.ai"
    echo "(US-hosted, EU SCCs in their DPA, no training on inputs). plugins/harness-loops/README.md §Jev has the details."
    node "$LOOPS_DIR/scripts/jev-setup.js" || true
  fi
fi
