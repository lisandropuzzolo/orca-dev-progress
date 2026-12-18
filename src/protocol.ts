// Panel <-> worker contract. Both src/panel.tsx and src/worker.ts read it.
export type Status = 'working' | 'needs-decision' | 'waiting' | 'done'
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
  /** `workspace.list` id of the development's workspace, or null when none matched. */
  workspaceId: string | null
  /** A related item number (for example a ticket that holds the pending decision), or null. */
  item: number | null
  /** Related links (tickets, documents), already validated: http(s) only, at most 20. */
  links: Link[]
  /** When the row last changed in the file (ISO 8601), or null. */
  updated: string | null
  /** "cliente|titulo" normalized: the key of the owner overrides file. */
  key: string
  /** Effective priority: the owner's override, else the file's, else medium. */
  priority: Priority
  /** The owner's override from the panel, or null. */
  priorityOverride: Priority | null
  /** The priority written in the data file, or null. */
  filePriority: Priority | null
  /** The data file's title when the owner renamed the row in the panel (`title` is the owner's). */
  originalTitle: string | null
}

export type Link = { title: string; url: string }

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
  }
  interface PluginPanelEvents {
    'progress.changed': Board
  }
}
