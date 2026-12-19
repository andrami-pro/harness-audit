<h1 align="center">harness-audit</h1>

<p align="center"><b>Le harnais autour de vos agents de code : un relecteur qui n'a pas écrit le code, une porte qui décide au code de sortie, et un tableau de bord hebdomadaire qui dit si tout cela sert.</b></p>

<p align="center">
  <img src="https://img.shields.io/badge/Claude%20Code-3%20plugins-047857" alt="Claude Code, trois plugins">
  <img src="https://img.shields.io/badge/Pi-boucles%20%2B%20vagues-047857" alt="Pi : boucles et vagues">
  <img src="https://img.shields.io/badge/tableau-local%20%C2%B7%20z%C3%A9ro%20token-14201a" alt="Tableau de bord : local, zéro token">
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-MIT-blue" alt="Licence MIT"></a>
</p>

<p align="center"><a href="README.md">English</a> · <b>Français</b> · <a href="README.es.md">Español</a> · <a href="#installer">Installer</a> · <a href="docs/loops.md">Boucles</a> · <a href="WHITEPAPER.md">Livre blanc</a></p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/img/panel.fr.dark.png">
    <img src="docs/img/panel.fr.light.png" alt="Le tableau de bord hebdomadaire du harnais : tickets livrés, échecs arrêtés par la porte, missions vertes en CI, coût par ticket vérifié, missions par semaine, pourquoi des tickets se bloquent, et trois choses à changer cette semaine" width="900">
  </picture>
</p>
<p align="center"><sub>Le tableau de bord, dessiné à partir de données d'exemple. Le vôtre est construit à partir des transcriptions déjà présentes sur votre machine, et n'en sort jamais.</sub></p>

## Le problème

Vous demandez une fonctionnalité à votre agent. Il la construit de travers. Il s'excuse, recommence, et maintenant quelque chose qui marchait est cassé. La session de demain ne se souvient de rien. C'est un problème de retour d'information, pas de modèle :

| Ce que votre agent a aujourd'hui | Ce que ce harnais lui donne |
|---|---|
| Il relit son propre travail | Un relecteur d'**une autre famille de modèles**, qui voit le diff et la grille, jamais le raisonnement de l'implémenteur |
| « Assez bien » est une impression | Une grille où chaque ligne est une commande : code 0, ou pas fini |
| Rien ne dit « stop » | Cinq tours au plus, puis l'humain décide |
| Une fonctionnalité à la fois, sous surveillance | Un dossier de tickets, traité **par vagues**, chaque ticket dans son propre worktree git |
| Aucune idée de ce que ça apporte | Un **tableau de bord hebdomadaire** : ce que la porte a arrêté, le coût de chaque ticket, ce qu'il faut changer dans votre façon de travailler |

## Comment un ticket traverse la boucle

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/img/loop.fr.dark.png">
    <img src="docs/img/loop.fr.light.png" alt="develop-phase : éclaireur, analyste, implémenteur, deux relecteurs d'une autre famille de modèles, preflight, commit ; un rejet ou une porte rouge renvoie le ticket à l'implémenteur, cinq tours au plus" width="900">
  </picture>
</p>

Un passage que les relecteurs approuvent mais dont le preflight a sauté une vérification se termine **NO VERIFICADA** et ne commite rien, et `unverified-guard` refuse de commiter ce travail à la main. Chaque boucle, sa condition d'arrêt et le passage qui l'appuie : [docs/loops.md](docs/loops.md) (en anglais).

**Un chemin plus léger.** `claude-min` lance Claude Code avec un prompt court, quatre outils et les gardes. `--review` ajoute un relecteur dans un contexte neuf et un tour de corrections, `--review-only` lance ce relecteur seul sur le changement de votre arbre, et `develop-spec-min.js` traite avec lui un dossier de tickets en vagues, sans le moteur de Workflows : [docs/claude-min.md](docs/claude-min.md) (en anglais).

## Le tableau de bord hebdomadaire

`harness-panel` lit les transcriptions de Claude Code, le journal de la porte et celui de la CI sur votre machine, et écrit une page. Il compte, ne coûte aucun token et ne fait aucune requête réseau. Une fois par semaine, `weekly-review` la régénère et vous invite à l'ouvrir.

- **Le harnais m'aide-t-il ?** Tickets livrés et bloqués, échecs arrêtés par la porte avant la fin du tour, missions dont le commit a passé la CI, coût par ticket vérifié, chacun avec sa tendance sur 8 semaines.
- **Où ça coince ?** Pourquoi des tickets se bloquent (plomberie du harnais ou vraie relecture), à quel point vos vagues sont parallèles, votre quota hebdomadaire face à la semaine.
- **Que changer ?** Des cartes avec la règle ou la commande à coller : un prompt que vous retapez, un skill que vous corrigez sans cesse, une habitude qui vous coûte des tours. Avec `"coach": true`, un agent les écrit une fois par semaine à partir de vos sessions.

