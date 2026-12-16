// panel-view — the page harness-panel writes, from a view model it hands over: figures, weekly series, the postcards.
// The README pictures are rendered by the same code from example data (scripts/readme-figures.js), so the picture on
// GitHub and the page on the operator's machine cannot drift apart.
// No network: inline SVG, no font file unless the caller asks for web fonts, and no xmlns attribute either.

'use strict';

function words(LANG, NOW) {
const BASE = {
  en: {
    cards: 'Postcards from your own work', cardsSub: (n, days, s) => `${n === 1 ? 'One thing' : `${n} things`} worth changing in how you work with agents. Read from ${s} sessions, last ${days} days.`, cardsNone: (s) => `Nothing to change this time: ${s} sessions read, and no habit passed its threshold.`, window: (n) => `Last ${n} days.`, copy: 'Copy', copied: 'Copied',
    repeat: (g) => [`You typed the same request ${g.count} times`, `In ${g.sessions} different sessions, about ${g.words} words each time.`, 'turn it into a skill, so one word does the job.'], repeatHint: 'Rebuild the panel with --with-prompts to read which one.',
    pushed: (x) => [`The skill ${x.skill} needs another look`, `${x.back} of its ${x.uses} uses were followed by a correction, or by you asking for a simpler answer.`, 'run it blind against no skill and keep the better version.'],
    many: { go: (a, b) => [`${a}% of your prompts only say "go on"`, `That is ${b} prompts. The agent stops to ask more often than you want.`, 'give it one rule about when it may go on alone.', 'Inside a task I already approved, go on without asking at each step. Stop only before something irreversible, something that leaves this machine, or a change of scope.'],
      fix: (a, b) => [`You corrected the agent in ${a} of ${b} sessions`, 'The same correction, typed twice, is a rule nobody wrote down.', 'let the session review find the ones that repeat.', '/session-review'],
      status: (a) => [`You asked "how is it going?" ${a} times`, 'The agent goes quiet and you have to go and look.', 'ask for the state before you need it.', 'When you stop mid-task, end with three lines: done, pending, next step. Say whether you are still working or waiting for me.'],
      model: (a) => [`You switched models by hand ${a} times`, 'Each switch is a decision you already took before.', 'write down which model does which job, once.', '/harness-audit:harness-audit'] },
    title: 'Is my harness helping me?', updated: (s) => `Updated ${new Date(NOW).toISOString().slice(0, 10)} · ${s} sessions`,
    delivered: 'Tickets delivered', deliveredSub: (l, b) => `of ${l + b} worked. ${b} were blocked.`, noRuns: 'No waves run in this window.',
    caught: 'Failures the gate caught', caughtSub: (f, s) => `${f} fixed before the turn ended. Logged since ${s}.`, noGate: 'The gate log is empty: it starts counting on the next red gate.',
    perWave: 'Tickets per wave', perWaveSub: (one, all) => `${one} of ${all} waves hold a single ticket.`, noPlans: 'No waves plan in this window.',
    cont: 'Prompts that only say "go on"', contSub: (a, b) => `${a} of ${b} prompts.`,
    coach: 'What I noticed in how you work', coachBy: (p, a) => `Coach notes from your sessions${p ? `, ${p}` : ''}. Written ${a === 0 ? 'today' : `${a} day${a === 1 ? '' : 's'} ago`}.`, coachStale: 'These notes are more than a week old.', applied: 'Applied', followUp: 'What happened to last week\'s notes', action: 'Change:', kinds: { rule: 'Rule to paste', command: 'Command', habit: 'Habit' },
    proposal: 'This week', decide: 'It runs only if you say so.',
    why: 'Why tickets get blocked', whySub: (f, w) => `${f} of ${f + w} blocks are harness plumbing, not code quality.`, noBlocks: 'No blocked ticket in this window.',
    cause: { preflight: 'Checks red in the worktree', setup: 'Config or setup', review: 'The reviewer rejected the code', dead: 'The implementer died midway', conflict: 'Merge conflict', ticket: 'Ticket impossible as written' },
    legendF: 'Harness friction', legendW: 'The harness doing its job',
    waves: 'How parallel your waves are', wavesSub: (w, p, b, t) => `${w} waves in ${p} plans. ${b} of ${t} tickets wait on another.`, width: ['1 ticket', '2 at once', '3 at once', '4 or more'],
    how: 'How you work', corr: 'Sessions where you corrected the agent', status: 'Times you asked "how is it going?"', model: 'Model switches by hand', simpler: 'Asked for a simpler explanation', sess: 'sessions',
    use: 'What you actually use', noSkills: 'No skill was invoked in this window.', unused: (n) => `${n} harness commands with no use: `, allUsed: 'Every harness command was used at least once.',
    gate: 'The gate, by project', quota: 'Weekly quota', quotaSub: (q) => `${q.used}% used with ${q.elapsed}% of the week gone. ${q.daysLeft} days left.`, quotaOk: 'On pace.', quotaHot: (n) => `${n} points ahead of the week: consider economy mode.`,
    foot: 'Counted from local transcripts and the gate log. Nothing here compares against a session without the harness.',
    head: 'Approved missions whose commit passed CI', headSub: (g, c, a) => `${g} of ${c} checked in CI · ${a} approved in all.`, headNone: (a) => `No CI result logged yet for the ${a} approved missions: ci-watch starts the count.`,
    missions: 'Missions', missionsSub: (t) => `${t} tickets worked by a loop, worktrees included.`, mApproved: 'Approved by the loop', mVerified: 'Approved with every check run', mGreen: 'Green in CI', mNoCi: 'no CI data',
    ciTitle: 'CI by repository', ciNone: 'No CI run logged in this window: ci-watch fills this block.', ciRow: (r) => `${r.redDays} day(s) with main red · ${r.minutes} min`,
    billing: (b) => `This month: ${b.minutes} of ${b.free} free Actions minutes${b.billed ? `, $${b.billed} billed` : ''}.`,
    costTitle: 'Cost per ticket', costSub: (s, r) => `$${s} spent on tickets. ${r}% of it went into second and later rounds.`, perApproved: 'Per approved ticket', perVerified: 'Per verified ticket', perGreen: 'Per ticket green in CI', byProject: 'By project', unpriced: (n) => `${n} ticket(s) ran a model with no list price: the cost is a floor.`,
  },
  es: {
    cards: 'Postales de tu propio trabajo', cardsSub: (n, days, s) => `${n === 1 ? 'Una cosa que conviene' : `${n} cosas que conviene`} cambiar en tu forma de trabajar con agentes. Leídas en ${s} sesiones, últimos ${days} días.`, cardsNone: (s) => `Nada que cambiar esta vez: ${s} sesiones leídas y ningún hábito pasó su umbral.`, window: (n) => `Últimos ${n} días.`, copy: 'Copiar', copied: 'Copiado',
    repeat: (g) => [`Escribiste la misma petición ${g.count} veces`, `En ${g.sessions} sesiones distintas, unas ${g.words} palabras cada vez.`, 'conviértela en un skill y bastará una palabra.'], repeatHint: 'Genera el panel con --with-prompts para leer cuál es.',
    pushed: (x) => [`El skill ${x.skill} pide una revisión`, `Tras ${x.back} de sus ${x.uses} usos corregiste al agente o le pediste algo más simple.`, 'compáralo a ciegas contra no usarlo y quédate con la mejor versión.'],
    many: { go: (a, b) => [`El ${a} % de tus prompts solo dice «sigue»`, `Son ${b} prompts. El agente se para a preguntar más de lo que quieres.`, 'dale una regla sobre cuándo puede seguir solo.', 'Dentro de una tarea que ya aprobé, sigue sin pedir confirmación en cada paso. Para solo ante algo irreversible, que salga de esta máquina o que cambie el alcance.'],
      fix: (a, b) => [`Corregiste al agente en ${a} de ${b} sesiones`, 'La misma corrección escrita dos veces es una regla que nadie apuntó.', 'deja que la revisión de sesiones encuentre las que se repiten.', '/session-review'],
      status: (a) => [`Preguntaste «¿cómo vamos?» ${a} veces`, 'El agente se queda callado y te toca ir a mirar.', 'pide el estado antes de necesitarlo.', 'Cuando pares a mitad de algo, termina con tres líneas: hecho, pendiente, siguiente paso. Di si sigues trabajando o esperas algo mío.'],
      model: (a) => [`Cambiaste de modelo a mano ${a} veces`, 'Cada cambio es una decisión que ya habías tomado antes.', 'escribe una sola vez qué modelo hace cada papel.', '/harness-audit:harness-audit'] },
    title: '¿Me está ayudando mi arnés?', updated: (s) => `Actualizado ${new Date(NOW).toISOString().slice(0, 10)} · ${s} sesiones`,
    delivered: 'Tickets entregados', deliveredSub: (l, b) => `de ${l + b} trabajados. ${b} quedaron bloqueados.`, noRuns: 'Ninguna corrida de oleadas en este periodo.',
    caught: 'Fallos que atrapó el portero', caughtSub: (f, s) => `${f} arreglados antes de terminar el turno. Registro desde ${s}.`, noGate: 'El registro del portero está vacío: empieza a contar en el próximo fallo.',
    perWave: 'Tickets por oleada', perWaveSub: (one, all) => `${one} de ${all} oleadas llevan un solo ticket.`, noPlans: 'Ningún plan de oleadas en este periodo.',
    cont: 'Prompts solo para «seguir»', contSub: (a, b) => `${a} de ${b} prompts.`,
    coach: 'Lo que noté en tu forma de trabajar', coachBy: (p, a) => `Notas del coach sobre tus sesiones${p ? `, ${p}` : ''}. Escritas ${a === 0 ? 'hoy' : `hace ${a} día${a === 1 ? '' : 's'}`}.`, coachStale: 'Estas notas tienen más de una semana.', applied: 'Aplicada', followUp: 'Qué pasó con las notas anteriores', action: 'Cambia esto:', kinds: { rule: 'Regla para pegar', command: 'Comando', habit: 'Hábito' },
    proposal: 'Propuesta de la semana', decide: 'Solo se lanza si tú dices que sí.',
    why: 'Por qué se bloquean los tickets', whySub: (f, w) => `${f} de ${f + w} bloqueos son fontanería del arnés, no calidad del código.`, noBlocks: 'Ningún ticket bloqueado en este periodo.',
    cause: { preflight: 'Pruebas en rojo dentro del worktree', setup: 'Configuración o preparación', review: 'El revisor rechazó el código', dead: 'El implementador murió a medias', conflict: 'Conflicto al fusionar', ticket: 'Ticket imposible tal como estaba escrito' },
    legendF: 'Fricción del arnés', legendW: 'El arnés haciendo su trabajo',
    waves: 'Qué tan paralelas son tus oleadas', wavesSub: (w, p, b, t) => `${w} oleadas en ${p} planes. ${b} de ${t} tickets esperan a otro.`, width: ['1 ticket', '2 a la vez', '3 a la vez', '4 o más'],
    how: 'Cómo trabajas', corr: 'Sesiones donde corregiste al agente', status: 'Veces que preguntaste «¿cómo vamos?»', model: 'Cambios de modelo a mano', simpler: 'Pediste una explicación más simple', sess: 'sesiones',
    use: 'Lo que de verdad usas', noSkills: 'Ningún skill invocado en este periodo.', unused: (n) => `${n} comandos del arnés sin uso: `, allUsed: 'Todos los comandos del arnés se usaron al menos una vez.',
    gate: 'El portero, por proyecto', quota: 'Cuota semanal', quotaSub: (q) => `${q.used} % usado con el ${q.elapsed} % de la semana transcurrido. Quedan ${String(q.daysLeft).replace('.', ',')} días.`, quotaOk: 'Vas a ritmo.', quotaHot: (n) => `${n} puntos por delante de la semana: considera el modo economía.`,
    foot: 'Contado desde los transcripts locales y el registro del portero. Nada aquí compara contra una sesión sin arnés.',
    head: 'Misiones aprobadas cuyo commit pasó el CI', headSub: (g, c, a) => `${g} de ${c} comprobadas en CI · ${a} aprobadas en total.`, headNone: (a) => `Aún no hay resultado de CI para las ${a} misiones aprobadas: ci-watch empieza a contarlo.`,
    missions: 'Misiones', missionsSub: (t) => `${t} tickets trabajados por un bucle, worktrees incluidos.`, mApproved: 'Aprobadas por el bucle', mVerified: 'Aprobadas con todas las pruebas ejecutadas', mGreen: 'Verdes en CI', mNoCi: 'sin datos de CI',
    ciTitle: 'CI por repositorio', ciNone: 'Ninguna ejecución de CI registrada en este periodo: ci-watch llena este bloque.', ciRow: (r) => `${r.redDays} día(s) con main en rojo · ${r.minutes} min`,
    billing: (b) => `Este mes: ${b.minutes} de ${b.free} minutos gratis de Actions${b.billed ? `, ${String(b.billed).replace('.', ',')} $ facturados` : ''}.`,
    costTitle: 'Coste por ticket', costSub: (s, r) => `${s} $ gastados en tickets. El ${r} % se fue en segundas rondas y siguientes.`, perApproved: 'Por ticket aprobado', perVerified: 'Por ticket verificado', perGreen: 'Por ticket verde en CI', byProject: 'Por proyecto', unpriced: (n) => `${n} ticket(s) usaron un modelo sin precio de lista: el coste es un mínimo.`,
  },
  fr: {
    cards: 'Cartes postales de votre travail', cardsSub: (n, days, s) => `${n === 1 ? 'Une chose' : `${n} choses`} à changer dans votre façon de travailler avec les agents. Lu dans ${s} sessions, ${days} derniers jours.`, cardsNone: (s) => `Rien à changer cette fois : ${s} sessions lues, aucune habitude n'a passé son seuil.`, window: (n) => `${n} derniers jours.`, copy: 'Copier', copied: 'Copié',
    repeat: (g) => [`Vous avez tapé la même demande ${g.count} fois`, `Dans ${g.sessions} sessions différentes, environ ${g.words} mots à chaque fois.`, 'faites-en un skill : un mot suffira.'], repeatHint: 'Régénérez la page avec --with-prompts pour lire laquelle.',
    pushed: (x) => [`Le skill ${x.skill} est à revoir`, `Après ${x.back} de ses ${x.uses} utilisations, vous avez corrigé l'agent ou demandé plus simple.`, 'comparez-le à l\'aveugle avec et sans, et gardez la meilleure version.'],
    many: { go: (a, b) => [`${a} % de vos prompts disent seulement « continue »`, `Soit ${b} prompts. L'agent s'arrête pour demander plus souvent que vous ne le voulez.`, 'donnez-lui une règle qui dit quand il peut continuer seul.', 'Dans une tâche que j\'ai déjà approuvée, continue sans demander à chaque étape. Arrête-toi seulement avant une action irréversible, qui sort de cette machine ou qui change le périmètre.'],
      fix: (a, b) => [`Vous avez corrigé l'agent dans ${a} sessions sur ${b}`, 'La même correction tapée deux fois est une règle que personne n\'a écrite.', 'laissez la revue de sessions trouver celles qui reviennent.', '/session-review'],
      status: (a) => [`Vous avez demandé « on en est où ? » ${a} fois`, 'L\'agent se tait et c\'est à vous d\'aller voir.', 'demandez l\'état avant d\'en avoir besoin.', 'Quand tu t\'arrêtes au milieu d\'une tâche, termine par trois lignes : fait, en attente, prochaine étape. Dis si tu travailles encore ou si tu attends quelque chose de moi.'],
      model: (a) => [`Vous avez changé de modèle à la main ${a} fois`, 'Chaque changement est une décision que vous aviez déjà prise.', 'écrivez une seule fois quel modèle fait quel travail.', '/harness-audit:harness-audit'] },
    title: 'Mon harnais m\'aide-t-il ?', updated: (s) => `Mis à jour le ${new Date(NOW).toISOString().slice(0, 10)} · ${s} sessions`,
    delivered: 'Tickets livrés', deliveredSub: (l, b) => `sur ${l + b} travaillés. ${b} bloqués.`, noRuns: 'Aucune exécution par vagues sur la période.',
    caught: 'Échecs arrêtés par la porte', caughtSub: (f, s) => `${f} corrigés avant la fin du tour. Journal depuis le ${s}.`, noGate: 'Le journal de la porte est vide : il commence à compter au prochain échec.',
    perWave: 'Tickets par vague', perWaveSub: (one, all) => `${one} vagues sur ${all} ne portent qu'un ticket.`, noPlans: 'Aucun plan de vagues sur la période.',
    cont: 'Prompts qui disent seulement « continue »', contSub: (a, b) => `${a} prompts sur ${b}.`,
    coach: 'Ce que j\'ai remarqué dans votre façon de travailler', coachBy: (p, a) => `Notes du coach tirées de vos sessions${p ? `, ${p}` : ''}. Écrites ${a === 0 ? 'aujourd\'hui' : `il y a ${a} jour${a === 1 ? '' : 's'}`}.`, coachStale: 'Ces notes ont plus d\'une semaine.', applied: 'Appliquée', followUp: 'Ce que sont devenues les notes précédentes', action: 'À changer :', kinds: { rule: 'Règle à coller', command: 'Commande', habit: 'Habitude' },
    proposal: 'La proposition de la semaine', decide: 'Rien ne se lance sans votre accord.',
    why: 'Pourquoi des tickets se bloquent', whySub: (f, w) => `${f} blocages sur ${f + w} viennent de la plomberie du harnais, pas de la qualité du code.`, noBlocks: 'Aucun ticket bloqué sur la période.',
    cause: { preflight: 'Vérifications rouges dans le worktree', setup: 'Configuration ou préparation', review: 'Le relecteur a rejeté le code', dead: 'L\'implémenteur s\'est arrêté en route', conflict: 'Conflit de fusion', ticket: 'Ticket impossible tel qu\'écrit' },
    legendF: 'Friction du harnais', legendW: 'Le harnais fait son travail',
    waves: 'Vos vagues sont-elles parallèles ?', wavesSub: (w, p, b, t) => `${w} vagues dans ${p} plans. ${b} tickets sur ${t} en attendent un autre.`, width: ['1 ticket', '2 à la fois', '3 à la fois', '4 ou plus'],
    how: 'Votre façon de travailler', corr: 'Sessions où vous avez corrigé l\'agent', status: 'Fois où vous avez demandé « on en est où ? »', model: 'Changements de modèle à la main', simpler: 'Explication plus simple demandée', sess: 'sessions',
    use: 'Ce que vous utilisez vraiment', noSkills: 'Aucun skill invoqué sur la période.', unused: (n) => `${n} commandes du harnais jamais utilisées : `, allUsed: 'Chaque commande du harnais a servi au moins une fois.',
    gate: 'La porte, par projet', quota: 'Quota hebdomadaire', quotaSub: (q) => `${q.used} % utilisés, ${q.elapsed} % de la semaine écoulée. Il reste ${String(q.daysLeft).replace('.', ',')} jours.`, quotaOk: 'Vous êtes dans le rythme.', quotaHot: (n) => `${n} points d'avance sur la semaine : pensez au mode économie.`,
    foot: 'Compté à partir des transcriptions locales et du journal de la porte. Rien ici ne compare avec une session sans harnais.',
    head: 'Missions approuvées dont le commit a passé la CI', headSub: (g, c, a) => `${g} sur ${c} vérifiées en CI · ${a} approuvées en tout.`, headNone: (a) => `Pas encore de résultat de CI pour les ${a} missions approuvées : ci-watch commence le compte.`,
    missions: 'Missions', missionsSub: (t) => `${t} tickets travaillés par une boucle, worktrees compris.`, mApproved: 'Approuvées par la boucle', mVerified: 'Approuvées, toutes vérifications faites', mGreen: 'Vertes en CI', mNoCi: 'pas de données CI',
    ciTitle: 'CI par dépôt', ciNone: 'Aucune exécution de CI dans le journal sur la période : ci-watch remplit ce bloc.', ciRow: (r) => `${r.redDays} j. de main rouge · ${r.minutes} min`,
    billing: (b) => `Ce mois-ci : ${b.minutes} minutes Actions gratuites sur ${b.free}${b.billed ? `, ${String(b.billed).replace('.', ',')} $ facturés` : ''}.`,
    costTitle: 'Coût par ticket', costSub: (s, r) => `${s} $ dépensés en tickets, dont ${r} % en deuxième tour ou plus.`, perApproved: 'Par ticket approuvé', perVerified: 'Par ticket vérifié', perGreen: 'Par ticket vert en CI', byProject: 'Par projet', unpriced: (n) => `${n} ticket(s) sur un modèle sans prix public : le coût est un minimum.`,
  },
};
  const EXTRA = {
    en: { eyebrow: (n) => `harness-audit · last ${n} days`, costKpi: 'Cost per verified ticket', costKpiSub: (r) => `${r}% went into second and later rounds.`,
      weekly: 'Missions per week', weeklySub: 'Tickets a loop worked: approved, or sent back to the human.', wkApproved: 'Approved', wkOther: 'Not approved', wk: 'W', noWeekly: 'No loop worked a ticket in this window.',
      blocks: 'blocks', change: 'What to change this week', changeCount: (n, m) => `${n} of ${m}`, prompt: 'Repeated prompt', skill: 'Skill to improve', repeatCount: (g) => `${g.count} times in ${g.sessions} sessions`, pushedCount: (x) => `${x.back} corrections in ${x.uses} uses`, sample: 'Example data', ebLoops: 'Loops', ebBlocks: 'Blocks', ebWaves: 'Parallelism', ebUse: 'Usage', ebCost: 'Cost' },
    es: { eyebrow: (n) => `harness-audit · últimos ${n} días`, costKpi: 'Coste por ticket verificado', costKpiSub: (r) => `El ${r} % se fue en segundas rondas y siguientes.`,
      weekly: 'Misiones por semana', weeklySub: 'Tickets que trabajó un bucle: aprobados, o devueltos a la persona.', wkApproved: 'Aprobadas', wkOther: 'No aprobadas', wk: 'S', noWeekly: 'Ningún bucle trabajó un ticket en este periodo.',
      blocks: 'bloqueos', change: 'Qué cambiar esta semana', changeCount: (n, m) => `${n} de ${m}`, prompt: 'Prompt repetido', skill: 'Skill por mejorar', repeatCount: (g) => `${g.count} veces en ${g.sessions} sesiones`, pushedCount: (x) => `${x.back} correcciones en ${x.uses} usos`, sample: 'Datos de ejemplo', ebLoops: 'Bucles', ebBlocks: 'Bloqueos', ebWaves: 'Paralelismo', ebUse: 'Uso', ebCost: 'Coste' },
    fr: { eyebrow: (n) => `harness-audit · ${n} derniers jours`, costKpi: 'Coût par ticket vérifié', costKpiSub: (r) => `${r} % en deuxième tour ou plus.`,
      weekly: 'Missions par semaine', weeklySub: 'Tickets travaillés par une boucle : approuvés, ou rendus à l\'humain.', wkApproved: 'Approuvées', wkOther: 'Non approuvées', wk: 'S', noWeekly: 'Aucune boucle n\'a travaillé de ticket sur la période.',
      blocks: 'blocages', change: 'À changer cette semaine', changeCount: (n, m) => `${n} sur ${m}`, prompt: 'Prompt répété', skill: 'Skill à améliorer', repeatCount: (g) => `${g.count} fois dans ${g.sessions} sessions`, pushedCount: (x) => `${x.back} corrections sur ${x.uses} utilisations`, sample: 'Données d\'exemple', ebLoops: 'Boucles', ebBlocks: 'Blocages', ebWaves: 'Parallélisme', ebUse: 'Usage', ebCost: 'Coût' },
  };
  return { ...BASE[LANG], ...EXTRA[LANG] };
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// The figures in dots, as on andrami.pro. 5×7 cells per character.
const GLYPHS = {
  0: '01110 10001 10011 10101 11001 10001 01110', 1: '00100 01100 00100 00100 00100 00100 01110', 2: '01110 10001 00001 00010 00100 01000 11111',
  3: '11110 00001 00001 01110 00001 00001 11110', 4: '00010 00110 01010 10010 11111 00010 00010', 5: '11111 10000 11110 00001 00001 10001 01110',
  6: '00110 01000 10000 11110 10001 10001 01110', 7: '11111 00001 00010 00100 01000 01000 01000', 8: '01110 10001 10001 01110 10001 10001 01110',
  9: '01110 10001 10001 01111 00001 00010 01100', '%': '11001 11010 00010 00100 01000 01011 10011', $: '00100 01111 10100 01110 00101 11110 00100',
  ',': '000 000 000 000 011 010 100', '.': '000 000 000 000 000 011 011', '-': '00000 00000 00000 11111 00000 00000 00000', ' ': '00 00 00 00 00 00 00',
};
function dots(text) {
  const s = 9; let x = 0; const cells = [];
  for (const ch of String(text).replace('—', '-')) {
    const rows = (GLYPHS[ch] || GLYPHS[' ']).split(' ');
    rows.forEach((row, y) => [...row].forEach((b, i) => { if (b === '1') cells.push(`<rect x="${x + i * s}" y="${y * s}" width="${s - 1.6}" height="${s - 1.6}" rx="1"/>`); }));
    x += (rows[0].length + 1) * s;
  }
  return `<svg class="dots" viewBox="0 0 ${x} ${7 * s + 8}" style="width:${Math.round(x * 0.72)}px" role="img" aria-label="${esc(text)}"><g>${cells.join('')}</g><path d="M0 ${7 * s + 5}H${x - s}"/></svg>`;
}

function spark(values) {
  const pts = values.map((v, i) => [i, v]).filter(([, v]) => typeof v === 'number');
  if (pts.length < 2) return '';
  const max = Math.max(...pts.map(([, v]) => v)) || 1, n = values.length - 1 || 1;
  return `<svg class="spark" viewBox="0 0 200 40" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts.map(([i, v]) => `${((i / n) * 200).toFixed(1)},${(38 - (v / max) * 34).toFixed(1)}`).join(' ')}" vector-effect="non-scaling-stroke"/></svg>`;
}

function weekly(v, T) {
  const w = v.series; const max = Math.max(1, ...w.approved.map((a, i) => a + w.other[i]));
  const step = max > 20 ? 10 : max > 10 ? 5 : 2, top = Math.ceil(max / step) * step, W = 560, H = 190, bw = W / w.labels.length;
  const y = (n) => H - (n / top) * H;
  const grid = [...new Set([0, Math.round(top / 2), top])].map((g) => `<path class="gl" d="M0 ${y(g)}H${W}"/><text x="${W + 8}" y="${y(g) + 4}">${g}</text>`).join('');
  const bars = w.labels.map((l, i) => { const a = w.approved[i], o = w.other[i];
    return `${a ? `<rect class="b-ok" x="${i * bw + 10}" y="${y(a)}" width="${bw - 20}" height="${H - y(a)}"/>` : ''}${o ? `<rect class="b-warn" x="${i * bw + 10}" y="${y(a + o)}" width="${bw - 20}" height="${H - y(o) - 2}"/>` : ''}<text x="${i * bw + bw / 2}" y="${H + 20}" text-anchor="middle">${T.wk}${l}</text>`; }).join('');
  return `<svg viewBox="0 -14 ${W + 30} ${H + 40}" class="chart" role="img" aria-label="${esc(T.weekly)}">${grid}${bars}</svg>`;
}

function donut(rows, total, T) {
  let a0 = -Math.PI / 2; const R = 78; const arcs = [];
  for (const r of rows) {
    const a1 = a0 + (r.n / total) * 2 * Math.PI, gap = rows.length > 1 ? 0.03 : 0;
    const p = (a) => `${(100 + R * Math.cos(a)).toFixed(1)} ${(100 + R * Math.sin(a)).toFixed(1)}`;
    arcs.push(rows.length === 1 ? `<circle cx="100" cy="100" r="${R}" class="${r.tone}"/>` : `<path d="M${p(a0)}A${R} ${R} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${p(a1 - gap)}" class="${r.tone}"/>`);
    a0 = a1;
  }
  return `<svg viewBox="0 0 200 200" class="donut" aria-hidden="true"><g>${arcs.join('')}</g><text x="100" y="100" text-anchor="middle" class="big">${total}</text><text x="100" y="120" text-anchor="middle">${T.blocks}</text></svg>`;
}

const CSS = `
:root{--page:#FAFAF6;--bg:#FAFAF6;--card:#fff;--ink:#14201A;--dim:#43504A;--meta:#626F68;--line:rgba(20,32,26,.12);--acc:#047857;--acc2:#6BBF9A;--warn:#C2410C;--warn2:#E08A3C;--warn3:#F2BE85;--gray:#8A948E;--soft:#E8F5EC;--hero:#0A1F14;--hero-ink:#FAFAF6;--hero-dim:#C3CBC5;--hero-acc:#00E599}
html.dark{--page:#0d1117;--bg:#0A1F14;--card:#11291C;--ink:#FAFAF6;--dim:#C3CBC5;--meta:#9BA8A1;--line:rgba(250,250,246,.16);--acc:#00E599;--acc2:#2E8F66;--warn:#F5A524;--warn2:#D9822B;--warn3:#9C5A1E;--gray:#5C6862;--soft:#0A1F14;--hero:#14201A}
@media (prefers-color-scheme:dark){html:not(.light){--page:#0A1F14;--bg:#0A1F14;--card:#11291C;--ink:#FAFAF6;--dim:#C3CBC5;--meta:#9BA8A1;--line:rgba(250,250,246,.16);--acc:#00E599;--acc2:#2E8F66;--warn:#F5A524;--warn2:#D9822B;--warn3:#9C5A1E;--gray:#5C6862;--soft:#0A1F14;--hero:#14201A}}
*{box-sizing:border-box}body{margin:0;background:var(--page);color:var(--ink);font:15px/1.45 'Archivo',system-ui,-apple-system,'Segoe UI',sans-serif;padding:32px 24px 48px}
.dash{max-width:1200px;margin:0 auto;background:var(--bg);border:1px solid var(--line);padding:40px}
.serif,h1,h2,h3{font-family:'Source Serif 4',Georgia,'Times New Roman',serif;font-weight:400}.mono,.eb,svg text,.n,pre,code{font-family:'Martian Mono',ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
header{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-end;gap:12px 24px;border-bottom:1px solid var(--line);padding-bottom:22px;margin-bottom:24px}
.eb{font-size:11px;font-weight:500;letter-spacing:.14em;text-transform:uppercase;color:var(--meta)}h1{font-size:clamp(32px,4.5vw,46px);line-height:1.05;margin:10px 0 0;letter-spacing:-.02em}
.live{font:12px 'Martian Mono',ui-monospace,monospace;color:var(--meta);display:flex;align-items:center;gap:8px}.live i{width:8px;height:8px;background:var(--acc);border-radius:50%}
.g{display:grid;gap:16px;margin-bottom:16px}.k4{grid-template-columns:repeat(4,minmax(0,1fr))}.c2{grid-template-columns:minmax(0,1.55fr) minmax(0,1fr)}.c3{grid-template-columns:repeat(3,minmax(0,1fr));align-items:start}
.p{background:var(--card);border:1px solid var(--line);padding:22px;min-width:0}.p h2{font-size:21px;line-height:1.2;margin:6px 0 4px}.s{color:var(--meta);font-size:13px;margin:0 0 16px}
.kpi{display:flex;flex-direction:column}.kpi .eb{min-height:30px}.dots{display:block;height:auto;max-width:100%;margin:14px 0 12px}.dots g{fill:var(--ink)}.dots path{stroke:var(--acc);stroke-width:2.4;stroke-dasharray:2 2.8}.kpi p{margin:0;color:var(--dim);font-size:13.5px}
.spark{display:block;width:100%;height:34px;margin-top:auto;padding-top:14px}.spark polyline{fill:none;stroke:var(--acc);stroke-width:2}
svg text{font-size:11px;fill:var(--meta)}.chart{width:100%;display:block}.gl{stroke:var(--line)}.b-ok{fill:var(--acc)}.b-warn{fill:var(--warn)}
.lg{display:flex;flex-wrap:wrap;gap:18px;font-size:13px;color:var(--meta);margin-top:8px}.lg i{display:inline-block;width:10px;height:10px;margin-right:6px;vertical-align:-1px}
.don{display:flex;gap:18px;align-items:center}.donut{width:170px;flex:none}.donut path,.donut circle{fill:none;stroke-width:26}.donut .big{font-size:30px;fill:var(--ink)}
.t-acc{stroke:var(--acc);background:var(--acc)}.t-acc2{stroke:var(--acc2);background:var(--acc2)}.t-warn{stroke:var(--warn);background:var(--warn)}.t-warn2{stroke:var(--warn2);background:var(--warn2)}.t-warn3{stroke:var(--warn3);background:var(--warn3)}.t-gray{stroke:var(--gray);background:var(--gray)}
.don ul{list-style:none;margin:0;padding:0;flex:1;min-width:0}.don li{display:flex;gap:8px;align-items:center;padding:7px 0;border-top:1px solid var(--line);font-size:13.5px}.don li span{flex:1}.don li i{width:10px;height:10px;flex:none}
.n{font-size:12px;font-weight:500}.wv{display:flex;gap:12px;height:170px;align-items:flex-end}.wv div{flex:1;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;gap:5px;height:100%}.wv i{display:block;width:100%;background:var(--acc)}.wv span{font-size:12px;color:var(--meta);text-align:center}
.hb{display:grid;grid-template-columns:minmax(0,120px) minmax(0,1fr) 40px;gap:10px;align-items:center;font-size:13.5px;padding:6px 0}.hb span{overflow-wrap:anywhere}.hb i{display:block;height:10px;background:var(--acc)}.hb i.w{background:var(--warn)}.hb .n{text-align:right}
.rows div{display:flex;justify-content:space-between;align-items:baseline;gap:14px;padding:10px 0;border-top:1px solid var(--line);font-size:14px}.rows div>:first-child{flex:0 1 auto;min-width:7ch;overflow-wrap:anywhere}.rows .n{text-align:right}
.stack{display:flex;flex-direction:column;gap:16px}.meter{height:12px;background:var(--soft);border:1px solid var(--line);position:relative;margin:18px 0 12px}.meter i{position:absolute;inset:0 auto 0 0}.meter i.ok{background:var(--acc)}.meter i.hot{background:var(--warn)}.meter b{position:absolute;top:-6px;bottom:-6px;width:2px;background:var(--ink)}
.note{margin:0;font-size:13px;color:var(--meta)}code{font-size:12px}
.prop{background:var(--hero);color:var(--hero-ink);padding:28px 30px;display:flex;flex-wrap:wrap;gap:18px 36px;align-items:center;margin:8px 0 16px}.prop>div:first-child{flex:999 1 420px;min-width:0}.prop>div:last-child{flex:1 1 240px}
.prop .eb{color:var(--hero-acc)}.prop h2{font-size:26px;margin:8px 0 6px}.prop p{margin:0;color:var(--hero-dim)}.cmd{display:block;font:500 13px/1.4 'Martian Mono',ui-monospace,monospace;border:1px solid rgba(250,250,246,.2);padding:12px 14px;overflow-wrap:anywhere;margin-bottom:8px}
.sec{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:8px;margin:30px 0 14px}.sec h2{font-size:28px;margin:0}
article{background:var(--card);border:1px solid var(--line);padding:20px;display:flex;flex-direction:column;min-width:0}.top{display:flex;flex-wrap:wrap;justify-content:space-between;gap:2px 12px;font-size:12.5px;color:var(--meta);border-bottom:1px solid var(--line);padding-bottom:10px}.top span:first-child{color:var(--acc);font-weight:600}
article h3{font-size:20px;line-height:1.2;margin:14px 0 8px;text-wrap:balance}article p{margin:0 0 10px;color:var(--dim);font-size:14px;overflow-wrap:anywhere}article .do{color:var(--ink)}
.snip{margin-top:auto;padding-top:6px}.snip pre{margin:0;background:var(--soft);padding:11px 12px;white-space:pre-wrap;overflow-wrap:anywhere;font-size:11.5px;line-height:1.55}
button{margin-top:8px;font:500 13px/1 'Archivo',system-ui,sans-serif;background:var(--ink);color:var(--bg);border:0;min-height:34px;padding:0 14px;cursor:pointer}button:hover{opacity:.85}button:focus-visible{outline:3px solid var(--acc);outline-offset:2px}
.badge{color:var(--acc);font-weight:600}footer{display:block;margin-top:18px;font-size:12px;line-height:1.5;color:var(--meta)}
@media (max-width:1000px){.k4{grid-template-columns:repeat(2,minmax(0,1fr))}.c2,.c3{grid-template-columns:minmax(0,1fr)}}@media (max-width:560px){body{padding:0}.dash{padding:20px 16px;border:0}.k4{grid-template-columns:minmax(0,1fr)}.don{flex-direction:column}}
@media print{button{display:none}.p,article{break-inside:avoid}}`;

// Copying is the one thing the page does. Where the clipboard is refused, the text is selected instead.
const JS = 'document.addEventListener("click",async(e)=>{const b=e.target.closest("[data-copy]");if(!b)return;const pre=b.previousElementSibling,was=b.textContent;try{await navigator.clipboard.writeText(pre.textContent);b.textContent=b.dataset.done;setTimeout(()=>{b.textContent=was},1600)}catch{getSelection().selectAllChildren(pre)}})';

const CAUSE_TONE = { review: 't-acc', ticket: 't-acc2', preflight: 't-warn', setup: 't-warn2', dead: 't-warn3', conflict: 't-gray' };

// v: the view model (see harness-panel.js, and scripts/readme-figures.js for an example). Every text in it is raw:
// this function escapes. opts: { theme: 'light'|'dark' forces one, webFonts, still: no button and no script,
// compact: without the cost block and the proposal, for a picture }.
function render(v, opts = {}) {
  const T = words(v.lang, v.now);
  const L = v.lang;
  const num = (n, dec) => (dec === undefined ? n : n.toFixed(dec)).toLocaleString(L === 'en' ? 'en-US' : L === 'es' ? 'es-ES' : 'fr-FR').replace(/[  ]/g, ' ');
  const pctS = (n) => `${n}${L === 'en' ? '%' : ' %'}`;
  const usd = (n) => (n === null || n === undefined ? '—' : L === 'en' ? `$${n.toFixed(2)}` : `${n.toFixed(2).replace('.', ',')} $`);
  const usdDots = (n) => (L === 'en' ? `$${n.toFixed(1)}` : `${n.toFixed(1).replace('.', ',')}$`);
  const k = v.kpi; const M = v.missions; const S = v.series;
  const kpi = (label, value, sub, series) => `<div class="p kpi"><div class="eb">${esc(label)}</div>${dots(value)}<p>${esc(sub)}</p>${spark(series || [])}</div>`;
  const kpis = [
    k.delivered ? kpi(T.delivered, String(k.delivered.landed), T.deliveredSub(k.delivered.landed, k.delivered.blocked), S.approved) : kpi(T.delivered, '—', T.noRuns),
    k.caught ? kpi(T.caught, String(k.caught.catches), T.caughtSub(k.caught.fixed, k.caught.since), S.catches) : kpi(T.caught, '—', T.noGate),
    M.ciChecked ? kpi(T.head, `${M.greenPct}%`, T.headSub(M.ciGreen, M.ciChecked, M.approved), S.ciPct) : kpi(T.head, '—', T.headNone(M.approved)),
    M.perVerified !== null && M.perVerified !== undefined ? kpi(T.costKpi, usdDots(M.perVerified), T.costKpiSub(M.reworkPct), S.cost) : kpi(T.costKpi, '—', T.mNoCi),
  ].join('');

  const hasWeeks = S.approved.some((a, i) => a + S.other[i] > 0);
  const weeklyHtml = `<div class="p"><div class="eb">${esc(T.ebLoops)}</div><h2>${esc(T.weekly)}</h2><p class="s">${esc(T.weeklySub)}</p>${hasWeeks ? `${weekly(v, T)}<div class="lg"><span><i class="t-acc"></i>${esc(T.wkApproved)}</span><span><i class="t-warn"></i>${esc(T.wkOther)}</span></div>` : `<p class="note">${esc(T.noWeekly)}</p>`}</div>`;

  const causes = v.causes.filter((c) => c.n).sort((a, b) => b.n - a.n).map((c) => ({ ...c, tone: CAUSE_TONE[c.key] }));
  const total = causes.reduce((n, c) => n + c.n, 0);
  const causesHtml = `<div class="p"><div class="eb">${esc(T.ebBlocks)}</div><h2>${esc(T.why)}</h2><p class="s">${esc(total ? T.whySub(v.friction, v.working) : T.noBlocks)}</p>${total ? `<div class="don">${donut(causes, total, T)}<ul>${causes.map((c) => `<li><i class="${c.tone}"></i><span>${esc(T.cause[c.key])}</span><b class="n">${c.n}</b></li>`).join('')}</ul></div>` : ''}</div>`;

  const W = v.waves; const maxW = W ? Math.max(1, ...W.widths) : 1;
  const wavesHtml = `<div class="p"><div class="eb">${esc(T.ebWaves)}</div><h2>${esc(T.waves)}</h2><p class="s">${esc(W ? T.wavesSub(W.total, W.plans, W.withBlocker, W.tickets) : T.noPlans)}</p>${W ? `<div class="wv">${W.widths.map((n, i) => `<div><b class="n">${n}</b><i style="height:${n ? Math.max(2, Math.round((n / maxW) * 100)) : 0}%"></i><span>${esc(T.width[i])}</span></div>`).join('')}</div>` : ''}</div>`;

  const top = v.skills[0] ? v.skills[0][1] : 1;
  const skillsHtml = `<div class="p"><div class="eb">${esc(T.ebUse)}</div><h2>${esc(T.use)}</h2><p class="s">${esc(v.unused.length ? `${T.unused(v.unused.length)}${v.unused.map((u) => `/${u}`).join(' ')}` : T.allUsed)}</p>${v.skills.length ? v.skills.map(([s, n]) => `<div class="hb"><span>${esc(s)}</span><i style="width:${Math.max(2, Math.round((n / top) * 100))}%"></i><b class="n">${n}</b></div>`).join('') : `<p class="note">${esc(T.noSkills)}</p>`}</div>`;

  const q = v.quota; const h = v.how;
  const quotaHtml = q ? `<div class="p"><div class="eb">${esc(T.quota)}</div><h2>${esc(q.ahead > 10 ? T.quotaHot(q.ahead) : T.quotaOk)}</h2><div class="meter"><i class="${q.ahead > 10 ? 'hot' : 'ok'}" style="width:${Math.min(100, q.used)}%"></i><b style="left:${q.elapsed}%"></b></div><p class="note">${esc(T.quotaSub(q))}</p></div>` : '';
  const howHtml = `<div class="p"><div class="eb">${esc(T.how)}</div><div class="rows">
<div><span>${esc(T.cont)}</span><span class="n">${pctS(h.continuationPct)}</span></div>
<div><span>${esc(T.corr)}</span><span class="n">${h.corrections} / ${h.sessions}</span></div>
<div><span>${esc(T.status)}</span><span class="n">${h.status}</span></div>
<div><span>${esc(T.model)}</span><span class="n">${h.model}</span></div>
<div><span>${esc(T.simpler)}</span><span class="n">${h.simpler} ${esc(T.sess)}</span></div></div></div>`;

  const projects = M.projects || [];
  const missionsHtml = M.tickets ? `<section class="g c3">
<div class="p"><div class="eb">${esc(T.ebLoops)}</div><h2>${esc(T.missions)}</h2><p class="s">${esc(T.missionsSub(M.tickets))}</p><div class="rows">
<div><span>${esc(T.mApproved)}</span><span class="n">${M.approved} / ${M.tickets}</span></div>
<div><span>${esc(T.mVerified)}</span><span class="n">${M.verified} / ${M.approved}</span></div>
<div><span>${esc(T.mGreen)}</span><span class="n">${M.ciChecked ? `${M.ciGreen} / ${M.ciChecked}` : esc(T.mNoCi)}</span></div></div></div>
<div class="p"><div class="eb">${esc(T.ebCost)}</div><h2>${esc(T.costTitle)}</h2><p class="s">${esc(T.costSub(num(Math.round(M.spentUsd)), M.reworkPct))}</p><div class="rows">
<div><span>${esc(T.perApproved)}</span><span class="n">${usd(M.perApproved)}</span></div>
<div><span>${esc(T.perVerified)}</span><span class="n">${usd(M.perVerified)}</span></div>
<div><span>${esc(T.perGreen)}</span><span class="n">${M.perGreen === null ? esc(T.mNoCi) : usd(M.perGreen)}</span></div></div>
${projects.length ? `<div style="margin-top:14px">${projects.map((p) => `<div class="hb"><span>${esc(p.name)} · ${p.approved}/${p.tickets}</span><i style="width:${Math.max(2, Math.round((p.costUsd / Math.max(1, projects[0].costUsd)) * 100))}%"></i><b class="n">${Math.round(p.costUsd)}</b></div>`).join('')}</div>` : ''}
${M.unpriced ? `<p class="note">${esc(T.unpriced(M.unpriced))}</p>` : ''}</div>
<div class="p"><div class="eb">CI</div><h2>${esc(T.ciTitle)}</h2>${v.ci.repos.length ? `<div class="rows">${v.ci.repos.slice(0, 6).map((r) => `<div><span>${esc(r.repo)}</span><span class="n">${esc(T.ciRow(r))}</span></div>`).join('')}</div>` : `<p class="note">${esc(T.ciNone)}</p>`}
${v.ci.billing ? `<p class="note">${esc(T.billing(v.ci.billing))}</p>` : ''}</div></section>` : '';

  const P = v.proposal;
  const propHtml = P ? `<section class="prop"><div><div class="eb">${esc(T.proposal)}</div><h2>${esc(P[0])}</h2><p>${esc(P[1])}</p></div><div><span class="cmd">${esc(P[2])}</span><p style="font-size:13px">${esc(T.decide)}</p></div></section>` : '';

  const shown = v.cards.slice(0, opts.still ? 3 : 9);
  const tag = (c) => (c.kind === 'prompt' ? T.prompt : c.kind === 'skill' ? T.skill : T.kinds[c.kind] || T.kinds.habit);
  const cardsHtml = shown.length ? `<div class="sec"><h2>${esc(T.change)}</h2><span class="eb">${esc(T.changeCount(shown.length, v.cards.length))}</span></div>
<section class="g c3">${shown.map((c) => `<article><div class="top"><span>${esc(tag(c))}</span><span>${esc(c.count || '')}</span></div><h3>${esc(c.title)}${c.applied ? ` <span class="badge">· ${esc(T.applied)}</span>` : ''}</h3>
${c.evidence ? `<p>${esc(c.evidence)}</p>` : ''}<p class="do"><strong>${esc(T.action)}</strong> ${esc(c.action)}</p>
${c.snippet ? `<div class="snip"><pre>${esc(c.snippet)}</pre>${opts.still ? '' : `<button type="button" data-copy data-done="${esc(T.copied)}">${esc(T.copy)}</button>`}</div>` : ''}</article>`).join('\n')}</section>` : '';
  const follow = v.followUp && v.followUp.length ? `<div class="p" style="margin-top:16px"><h2>${esc(T.followUp)}</h2><div class="rows">${v.followUp.map((f) => `<div><span>${esc(f.title)}</span><span style="text-align:right;color:var(--dim)">${esc(f.verdict)}</span></div>`).join('')}</div></div>` : '';
  const coachLine = v.coach ? ` ${T.coachBy(v.coach.period, v.coach.ageDays)}${v.coach.ageDays > 7 ? ` ${T.coachStale}` : ''}` : '';
  const day = new Date(v.now).toISOString().slice(0, 10).split('-').reverse().join('.');

  return `<!doctype html>
<html lang="${L}"${opts.theme ? ` class="${opts.theme}"` : ''}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(T.title)}</title>
${opts.webFonts ? '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Source+Serif+4:opsz,wght@8..60,400&family=Archivo:wght@400;500;600&family=Martian+Mono:wght@400;500&display=swap">' : ''}
<style>${CSS}</style></head><body><main class="dash">
<header><div><div class="eb">${esc(T.eyebrow(v.days))}</div><h1>${esc(T.title)}</h1></div><div class="live"><i></i>${esc(`${num(v.sessions)} ${T.sess}`)} · ${day}</div></header>
<section class="g k4">${kpis}</section>
<section class="g c2">${weeklyHtml}${causesHtml}</section>
<section class="g c3">${wavesHtml}${skillsHtml}<div class="stack">${quotaHtml}${howHtml}</div></section>
${opts.compact ? '' : missionsHtml}
${opts.compact ? '' : propHtml}
${cardsHtml}${follow}
<footer>${esc(v.sample ? T.sample : `${T.foot}${coachLine}`)}</footer>
</main>${opts.still ? '' : `<script>${JS}</script>`}</body></html>
`;
}

module.exports = { words, render, dots };
