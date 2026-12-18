// `orca plugin check` draws the panel once per scenario, with the real worker on a stand-in
// host. The scenarios fix the worker's answer so they do not depend on ~/.orca.
import { defineCheck } from 'orca/testing'
import type { Board } from './protocol'

const FILE = '/home/user/.orca/progress.json'

const full: Board = {
  file: FILE,
  error: null,
  rows: [
    { client: 'Acme Store', title: 'Checkout redesign', status: 'working', live: true, progress: 65, detail: 'Syncs stock with the inventory service', workspaceId: 'ws-1' },
    { client: 'Acme Store', title: 'Sales report', status: 'waiting', live: false, progress: 30, detail: 'Waiting for sample data', workspaceId: null },
    { client: 'Globex', title: 'New payment flow', status: 'needs-decision', live: true, progress: 80, detail: 'Pick the default payment method', workspaceId: 'ws-2' },
    { client: 'Initech', title: 'B2B catalog', status: 'done', live: false, progress: 100, detail: 'Live in production', workspaceId: 'ws-3' }
  ]
}

export default defineCheck({
  full: { requests: { 'progress.list': () => full } },
  empty: { requests: { 'progress.list': () => ({ file: FILE, error: `${FILE} does not exist`, rows: [] }) } }
})