`harness-panel --lang fr --open`. Détails dans [plugins/harness-guards/README.md](plugins/harness-guards/README.md) (en anglais).

## De quel plugin ai-je besoin ?

| Plugin | Rôle |
|---|---|
| `harness-audit` | Audite un dépôt selon quatre piliers, écrit une **grille exécutable** (chaque ligne, une commande) et un plan adapté à la stack ; les outils de répartition des modèles |
| `harness-loops` | Les six boucles, les agents critiques et le noteur, `develop-phase` pour une fonctionnalité, `develop-spec` pour un dossier de tickets, le routeur de missions de Pi |
| `harness-guards` | Les gardes à chaque session, la porte du projet, la lecture de la CI, la télémétrie, `harness-panel`, `/session-review` |

## Les six boucles

| Votre situation | Boucle | Commande | S'arrête quand |
|---|---|---|---|
| « Chaque commit vérifié, sans surveiller » | 1 · Sans état | smoke tests + `wip-green` | tests au vert |
| « Mes skills doivent progresser chaque semaine, preuves à l'appui » | 2 · Apprentissage | `/skill-loop <skill>` | gain A/B ≤ +1 pendant 2 tours (max. 4) |
| « Quatre relecteurs spécialisés sur ce brouillon ou cette PR » | 3 · Relecture multi-agents | `/orchestrate <chemins>` | aucun nouveau bloquant ou majeur (max. 3) |
| « Audit complet de toute l'application » | 4 · Vérification | `/review-loop` · `develop-phase` par fonctionnalité | note ≥ 90 et 0 bloquant (max. 5) |
| « Améliorer le *processus* qui construit le produit » | 5 · Amélioration du flux | `/iterate <tâche>` | note ≥ 90 et plus d'idée pour l'optimiseur (max. 5) |
| « Améliorer la façon dont *je* pilote l'agent » | 6 · Opérateur | `/session-review` | un seul passage ; à relancer chaque semaine |

Chaque ligne s'appuie sur au moins un passage enregistré. Vagues, rapports, évaluations et où ça tourne aujourd'hui : [docs/overview.md](docs/overview.md) (en anglais).

## Installer

### Plugins Claude Code

```
/plugin marketplace add andrami-pro/harness-audit
/plugin install harness-audit@harness-audit     # diagnostiquer
/plugin install harness-loops@harness-audit     # construire
/plugin install harness-guards@harness-audit    # protéger et observer
```

`harness-guards` installe six gardes qui tournent à chaque session :

| Hook | Ce qu'il bloque |
|---|---|
| `destructive-guard` | `rm -rf` sur la racine ou le home, `git checkout --force`, le nettoyage forcé des fichiers non suivis, `git reset --hard origin/*`, écritures sur des périphériques bloc |
| `secret-scan` | Écrire des fichiers contenant des motifs d'identifiants (`sk-…`, `ghp_…`, `AKIA…`, clés privées PEM, jetons Slack) |
| `secret-file-guard` | Tout appel d'outil qui nomme un fichier déclaré secret dans `~/.claude/secret-files` ou dans `.claude/secret-files` du projet |
| `block-no-verify` | `git commit/push --no-verify` : la porte de pre-commit ne peut pas être contournée en silence |
| `unverified-guard` | `git commit` et `git push` quand le dernier passage de develop-phase ou develop-spec de ce checkout s'est terminé NO VERIFICADA ; `HARNESS_ALLOW_UNVERIFIED=1` devant la commande le fait exprès |
| `repeat-tool-guard` | Rien, il prévient seulement. Après 3, 5 et 8 appels identiques à la suite, il rappelle au modèle de relire le dernier résultat et de changer d'approche ; un prompt humain remet le compte à zéro |

Dix autres hooks (sept avec `harness-guards`, trois avec `harness-loops`). Seul `project-gate` peut retenir un tour ; les autres ne bloquent rien :

