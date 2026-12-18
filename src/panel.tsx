// Sidebar panel: each development with status icon, percentage, progress bar and detail, by client.
import {
  atom,
  Badge,
  Button,
  Callout,
  EmptyState,
  Heading,
  IconButton,
  Input,
  List,
  ListItem,
  plugin,
  Progress,
  RadioGroup,
  read,
  Row,
  set,
  Skeleton,
  Stack,
  Text,
  update,
  type IconName,
  type PanelContext,
  type Tone
} from 'orca'
import type { Board, Row as DevRow, Status } from './protocol'
import { filterRows, isHidden, keyOf, pruneHidden, SORTS, sortRows, type Sort } from './view'

const STYLE: Record<Status, { icon: IconName; tone: Tone; name: string }> = {
  working: { icon: 'activity', tone: 'accent', name: 'Working' },
  'needs-decision': { icon: 'warning', tone: 'warning', name: 'Needs decision' },
  waiting: { icon: 'pause', tone: 'neutral', name: 'Waiting' },
  done: { icon: 'check', tone: 'success', name: 'Done' }
}

const board = atom<Board | null>(null)
const failure = atom<string | null>(null)
const query = atom('filter', '')
/** `persist: 'plugin'` keeps the choice across restarts. */
const sort = atom<Sort>('sort', 'client', { persist: 'plugin' })
const sortMenu = atom(false)
/** Keys (client + title) of the `done` rows the user hid. Lives only in the panel. */
const hidden = atom<string[]>('hidden', [], { persist: 'plugin' })
const showHidden = atom(false)

/** Stores the new board and prunes hidden keys that are no longer `done`. */
function receive(b: Board): void {
  set(board, b)
  if (b.error) return
  const pruned = pruneHidden(read(hidden), b.rows)
  if (pruned.length !== read(hidden).length) set(hidden, pruned)
}

function hide(r: DevRow): void {
  update(hidden, (prev) => [...prev, keyOf(r)])
}

function unhide(r: DevRow): void {
  update(hidden, (prev) => prev.filter((k) => k !== keyOf(r)))
}

async function load(): Promise<void> {
  try {
    receive(await plugin.request('progress.list'))
    set(failure, null)
  } catch (e) {
    set(failure, (e as Error).message)
  }
}

async function open(workspaceId: string): Promise<void> {
  try {
    await plugin.request('progress.open', { workspaceId })
  } catch (e) {
    set(failure, `Could not open the workspace: ${(e as Error).message}`)
  }
}

export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(plugin.on('progress.changed', receive))
  void load()
}

/** Groups by client and keeps the file order. */
function byClient(rows: readonly DevRow[]): [string, DevRow[]][] {
  const groups = new Map<string, DevRow[]>()
  for (const r of rows) groups.set(r.client, [...(groups.get(r.client) ?? []), r])
  return [...groups]
}

function Development({ row, withClient }: { row: DevRow; withClient?: boolean }) {
  const style = STYLE[row.status]
  const id = row.workspaceId
  return (
    <ListItem
      icon={style.icon}
      title={row.title}
      description={withClient ? row.client : undefined}
      // A ListItem with onPress cannot hold buttons: `done` rows open with their own button.
      onPress={id && row.status !== 'done' ? () => open(id) : undefined}
    >
      <Stack gap="xs">
        <Row justify="between">
          <Badge tone={style.tone}>{row.live ? `${style.name} · live` : style.name}</Badge>
          <Row gap="xs">
            {/* Progress takes no color: the percentage and the Badge carry the status tone. */}
            <Text size="sm" weight="semibold" tone={style.tone}>
              {`${row.progress}%`}
            </Text>
            {row.status === 'done' && id ? (
              <IconButton
                icon="open-external"
                label={`Open ${row.title}`}
                tooltip="Open workspace"
                variant="ghost"
                size="xs"
                onPress={() => open(id)}
              />
            ) : null}
            {row.status === 'done' ? (
              <IconButton
                icon="remove"
                label={`Hide ${row.title}`}
                tooltip="Hide"
                variant="ghost"
                size="xs"
                onPress={() => hide(row)}
              />
            ) : null}
          </Row>
        </Row>
        <Progress label={`Progress of ${row.title}`} labelHidden value={row.progress} />
        {row.detail ? (
          <Text muted size="xs">
            {row.detail}
          </Text>
        ) : null}
      </Stack>
    </ListItem>
  )
}

