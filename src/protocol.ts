// Panel <-> worker contract. Both src/panel.tsx and src/worker.ts read it.
/** `blocked`: someone or something else holds it up (the reason goes in the detail). */
export type Status = 'working' | 'needs-decision' | 'blocked' | 'waiting' | 'done'
/** Jira's five levels, highest first. */
export type Priority = 'highest' | 'high' | 'medium' | 'low' | 'lowest'

export type Row = {
  client: string
  title: string
  /** Status shown: the live one when an agent is active, else the one in the file. */
  status: Status
  /** true when `status` comes from an Orca agent, not from the file. */
  live: boolean
  /** 0 to 100. */
  progress: number
  detail: string
  /**
   * What is being done right now (`ahora` / `now`), ≤60 characters, or null. Ephemeral, apart from
   * `detail` (the stable summary); the panel shows it only while the status is working.
   */
  current: string | null
  /** `workspace.list` id of the development's workspace, or null when none matched. */
  workspaceId: string | null
  /** Bot item number that holds the pending decision, or null. */
  item: number | null
  /** Related links (tickets, documents), already validated: http(s) only, at most 20. */
  links: Link[]
  /** When the row last changed in the file (ISO 8601), or null. */
  updated: string | null
  /** Planned date (`hasta` / `due`), YYYY-MM-DD, or null. Red on the card when past and not done. */
  due: string | null
  /** Optional longer description in Markdown (`descripcion` / `description`), ≤2000 characters, or null. */
  description: string | null
  /** "cliente|titulo" normalized, the same key progress.py uses. */
  key: string
  /** Effective priority: the owner's override, else the file's, else medium. */
  priority: Priority
  /** The owner's override from the panel, or null. */
  priorityOverride: Priority | null
  /** The priority written in the data file, or null. */
  filePriority: Priority | null
  /** The data file's title when the owner renamed the row in the panel (`title` is the owner's). */
  originalTitle: string | null
  /** Row key of the parent development ("cliente|titulo" normalized), or null for a top-level row. */
  parent: string | null
  /** Weight in the parent's progress, > 0 (default 1). */
  weight: number
  /** Open commitments that hold this development up (the most delayed person), or null. */
  /** `delay`: ms late (> 0 late), or null without a deadline; `late`: the same for texts, or null when on time. */
  blockedBy: { person: string; delay: number | null; late: Late | null; count: number } | null
}

export type Link = { title: string; url: string }

/** How late, for texts: minutes under an hour, hours under a day, then calendar days. */
export type Late = { unit: 'min' | 'h' | 'd'; n: number }

export type Board = {
  rows: Row[]
  /** Absolute path of the data file read (or expected). */
  file: string
  /** Problem reading the file, or null. The panel turns it into text in its language. */
  error:
    | { kind: 'missing' }
    | { kind: 'unreadable'; message: string }
    | { kind: 'too-large'; size: number; max: number }
    | null
  /** Rows left out because the file has more than the panel shows. */
  omitted: number
}

declare module 'orca' {
  interface PluginRequests {
    'progress.list': { output: Board }
    'progress.open': { input: { workspaceId: string }; output: { opened: boolean } }
    /** Sets the owner's priority for a row key, or removes it with null ("automatic"). */
    'progress.setPriority': { input: { key: string; priority: Priority | null }; output: { ok: boolean } }
    /** Sets the owner's title for a row key; null, empty or the file's title removes it. */
    'progress.setTitle': { input: { key: string; title: string | null }; output: { ok: boolean } }
    /** Commitments other people made (~/.orca/compromisos.json), read only. */
    'commitments.list': { output: import('./commitments').CommitmentsBoard }
    /** The owner's corrected request count for a commitment; null removes the correction. */
    'commitments.setRequests': { input: { id: string; count: number | null }; output: { ok: boolean } }
    /** Opens the commitments panel on one person. */
    'commitments.focus': { input: { person: string }; output: { opened: boolean } }
    'progress.focus': { input: { key: string }; output: { opened: boolean } }
  }
  interface PluginPanelEvents {
    'commitments.changed': import('./commitments').CommitmentsBoard
    'progress.changed': Board
  }
}