| Hook | Événement | Ce qu'il fait |
|---|---|---|
| `loop-telemetry` | `SubagentStop`, `Stop` | Ajoute une ligne par frontière d'agent pour `/dashboard-harness`. Fichier local, jamais envoyé |
| `weekly-review` | `SessionStart` | Une fois par semaine, régénère la page locale de `harness-panel` et vous invite à l'ouvrir. N'appelle aucun modèle sauf avec `"coach": true` dans `~/.claude/harness-weekly.json` ; `"enabled": false` le fait taire |
| `quota-watch` | `SessionStart` | **Silencieux tant que vous n'indiquez pas un relevé de quota** (`quotaFile`). Prévient quand le quota hebdomadaire est en avance sur la semaine et propose le mode économie ; ne change rien lui-même |
| `project-gate` | `Stop` | Lance la porte du projet (`.claude/verify.sh`, sinon le script `preflight`) quand l'arbre a changé. Au rouge, renvoie l'agent, une fois par réponse, seulement là où la porte a déjà été verte |
| `baseline-check` | `SessionStart` | Prévient quand la base du harnais du projet est en retard et propose `/harness-guards:catch-up` |
| `ci-watch` | `SessionStart`, `PostToolUse` | Lit `gh run list` de `main` du dépôt `origin` et dit une ligne quand elle est rouge ; consigne chaque passage dans `~/.claude/ci-log.ndjson`. Sans `gh`, rien |
| `git-sync` | `SessionStart`, `SessionEnd` | **Inactif avant `git-sync install`.** Ensuite votre travail non poussé part sur une branche `backup/<hôte>/<branche>` sur GitHub à la fin de chaque session, toutes les 15 minutes et à l'arrêt, sans toucher votre branche ; les secrets et les dépôts publics restent dehors. À l'ouverture d'une session il nomme les branches `claude/*` laissées par une session dans le cloud ; `/harness-guards:integrate` en intègre une : [docs/git-sync.md](docs/git-sync.md) (en anglais) |
| `prompt-router` | `UserPromptSubmit` | **Éteint sans clé TypeSafe.** Suggère le skill et le niveau de sous-agent qui conviennent au prompt, en une ligne. Envoie les 1500 premiers caractères du prompt |
| `jev-nudge` | `SessionStart` | Sans clé, rappelle une fois par jour que Jev est éteint. Avec clé, silencieux |
| `sync-workflows` | `SessionStart` | Garde une copie de la boucle globale `develop-phase` dans `~/.claude/harness/` et dans `.claude/harness/` (ignoré par git) de chaque projet qui a un wrapper |

`/harness-guards:catch-up` configure aussi le déploiement : `.claude/deploy.sh`, lancé par la CI après la porte et seulement sur un push vers `main`, que le projet soit sur Cloudflare, Vercel, Netlify, Fly ou un serveur à vous : [docs/deploy.md](docs/deploy.md) (en anglais).

### Pi : toutes les boucles, les vagues et le routage des missions

```bash
pi install npm:pi-subagents
./install.sh --target pi           # prompts des boucles et critiques dans le .pi/ du projet
./install.sh --target pi --lineup  # pareil, avec le modèle de chaque agent fixé depuis votre répartition
cp plugins/harness-loops/pi/jev-router.ts ~/.pi/agent/extensions/
```

Le routeur de missions propose un chemin et un modèle pour chaque tâche ; rien ne change sans votre accord.

### Autres agents (skills seulement)

```bash
./install.sh --target claude | claude-user | cursor | kilo | antigravity
./install.sh --target opencode | kilo-loops   # les boucles, portées
```

Ce que perd chaque portage est listé dans [docs/compatibility.md](docs/compatibility.md). Les gardes et le tableau de bord sont réservés à Claude Code.

## Ce qui est mesuré, et ce qui ne l'est pas

- **A/B des relecteurs :** sonnet et fable en relecteurs ont trouvé 24 bugs sur 24 dans 15 diffs étiquetés, sans fausse alerte. Les diffs sont courts ; une différence n'apparaîtra peut-être que sur de gros changements.
- **Vérificateur contre autocritique :** l'échafaudage est publié ([benchmarks/](benchmarks/README.md)) ; le 62 % → 89 % souvent cité reste indicatif tant qu'un passage à K ≥ 30 n'existe pas.
- **claude-min face à la boucle complète :** sur six tickets d'un projet, un juge à l'aveugle a donné 88-89 à `claude-min --review`, contre 82 pour develop-phase sur les petits tickets et 76 pour Claude sans harnais sur les grands. Environ 2,90 $ par petit ticket et 5,50 $ par grand, là où Claude sans harnais a coûté 3,00 $. Six tickets sont un signal, pas un benchmark.
- **Le tableau de bord** dit ce que le harnais a fait et comment vous avez travaillé. Il ne compare pas avec une session sans harnais.

## Pour aller plus loin

[docs/whats-new.md](docs/whats-new.md) · [docs/loops.md](docs/loops.md) · [docs/claude-min.md](docs/claude-min.md) · [docs/overview.md](docs/overview.md) · [WHITEPAPER.md](WHITEPAPER.md) · articles en [espagnol](https://andrami.pro/blog/auditoria-de-arnes-ia) et en [français](https://andrami.pro/fr/blog/audit-harnais-ia)

Issues et PR bienvenues, surtout un passage indépendant du benchmark du vérificateur. Les images du README se régénèrent avec `node scripts/readme-figures.js`.
Par **Andrés Ramírez · andrami**, https://andrami.pro · [Licence MIT](LICENSE).
