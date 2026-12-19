# claude-min — a lighter session with an independent reviewer

`plugins/harness-guards/bin/claude-min` starts the unmodified `claude` on the same sign-in with a short prompt, four tools (Bash, Read, Edit,
Write), no skills, MCP servers or plugins, and these guards plus the Stop gate put back. The project's CLAUDE.md or
AGENTS.md is passed in. Any `claude` flag works.

```bash
claude-min                                   # an interactive session, light
claude-min --review -p "implement ticket 05"  # work, an independent review, one round of fixes
claude-min --review-only "what the change was for"  # only the review, on the change in the working tree
```

`--review` runs three steps: the work; a reviewer in a fresh context (the line-up's `defaults.reviewer`, or
`--review-model`) that runs the check, verifies each criterion and breaks the code in a temporary copy to see whether
the tests notice; then, when it ends `VERDICT: FIX`, the first session resumes for one round of fixes. `--output-format
json` reports each step's cost. `--review-only` exits 0 on `VERDICT: CLEAN` and 3 on `VERDICT: FIX`; the
`/review-only` command (harness-guards) calls it from a normal session, phone included, and only reports. Measured on six scrap-ui tickets (2026-12-17/18): 88-89 against
the blind judge, about $2.90 per small ticket and $5.50 per large one.

For a ticket folder, `plugins/harness-loops/scripts/develop-spec-min.js` runs the same waves as develop-spec with
`claude-min --review` doing each ticket ([docs/loops.md](loops.md)). Evidence for the figures above: the A/B runs of
2026-12-17 and 2026-12-18, three blind-judged arms per ticket.
