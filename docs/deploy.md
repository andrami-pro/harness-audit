# Deploy on push to main, whatever the host

Every project deploys the same way: **`.claude/deploy.sh` holds the one way it deploys, and CI runs it after the gate,
on push to `main` only.** Cloudflare, Vercel, Netlify, Fly or a server of yours only changes what is inside the script
and which secrets CI needs. `/harness-guards:catch-up` (baseline 2026.12.19, step 5) proposes both; it never pushes
them, never reads a secret and never deploys to try.

```bash
node ~/.claude/harness-baseline/deploy-detect.js            # what the files say: target, command, secrets, hazards
node ~/.claude/harness-baseline/deploy-detect.js --json
```

## Why one rule

- **A red gate never deploys.** A native integration deploys whatever reaches `main`, green or not.
- **Only `main` deploys.** `backup/*` branches from [git-sync](git-sync.md) and `claude/*` branches from cloud sessions
  are pushed often; none of them may build or deploy anything.
- **Deploying from anywhere is merging into `main`**, from your computer, a cloud session or the GitHub app.
- **It costs no Actions minutes**: the job runs on the VPS runner, like the gate.

## The job

In the CI workflow of catch-up step 4, next to the gate job:

```yaml
  deploy:
    needs: gate
    if: github.event_name == 'push' && github.ref == 'refs/heads/main'
    runs-on: [self-hosted, vps]
    concurrency:                                   # block form: ${{ }} breaks a one-line { } mapping
      group: deploy-${{ github.repository }}
      cancel-in-progress: false
    steps:
      - uses: actions/checkout@v4
      - run: pnpm install --frozen-lockfile        # the project's own install
      - run: bash .claude/deploy.sh
        env:
          CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}
          CLOUDFLARE_ACCOUNT_ID: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
```

The operator adds each secret with `gh secret set NAME -R owner/repo`, which prompts for the value.

## What goes in `.claude/deploy.sh`

| Host | Found by | Script | Secrets |
|---|---|---|---|
| Cloudflare Workers | `wrangler.toml` / `wrangler.json[c]` | `pnpm exec wrangler deploy` (after the build, when the project has one) | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` |
| Cloudflare Pages | `pages_build_output_dir` in the wrangler file | `pnpm exec wrangler pages deploy` | same |
| Vercel | `vercel.json`, `.vercel/project.json` | `vercel pull --yes --environment=production`, `vercel build --prod`, `vercel deploy --prebuilt --prod`, each with `--token "$VERCEL_TOKEN"` | `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` |
| Netlify | `netlify.toml` | `netlify deploy --prod` | `NETLIFY_AUTH_TOKEN`, `NETLIFY_SITE_ID` |
| Fly | `fly.toml` | `flyctl deploy --remote-only` | `FLY_API_TOKEN` |
| A server of yours (the VPS, a client's server) | `compose.yaml`, `docker-compose.yml`, `Dockerfile` | the project's own steps on that server, such as `docker compose up -d --build --remove-orphans` | none when the server has its own runner |
| Anything | a `deploy` script in `package.json` | that script: it is the project's own word and wins | what it needs |

**A server deploys itself.** Install a self-hosted runner on the target server, labelled after it, and give the job
`runs-on: [self-hosted, <label>]`: the deploy runs there, and no SSH key goes into GitHub. When that is not possible,
the job SSHes from the VPS with a key the operator saves as `DEPLOY_SSH_KEY` and the host as a variable.

## One deploy path

A native integration (Vercel Git, Cloudflare Workers Builds, Netlify) and a CI deploy job deploy twice. The operator
keeps one:

- **CI job** (recommended): disconnect the native integration, or set it to build nothing.
- **Native**: no deploy job; the integration must not build `backup/*` or `claude/*`. Vercel:
  `"git": { "deploymentEnabled": { "backup/**": false, "claude/**": false } }` in `vercel.json`. Workers Builds:
  production branch `main`, non-production branch builds off. Cloudflare Pages: preview deployments set to none. Netlify: branch deploys limited to `main`. A native
  integration deploys a red `main` too.

## Hazards deploy-detect names

- A workflow whose `push` trigger runs on any branch: no `branches:` filter, `branches: ['**']`, `on: push`,
  `on: [push, …]` or a block list `- push`, or a `branches-ignore:` that leaves out `backup/**` or `claude/**`. It runs
  on every backup push. A tag-only push is fine.
- A `vercel.json` that does not stop previews of both `backup/**` and `claude/**`.
- A Cloudflare or Netlify project: the dashboard setting that stops branch builds, which no file shows.
- Workflows that already deploy: a second path would deploy twice.
