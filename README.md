# Development progress

An [Orca](https://github.com/stablyai/orca) plugin: a sidebar panel with the progress of each
development, grouped by client. Each row shows a status icon, the title, a percentage, a progress
bar and a detail line. Pressing a row opens the development's workspace.

## Panel controls

- **Filter**: the field above the list filters by client, title and detail, case-insensitive.
  When no row is left, the panel says so.
- **Sort** (filter icon, next to refresh): by client, by urgency (`needs-decision`, `working`,
  `waiting`, `done`), by progress high to low, or low to high. The choice is kept across restarts.
  Orca has no menu component, so the icon opens a list of options.
- **Hide**: `done` rows have a "Hide" button. Hidden rows are kept in the panel (client + title)
  and the data file does not change. "Hidden (n)" lists them so you can show them again. A hidden
  row that is no longer `done` shows again by itself.
- **Colors**: `Progress` takes no color. The status colors the `Badge` and the percentage with the
  theme tones: `done` success, `working` accent, `needs-decision` warning, `waiting` neutral.

## Data file

A person, script or agent writes a shared JSON file. The worker reads, in this order:

1. `~/.orca/progress.json` (canonical)
2. `~/.orca/progreso.json`, only when the first one does not exist

The worker runs as a Node process with the user's access, so it reads the file directly with
`node:fs`. It watches `~/.orca/` and refreshes the panel when the file changes.

### Format

```json
{
  "developments": [
    {
      "client": "Acme Store",
      "title": "Checkout redesign",
      "status": "working",
      "progress": 65,
      "detail": "Syncs stock with the inventory service",
      "workspace": "acme-checkout"
    }
  ]
}
```

- `client`: client name. Groups the rows, in file order.
- `title`: required. A row without a title is dropped.
- `status`: `working`, `needs-decision`, `waiting` or `done`. Any other value reads as `waiting`.
- `progress`: number from 0 to 100. It is rounded and clamped to that range.
- `detail`: short text. Optional.
- `workspace`: the development's Orca workspace. Takes an id, name, branch, path or folder name.
  Optional; without it the row has no live status and opens nothing.

### Spanish aliases

The older Spanish schema still works, in either file:

| English          | Spanish (alias)      |
| ---------------- | -------------------- |
| `developments`   | `desarrollos`        |
| `client`         | `cliente`            |
| `title`          | `titulo`             |
| `status`         | `estado`             |
| `progress`       | `progreso`           |
| `detail`         | `detalle`            |
| `working`        | `trabajando`         |
| `needs-decision` | `necesita-decision`  |
| `waiting`        | `espera`             |
| `done`           | `listo`              |

### Live status

When the development's workspace has an active agent, that status overrides the file:

- agent `blocked`, `waiting` or asking for permission → `needs-decision`
- agent `working` → `working`

It comes from `workspace.list` (with `includeStatus`) and the `agent.status.changed` event. The row
shows "live" next to the status when it comes from Orca.

### Writing the file

1. Write the whole file to `~/.orca/progress.json` with the shape above.
2. Use `status` = `working` | `needs-decision` | `waiting` | `done`, `progress` as an integer from
   0 to 100, and the Orca workspace name or branch in `workspace`.
3. Write to a `.tmp` file first and then `mv` it into place: the panel refreshes by itself.

## Access

The plugin is `trusted-worker` and asks for:

- `workspace:read`: list workspaces and their agent status.
- `agent:read`: hear agent status changes.
- `workspace:write`: only to call `workspace.open` when you press a row.

No network access and no npm dependencies.

## Development

- `orca plugin dev watch . --check --json`: loads the plugin. The first time it asks for approval.
- `orca plugin test . --json`: panel, view and worker tests.
- `orca plugin check . --json`: draws the panel with the scenarios in `src/panel.check.ts`.
- `orca plugin validate . --json`: validates the manifest.
- `npx -p typescript tsc -p . --noEmit`: type check. `src/node.d.ts` declares the Node types the
  worker uses.

## License

MIT. See [LICENSE](LICENSE).
