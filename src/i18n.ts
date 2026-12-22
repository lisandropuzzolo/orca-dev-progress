// Every text the panel shows, in English and Spanish. Orca does not share its own translations
// with plugins, so these are the plugin's own. Edit them here.
import type { Late, Priority, Status } from './protocol'
import type { Sort } from './view'

export type Lang = 'en' | 'es'

export type Texts = {
  title: string
  status: Record<Status, string>
  live: string
  sort: string
  sorts: Record<Sort, string>
  refresh: string
  filter: string
  filterPlaceholder: string
  /** The working line: what is being done now. */
  current: string
  currentInStage: (stage: string, text: string) => string
  moreStages: (count: number) => string
  /** The field menu beside the sort: which fields the text box looks in. */
  filterFields: string
  allFields: string
  /** Placeholder with no field chosen. */
  filterAll: string
  fieldsChosen: (count: number) => string
  fieldNames: Record<'client' | 'title' | 'detail' | 'stage' | 'description' | 'links' | 'status' | 'priority' | 'item', string>
  filterIn: (fields: string[]) => string
  noMatch: (query: string) => string
  noMatchFilters: string
  /** The status bar item: "2 need you" / "2 te necesitan". */
  needYou: (count: number) => string
  andMore: (count: number) => string
  ago: (amount: string) => string
  /** A working task whose row has not changed for a while. */
  idleFor: (amount: string) => string
  idleHint: (hours: number) => string
  idleChip: (count: number) => string
  justNow: string
  stale: string
  staleHint: (days: number) => string
  statusFilter: string
  clear: string
  hidden: (count: number) => string
  hiddenList: string
  hide: string
  hideRow: (title: string) => string
  show: string
  openWorkspace: string
  openRow: (title: string) => string
  links: (count: number) => string
  linksOf: (title: string) => string
  openLink: (title: string) => string
  item: (item: number) => string
  progressOf: (title: string) => string
  developments: string
  noClient: string
  loading: string
  empty: string
  staleTitle: string
  fileMissing: (file: string) => string
  fileUnreadable: (file: string, message: string) => string
  fileTooLarge: (file: string, sizeKb: number, maxKb: number) => string
  omitted: (count: number) => string
  loadFailed: (message: string) => string
  openLinkFailed: (message: string) => string
  priority: Record<Priority, string>
  priorityAuto: (fromFile: string) => string
  priorityOf: (title: string) => string
  setPriorityFailed: (message: string) => string
  editTitle: (title: string) => string
  titleInput: (title: string) => string
  titleOriginal: (title: string) => string
  setTitleFailed: (message: string) => string
  // Commitments (the "Compromisos de otros" panel and the mark on development cards)
  blockedBy: (person: string, when: string, others: number) => string
  openCommitments: (person: string) => string
  /** "2 h late": minutes under an hour, hours under a day, then days. */
  lateBy: (late: Late) => string
  onTime: string
  /** Open and not late yet. `time` is null when it is due at the end of the day. */
  cDueInMin: (minutes: number) => string
  cDueInHours: (hours: number) => string
  cDueToday: (time: string | null) => string
  cDueTomorrow: (time: string | null) => string
  cDueOn: (day: string, time: string | null) => string
  noDeadline: string
  cTitle: string
  cPerson: string
  cEveryone: string
  cOverdue: string
  cBlocking: string
  cFilters: string
  cEmpty: string
  cNoMatch: string
  cFilter: string
  cFilterPlaceholder: string
  /** Under late or done cards: when it was due. */
  cDue: (date: string) => string
  cAsked: string
  cTimes: (count: number) => string
  cRequestsOf: (task: string) => string
  cCorrected: (fromFile: number) => string
  cBlocks: (what: string) => string
  cOpenDevelopment: (title: string) => string
  cDevelopmentGone: string
  cBlocksSomething: string
  cOnTimePct: (pct: number) => string
  cAvgDelay: (days: string) => string
  cAvgDelayHours: (hours: number) => string
  cAvgRequests: (n: string) => string
  cNoHistory: string
  cSetRequestsFailed: (message: string) => string
  cPurpose: string
  cSort: string
  cSorts: Record<'delay' | 'requested-desc' | 'requested-asc' | 'due' | 'asks' | 'no-response' | 'person' | 'status', string>
  cShowDone: string
  cNotes: (count: number) => string
  cNotesOf: (task: string) => string
  cResponses: (count: number) => string
  cResponsesOf: (task: string) => string
  cCoverage: Record<'partial' | 'total', string>
  cLastResponse: (days: number) => string
  cNoResponse: string
  cAvgResponse: (days: string) => string
  cPending: (count: number) => string
  cLateCount: (count: number) => string
  cDone: (when: string) => string
  /** Done after the deadline: "done 3 h late". */
  cDoneLate: (late: Late) => string
  cConsequence: string
  cLinks: (count: number) => string
  cAsks: (count: number) => string
  cAsksOf: (task: string) => string
  cLinksOf: (task: string) => string
  cChannels: Record<'slack' | 'email' | 'jira' | 'reunion' | 'otro', string>
  cUnknownChannel: string
  cOpenAsk: string
  cOlderAsks: (count: number) => string
  // Subtasks
  stages: (count: number) => string
  /** Beside an unfolded parent while the text filter hides some of its stages. */
  stagesMatching: (shown: number, total: number) => string
  stagesDone: (done: number, total: number) => string
  ownWork: string
  inheritedFrom: (title: string) => string
  linksCount: (total: number, own: number) => string
  priorityDerived: string
  progressDerived: string
  showStages: (title: string) => string
  dueOn: (day: number, month: number) => string
  dueLate: string
  linksFromStages: (count: number) => string
  description: string
  descriptionOf: (title: string) => string
  openWorkspaceFailed: (message: string) => string
}

