// Every text the panel shows, in English and Spanish. Orca does not share its own translations
// with plugins, so these are the plugin's own. Edit them here.
import type { Priority, Status } from './protocol'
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
  noMatch: (query: string) => string
  noMatchFilters: string
  /** The status bar item: "2 need you" / "2 te necesitan". */
  needYou: (count: number) => string
  andMore: (count: number) => string
  ago: (amount: string) => string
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
  openWorkspaceFailed: (message: string) => string
}

export const TEXTS: Record<Lang, Texts> = {
  en: {
    title: 'Development progress',
    status: {
      working: 'Working',
      'needs-decision': 'Needs you',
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
    filterPlaceholder: 'Filter by client, title or detail',
    noMatch: (q) => `No development matches “${q}”.`,
    noMatchFilters: 'No development matches the filters.',
    needYou: (n) => `${n} ${n === 1 ? 'needs' : 'need'} you`,
    andMore: (n) => `+${n} more`,
    ago: (a) => `${a} ago`,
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
    openWorkspaceFailed: (m) => `Could not open the workspace: ${m}`
  },
  es: {
    title: 'Avance de desarrollos',
    status: {
      working: 'Trabajando',
      'needs-decision': 'Te necesita',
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
    filterPlaceholder: 'Filtrar por cliente, título o detalle',
    noMatch: (q) => `Ningún desarrollo coincide con «${q}».`,
    noMatchFilters: 'Ningún desarrollo coincide con los filtros.',
    needYou: (n) => `${n} te ${n === 1 ? 'necesita' : 'necesitan'}`,
    andMore: (n) => `y ${n} más`,
    ago: (a) => `hace ${a}`,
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
    openWorkspaceFailed: (m) => `No se pudo abrir el workspace: ${m}`
  }
}

/** Spanish for any `es` or `es-*` locale; English otherwise. */
export const langOf = (locale: string): Lang => (/^es(-|_|$)/i.test(locale) ? 'es' : 'en')

export const textsFor = (locale: string): Texts => TEXTS[langOf(locale)]