function Rows({ rows, mode }: { rows: readonly DevRow[]; mode: Sort }) {
  if (mode !== 'client') {
    return (
      <List label="Developments">
        {rows.map((r) => (
          <Development key={keyOf(r)} row={r} withClient />
        ))}
      </List>
    )
  }
  return (
    <Stack gap="md">
      {byClient(rows).map(([client, group]) => (
        <Stack gap="xs" key={client}>
          <Heading level={3}>{client}</Heading>
          <List label={client}>
            {group.map((r) => (
              <Development key={keyOf(r)} row={r} />
            ))}
          </List>
        </Stack>
      ))}
    </Stack>
  )
}

export default function Panel() {
  const b = read(board)
  const error = read(failure) ?? b?.error ?? null
  const text = read(query)
  const mode = read(sort)
  const hiddenKeys = read(hidden)
  const hiddenRows = b ? b.rows.filter((r) => isHidden(r, hiddenKeys)) : []
  const rows = b ? sortRows(filterRows(b.rows.filter((r) => !isHidden(r, hiddenKeys)), text), mode) : []
  return (
    <Stack gap="md">
      <Row justify="between">
        <Heading>Development progress</Heading>
        <Row gap="xs">
          {hiddenRows.length > 0 ? (
            <Button
              variant={read(showHidden) ? 'outline' : 'ghost'}
              size="xs"
              onPress={() => update(showHidden, (v) => !v)}
            >
              {`Hidden (${hiddenRows.length})`}
            </Button>
          ) : null}
          <IconButton
            icon="filter"
            label="Sort"
            tooltip="Sort"
            variant={read(sortMenu) ? 'outline' : 'ghost'}
            size="sm"
            onPress={() => update(sortMenu, (opened) => !opened)}
          />
          <IconButton icon="refresh" label="Refresh" variant="ghost" size="sm" onPress={load} />
        </Row>
      </Row>
      {read(sortMenu) ? (
        <RadioGroup
          label="Sort"
          value={mode}
          options={SORTS}
          onChange={(v) => {
            set(sort, v as Sort)
            set(sortMenu, false)
          }}
        />
      ) : null}
      {read(showHidden) && hiddenRows.length > 0 ? (
        <List label="Hidden">
          {hiddenRows.map((r) => (
            <ListItem key={keyOf(r)} icon="check" title={r.title} description={r.client}>
              <Button size="xs" variant="outline" onPress={() => unhide(r)}>
                Show
              </Button>
            </ListItem>
          ))}
        </List>
      ) : null}
      {error ? <Callout tone="warning" title="Data may be stale">{error}</Callout> : null}
      {b === null ? (
        <Skeleton lines={4} label="Loading developments" />
      ) : b.rows.length === 0 || (rows.length === 0 && !text.trim()) ? (
        <EmptyState icon="bar-chart-3" title="No developments" description={b.file} />
      ) : (
        <Stack gap="md">
          <Input
            label="Filter"
            labelHidden
            type="search"
            placeholder="Filter by client, title or detail"
            value={text}
            onChange={(v) => set(query, v)}
          />
          {rows.length === 0 ? (
            <Text muted size="sm">{`No development matches “${text.trim()}”.`}</Text>
          ) : (
            <Rows rows={rows} mode={mode} />
          )}
        </Stack>
      )}
    </Stack>
  )
}