export const TEXTS: Record<Lang, Texts> = {
  en: {
    title: 'Development progress',
    status: {
      working: 'Working',
      'needs-decision': 'Needs you',
      blocked: 'Blocked',
      waiting: 'Waiting',
      done: 'Done'
    },
    live: 'live',
    sort: 'Sort',
    sorts: {
      client: 'By client',
      urgency: 'By urgency',
      priority: 'By priority',
      'progress-desc': 'By progress (high to low)',
      'progress-asc': 'By progress (low to high)'
    },
    refresh: 'Refresh',
    filter: 'Filter',
    filterPlaceholder: 'Filter by client, title, detail or stage',
    current: 'Now',
    currentInStage: (stage, text) => `${stage}: ${text}`,
    moreStages: (n) => `+${n} ${n === 1 ? 'stage' : 'stages'}`,
    filterFields: 'Filter fields',
    allFields: 'Search all fields',
    filterAll: 'Filter in all fields',
    fieldsChosen: (n) => `${n} ${n === 1 ? 'field' : 'fields'} chosen`,
    fieldNames: { client: 'Client', title: 'Title', detail: 'Detail and now', stage: 'Stage/subtask', description: 'Description', links: 'Links (title or URL)', status: 'Status', priority: 'Priority', item: 'Item (number)' },
    filterIn: (f) => `Filter by ${f.length > 1 ? `${f.slice(0, -1).join(', ')} or ${f[f.length - 1]}` : f[0]}`,
    noMatch: (q) => `No development matches “${q}”.`,
    noMatchFilters: 'No development matches the filters.',
    needYou: (n) => `${n} ${n === 1 ? 'needs' : 'need'} you`,
    andMore: (n) => `+${n} more`,
    ago: (a) => `${a} ago`,
    idleFor: (a) => `no movement for ${a}`,
    idleHint: (h) => `Working, but the row has not changed for more than ${h} h (setting "No movement after")`,
    idleChip: (n) => `No movement (${n})`,
    justNow: 'just now',
    stale: 'stale',
    staleHint: (d) => `No change for ${d} days`,
    statusFilter: 'Filter by status',
    clear: 'Clear',
    hidden: (n) => `Hidden (${n})`,
    hiddenList: 'Hidden',
    hide: 'Hide',
    hideRow: (title) => `Hide ${title}`,
    show: 'Show',
    openWorkspace: 'Open workspace',
    openRow: (title) => `Open ${title}`,
    links: (n) => `Links (${n})`,
    linksOf: (title) => `Links of ${title}`,
    openLink: (title) => `Open ${title} in the browser`,
    item: (n) => `Item ${n}`,
    progressOf: (title) => `Progress of ${title}`,
    developments: 'Developments',
    noClient: 'No client',
    loading: 'Loading developments',
    empty: 'No developments',
    staleTitle: 'Data may be stale',
    fileMissing: (file) => `${file} does not exist`,
    fileUnreadable: (file, m) => `Could not read ${file}: ${m}`,
    fileTooLarge: (file, kb, max) => `${file} is ${kb} KB; the panel reads files up to ${max} KB.`,
    omitted: (n) => `${n} more developments are not shown (limit 200).`,
    loadFailed: (m) => `Could not load the developments: ${m}`,
    openLinkFailed: (m) => `Could not open the link: ${m}`,
    priority: { highest: 'Highest', high: 'High', medium: 'Medium', low: 'Low', lowest: 'Lowest' },
    priorityAuto: (p) => `${p} (auto)`,
    priorityOf: (title) => `Priority of ${title}`,
    setPriorityFailed: (m) => `Could not save the priority: ${m}`,
    editTitle: (title) => `Edit the title of ${title} (F2)`,
    titleInput: (title) => `New title for ${title}. Enter saves, Escape cancels; empty restores the original.`,
    titleOriginal: (title) => `Original title: ${title}`,
    setTitleFailed: (m) => `Could not save the title: ${m}`,
    blockedBy: (p, when, n) => `Held up by ${p}${n > 0 ? ` +${n}` : ''} · ${when}`,
    openCommitments: (p) => `Show ${p}'s commitments in the Commitments panel`,
    lateBy: (l) => (l.unit === 'd' ? `${l.n} ${l.n === 1 ? 'day' : 'days'} late` : `${l.n} ${l.unit} late`),
    onTime: 'on time',
    cDueInMin: (n) => `due in ${n} min`,
    cDueInHours: (n) => `due in ${n} h`,
    cDueToday: (time) => (time ? `due today ${time}` : 'due today'),
    cDueTomorrow: (time) => (time ? `due tomorrow ${time}` : 'due tomorrow'),
    cDueOn: (day, time) => `due ${day}${time ? ` ${time}` : ''}`,
    noDeadline: 'no deadline',
    cTitle: 'Commitments from others',
    cPerson: 'Person',
    cEveryone: 'Everyone',
    cOverdue: 'Overdue',
    cBlocking: 'Holding something up',
    cFilters: 'Filters',
    cEmpty: 'No open commitments',
    cNoMatch: 'No commitment matches the filters.',
    cFilter: 'Filter commitments',
    cFilterPlaceholder: 'Filter by person, task or development',
    cDue: (d) => `was due ${d}`,
    cAsked: 'asked',
    cTimes: (n) => (n === 1 ? 'time' : 'times'),
    cRequestsOf: (task) => `Times asked for ${task}`,
    cCorrected: (n) => `Corrected by you; the file says ${n}`,
    cBlocks: (what) => `Holds up: ${what}`,
    cOpenDevelopment: (title) => `Show ${title} in the Development progress panel`,
    cDevelopmentGone: 'No longer in the progress file',
    cBlocksSomething: 'Holds something up',
    cOnTimePct: (p) => `${p}% on time`,
    cAvgDelay: (d) => `avg. ${d} d late`,
    cAvgDelayHours: (h) => `avg. ${h} h late`,
    cAvgRequests: (n) => `${n} ${n === '1' ? 'ask' : 'asks'} per task`,
    cNoHistory: 'nothing closed yet',
    cSetRequestsFailed: (m) => `Could not save the count: ${m}`,
    cPurpose: 'What for',
    cSort: 'Sort',
    cSorts: {
      delay: 'By delay (blocking first)',
      'requested-desc': 'Asked for: newest first',
      'requested-asc': 'Asked for: oldest first',
      due: 'By due date',
      asks: 'Most asked first',
      'no-response': 'Days without a reply',
      person: 'By person (A-Z)',
      status: 'By status (open, then done)'
    },
    cShowDone: 'Done',
    cNotes: (n) => `Notes (${n})`,
    cNotesOf: (task) => `Notes on ${task}`,
    cResponses: (n) => `Replies (${n})`,
    cResponsesOf: (task) => `Replies about ${task}`,
    cCoverage: { partial: 'partial', total: 'total' },
    cLastResponse: (d) => (d <= 0 ? 'last reply today' : `last reply ${d} d ago`),
    cNoResponse: 'no reply',
    cAvgResponse: (d) => `replies in ~${d} d`,
    cPending: (n) => `${n} pending`,
    cLateCount: (n) => `${n} late`,
    cDone: (when) => `done · ${when}`,
    cDoneLate: (l) => `done ${l.n} ${l.unit === 'd' ? (l.n === 1 ? 'day' : 'days') : l.unit} late`,
    cConsequence: 'If not',
    cLinks: (n) => `Links (${n})`,
    cAsks: (n) => `Asks (${n})`,
    cAsksOf: (task) => `Each time ${task} was asked for`,
    cLinksOf: (task) => `Links of ${task}`,
    cChannels: { slack: 'Slack', email: 'Email', jira: 'Jira', reunion: 'Meeting', otro: 'Other' },
    cUnknownChannel: 'unknown channel',
    cOpenAsk: 'open',
    cOlderAsks: (n) => `+${n} earlier ${n === 1 ? 'ask' : 'asks'}, only counted`,
    stages: (n) => `${n} ${n === 1 ? 'stage' : 'stages'}`,
    stagesMatching: (n, total) => `${n} of ${total} stages ${n === 1 ? 'matches' : 'match'} the filter`,
    stagesDone: (d, n) => `${d} of ${n} ${n === 1 ? 'stage' : 'stages'} done`,
    ownWork: '(own work)',
    inheritedFrom: (title) => `↳ from ${title}`,
    linksCount: (n, own) => `${n} ${n === 1 ? 'link' : 'links'}, ${own} own`,
    priorityDerived: 'The highest of its stages',
    progressDerived: 'Weighted average of its stages',
    showStages: (title) => `Stages of ${title}`,
    dueOn: (d, m) => `due ${m}/${d}`,
    dueLate: 'past the planned date',
    linksFromStages: (n) => `${n} ${n === 1 ? 'link' : 'links'} from its stages`,
    description: 'Description',
    descriptionOf: (title) => `Description of ${title}`,
    openWorkspaceFailed: (m) => `Could not open the workspace: ${m}`
  },
  es: {
    title: 'Avance de desarrollos',
    status: {
      working: 'Trabajando',
      'needs-decision': 'Te necesita',
      blocked: 'Bloqueado',
      waiting: 'En espera',
      done: 'Listo'
    },
    live: 'en vivo',
    sort: 'Ordenar',
    sorts: {
      client: 'Por cliente',
      urgency: 'Por urgencia',
      priority: 'Por prioridad',
      'progress-desc': 'Por avance (mayor a menor)',
      'progress-asc': 'Por avance (menor a mayor)'
    },
    refresh: 'Actualizar',
    filter: 'Filtrar',
    filterPlaceholder: 'Filtrar por cliente, título, detalle o etapa',
    current: 'Ahora',
    currentInStage: (stage, text) => `${stage}: ${text}`,
    moreStages: (n) => `+${n} ${n === 1 ? 'etapa' : 'etapas'}`,
    filterFields: 'Campos del filtro',
    allFields: 'Buscar en todos los campos',
    filterAll: 'Filtrar en todos los campos',
    fieldsChosen: (n) => `${n} ${n === 1 ? 'campo elegido' : 'campos elegidos'}`,
    fieldNames: { client: 'Cliente', title: 'Título', detail: 'Detalle y ahora', stage: 'Etapa/subtarea', description: 'Descripción', links: 'Enlaces (título o URL)', status: 'Estado', priority: 'Prioridad', item: 'Ítem (número)' },
    filterIn: (f) => `Filtrar por ${f.length > 1 ? `${f.slice(0, -1).join(', ')} o ${f[f.length - 1]}` : f[0]}`,
    noMatch: (q) => `Ningún desarrollo coincide con «${q}».`,
    noMatchFilters: 'Ningún desarrollo coincide con los filtros.',
    needYou: (n) => `${n} te ${n === 1 ? 'necesita' : 'necesitan'}`,
    andMore: (n) => `y ${n} más`,
    ago: (a) => `hace ${a}`,
    idleFor: (a) => `sin movimiento hace ${a}`,
    idleHint: (h) => `Trabajando, pero la fila no cambia hace más de ${h} h (ajuste «No movement after»)`,
    idleChip: (n) => `Sin movimiento (${n})`,
    justNow: 'recién',
    stale: 'estancada',
    staleHint: (d) => `Sin cambios hace ${d} días`,
    statusFilter: 'Filtrar por estado',
    clear: 'Limpiar',
    hidden: (n) => `Ocultos (${n})`,
    hiddenList: 'Ocultos',
    hide: 'Ocultar',
    hideRow: (title) => `Ocultar ${title}`,
    show: 'Mostrar',
    openWorkspace: 'Abrir workspace',
    openRow: (title) => `Abrir ${title}`,
    links: (n) => `Enlaces (${n})`,
    linksOf: (title) => `Enlaces de ${title}`,
    openLink: (title) => `Abrir ${title} en el navegador`,
    item: (n) => `Ítem ${n}`,
    progressOf: (title) => `Avance de ${title}`,
    developments: 'Desarrollos',
    noClient: 'Sin cliente',
    loading: 'Cargando desarrollos',
    empty: 'No hay desarrollos',
    staleTitle: 'Datos posiblemente desactualizados',
    fileMissing: (file) => `No existe ${file}`,
    fileUnreadable: (file, m) => `No se pudo leer ${file}: ${m}`,
    fileTooLarge: (file, kb, max) => `${file} pesa ${kb} KB; el panel lee archivos de hasta ${max} KB.`,
    omitted: (n) => `Hay ${n} desarrollos más que no se muestran (límite 200).`,
    loadFailed: (m) => `No se pudieron cargar los desarrollos: ${m}`,
    openLinkFailed: (m) => `No se pudo abrir el enlace: ${m}`,
    priority: { highest: 'Máxima', high: 'Alta', medium: 'Media', low: 'Baja', lowest: 'Mínima' },
    priorityAuto: (p) => `${p} (auto)`,
    priorityOf: (title) => `Prioridad de ${title}`,
    setPriorityFailed: (m) => `No se pudo guardar la prioridad: ${m}`,
    editTitle: (title) => `Editar el título de ${title} (F2)`,
    titleInput: (title) => `Nuevo título para ${title}. Enter guarda, Escape cancela; vacío vuelve al original.`,
    titleOriginal: (title) => `Título original: ${title}`,
    setTitleFailed: (m) => `No se pudo guardar el título: ${m}`,
    blockedBy: (p, when, n) => `Frenada por ${p}${n > 0 ? ` +${n}` : ''} · ${when}`,
    openCommitments: (p) => `Mostrar los compromisos de ${p} en el panel Compromisos`,
    lateBy: (l) => `atrasado ${l.n} ${l.unit === 'd' ? (l.n === 1 ? 'día' : 'días') : l.unit}`,
    onTime: 'en plazo',
    cDueInMin: (n) => `vence en ${n} min`,
    cDueInHours: (n) => `vence en ${n} h`,
    cDueToday: (time) => (time ? `vence hoy ${time}` : 'vence hoy'),
    cDueTomorrow: (time) => (time ? `vence mañana ${time}` : 'vence mañana'),
    cDueOn: (day, time) => `vence ${day}${time ? ` ${time}` : ''}`,
    noDeadline: 'sin plazo',
    cTitle: 'Compromisos de otros',
    cPerson: 'Persona',
    cEveryone: 'Todas las personas',
    cOverdue: 'Vencidas',
    cBlocking: 'Frenan algo',
    cFilters: 'Filtros',
    cEmpty: 'No hay compromisos abiertos',
    cNoMatch: 'Ningún compromiso coincide con los filtros.',
    cFilter: 'Filtrar compromisos',
    cFilterPlaceholder: 'Filtrar por persona, tarea o desarrollo',
    cDue: (d) => `venció ${d}`,
    cAsked: 'pedido',
    cTimes: (n) => (n === 1 ? 'vez' : 'veces'),
    cRequestsOf: (task) => `Veces que se pidió ${task}`,
    cCorrected: (n) => `Corregido por vos; el archivo dice ${n}`,
    cBlocks: (what) => `Frena: ${what}`,
    cOpenDevelopment: (title) => `Mostrar ${title} en el panel Avance de desarrollos`,
    cDevelopmentGone: 'Ya no está en el archivo de progreso',
    cBlocksSomething: 'Frena algo',
    cOnTimePct: (p) => `${p}% en plazo`,
    cAvgDelay: (d) => `atraso prom. ${d} d`,
    cAvgDelayHours: (h) => `atraso prom. ${h} h`,
    cAvgRequests: (n) => `${n} ${n === '1' ? 'pedido' : 'pedidos'} por tarea`,
    cNoHistory: 'sin cerrados todavía',
    cSetRequestsFailed: (m) => `No se pudo guardar el número: ${m}`,
    cPurpose: 'Para qué',
    cSort: 'Ordenar',
    cSorts: {
      delay: 'Por atraso (primero lo que frena)',
      'requested-desc': 'Pedido: más nuevo primero',
      'requested-asc': 'Pedido: más viejo primero',
      due: 'Por fecha de entrega',
      asks: 'Más pedidos primero',
      'no-response': 'Días sin respuesta',
      person: 'Por persona (A-Z)',
      status: 'Por estado (abiertos, luego cumplidos)'
    },
    cShowDone: 'Cumplidos',
    cNotes: (n) => `Notas (${n})`,
    cNotesOf: (task) => `Notas de ${task}`,
    cResponses: (n) => `Respuestas (${n})`,
    cResponsesOf: (task) => `Respuestas sobre ${task}`,
    cCoverage: { partial: 'parcial', total: 'total' },
    cLastResponse: (d) => (d <= 0 ? 'última respuesta hoy' : `última respuesta hace ${d} d`),
    cNoResponse: 'sin respuesta',
    cAvgResponse: (d) => `responde en ~${d} d`,
    cPending: (n) => `${n} ${n === 1 ? 'pendiente' : 'pendientes'}`,
    cLateCount: (n) => `${n} ${n === 1 ? 'atrasado' : 'atrasados'}`,
    cDone: (when) => `cumplido · ${when}`,
    cDoneLate: (l) => `cumplido con ${l.n} ${l.unit === 'd' ? (l.n === 1 ? 'día' : 'días') : l.unit} de atraso`,
    cConsequence: 'Si no',
    cLinks: (n) => `Enlaces (${n})`,
    cAsks: (n) => `Pedidos (${n})`,
    cAsksOf: (task) => `Cada vez que se pidió ${task}`,
    cLinksOf: (task) => `Enlaces de ${task}`,
    cChannels: { slack: 'Slack', email: 'Mail', jira: 'Jira', reunion: 'Reunión', otro: 'Otro' },
    cUnknownChannel: 'medio desconocido',
    cOpenAsk: 'abrir',
    cOlderAsks: (n) => `+${n} ${n === 1 ? 'pedido anterior' : 'pedidos anteriores'}, solo contados`,
    stages: (n) => `${n} ${n === 1 ? 'etapa' : 'etapas'}`,
    stagesMatching: (n, total) => `${n} de ${total} etapas ${n === 1 ? 'coincide' : 'coinciden'} con el filtro`,
    stagesDone: (d, n) => `${d} de ${n} ${n === 1 ? 'etapa lista' : 'etapas listas'}`,
    ownWork: '(propio)',
    inheritedFrom: (title) => `↳ de ${title}`,
    linksCount: (n, own) => `${n} ${n === 1 ? 'enlace' : 'enlaces'}, ${own} ${own === 1 ? 'propio' : 'propios'}`,
    priorityDerived: 'La mayor de sus etapas',
    progressDerived: 'Promedio ponderado de sus etapas',
    showStages: (title) => `Etapas de ${title}`,
    dueOn: (d, m) => `hasta ${d}/${m}`,
    dueLate: 'pasó la fecha prevista',
    linksFromStages: (n) => `${n} ${n === 1 ? 'enlace' : 'enlaces'} de sus etapas`,
    description: 'Descripción',
    descriptionOf: (title) => `Descripción de ${title}`,
    openWorkspaceFailed: (m) => `No se pudo abrir el workspace: ${m}`
  }
}

/** Spanish for any `es` or `es-*` locale; English otherwise. */
export const langOf = (locale: string): Lang => (/^es(-|_|$)/i.test(locale) ? 'es' : 'en')

export const textsFor = (locale: string): Texts => TEXTS[langOf(locale)]
