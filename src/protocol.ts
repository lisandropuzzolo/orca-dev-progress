// Panel <-> worker contract. Both src/panel.tsx and src/worker.ts read it.
export type Status = 'working' | 'needs-decision' | 'waiting' | 'done'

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
}

export type Board = {
  rows: Row[]
  /** Absolute path of the data file read (or expected). */
  file: string
  /** Problem reading the file, or null. */
  error: string | null
}

declare module 'orca' {
  interface PluginRequests {
    'progress.list': { output: Board }
    'progress.open': { input: { workspaceId: string }; output: { opened: boolean } }
  }
  interface PluginPanelEvents {
    'progress.changed': Board
  }
}
