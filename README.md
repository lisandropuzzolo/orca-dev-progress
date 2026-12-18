# Development progress

An [Orca](https://github.com/stablyai/orca) plugin: a sidebar panel with the progress of each
development, grouped by client. Each row shows its status, title, percentage, a progress bar and a
detail line. Pressing a title opens the development's workspace.

The panel reads a JSON file that a person, a script or an agent keeps up to date. It never writes
that file.

## Install

- In Orca, open **Settings → Plugins**, search for **Development progress** in the community
  catalog and install it.
- Or from a terminal: `orca plugin install lisandropuzzolo.dev-progress`.

Orca asks for your approval before the plugin runs. It is a `trusted-worker` plugin (its worker is
a Node process on your machine) and asks for:

| Capability        | What it is used for                                                         |
| ----------------- | --------------------------------------------------------------------------- |
| `workspace:read`  | List your workspaces and their agent status, to show live status per row.  |
| `agent:read`      | Hear agent status changes, to keep that live status current.               |
| `workspace:write` | Open a development's workspace when you press its title. Nothing else.     |
| `storage:own`     | Keep your preferences: sort order, status filter, hidden rows, language.  |

No network access and no npm dependencies. Links open in your browser only when you press them,
and Orca asks you to confirm each new host the first time.

## Panel

- **Filter**: the field above the list filters by client, title (yours or the file's) and detail,
  case-insensitive.
- **Status chips**: one per status, with counters; several can be on at once, combined with the
  text filter. "Clear" turns them off.
- **Sort** (⇅): by client, by urgency (`needs-decision`, `working`, `waiting`, `done`), by priority
  (highest first, ties by urgency), or by progress, high to low or low to high.
- **Priority**: each row has a mark and a select with Jira's five levels (Highest ▲▲, High ▲,
  Medium =, Low ▼, Lowest ▼▼) or "auto", which follows the file. See [Priority](#priority).
- **Rename**: double-click a title, press F2 on it or press the pencil (✎) to edit it in place.
  Enter or leaving the field saves, Escape cancels. Up to 100 characters; empty or the file's title
  goes back to the file's title. A renamed row shows a `*` whose tooltip has the original title.
- **Links**: when a development has links, its detail line gets an arrow (▸). Pressing it opens the
  list (▾); pressing a link opens it in the browser.
- **Age**: each row shows how long ago it changed ("3 d ago"). Rows that are not `done` and have not
  changed for more than 7 days are marked "stale".
- **Hide**: `done` rows have a "✓ Hide" button. "Hidden (n)" lists them so you can show them
  again. A hidden row that is no longer `done` shows again by itself.
- **Needs you**: `needs-decision` rows show an orange dot and "Needs you", in Orca's own orange
  (light and dark theme). A related item number, if any, shows as text.
- **Status bar**: a bell shows "N need you" while some development needs a decision, with up to 5
  titles in its tooltip, and hides when there are none.
- **Live status**: when a development's workspace has an active agent, its status overrides the
  file: an agent that is blocked, waiting or asking for permission shows as `needs-decision`; a
  working agent shows as `working`. The row says "live".
- **Language**: English, or Spanish when Orca's UI language is `es` or `es-*`. All texts are in
  `src/i18n.ts`.

## Data file

The worker reads `~/.orca/progress.json`. When that file does not exist, it reads
`~/.orca/progreso.json` (the Spanish name). It watches `~/.orca/` and refreshes the panel when the
file changes, and every 30 seconds as a backup.

```json
{
  "developments": [
    {
      "client": "Acme Store",
      "title": "Checkout redesign",
      "status": "working",
      "progress": 65,
      "detail": "Syncs stock with the inventory service",
      "workspace": "acme-checkout",
      "priority": "high",
      "updated": "2026-12-18T10:30:00Z",
      "item": 123,
      "links": [
        { "title": "ABC-123 Ticket", "url": "https://tracker.example.com/browse/ABC-123" },
        { "title": "Design doc", "url": "https://docs.example.com/checkout" }
      ]
    }
  ]
}
```

| Field       | Meaning                                                                                  |
| ----------- | ---------------------------------------------------------------------------------------- |
| `client`    | Client name. Groups the rows, in file order.                                             |
| `title`     | Required. A row without a title is dropped.                                              |
| `status`    | `working`, `needs-decision`, `waiting` or `done`. Any other value reads as `waiting`.    |
| `progress`  | 0 to 100. Rounded and clamped to that range.                                             |
| `detail`    | Short text. Optional.                                                                    |
| `workspace` | The development's Orca workspace: id, name, branch, path or folder name. Optional.      |
| `priority`  | `highest`, `high`, `medium`, `low` or `lowest`. Optional; missing or unknown is medium.  |
| `updated`   | ISO 8601 date of the last change. Optional; drives the age.                              |
| `item`      | A related item number (for example a ticket), shown as text. Optional.                  |
| `links`     | List of `{ "title", "url" }`. Only `http:` and `https:` URLs; at most 20; titles cut to 120 characters. |

Limits: the worker does not read files over 512 KB (the panel says so), and shows at most 200 rows.
All text from the file is shown as text, never as HTML.

### Spanish aliases

The Spanish schema works too, in either file name:

| English          | Spanish            | English values                                   | Spanish values                                  |
| ---------------- | ------------------ | ------------------------------------------------ | ----------------------------------------------- |
| `developments`   | `desarrollos`      |                                                  |                                                 |
| `client`         | `cliente`          |                                                  |                                                 |
| `title`          | `titulo`           |                                                  |                                                 |
| `status`         | `estado`           | `working`, `needs-decision`, `waiting`, `done`   | `trabajando`, `necesita-decision`, `espera`, `listo` |
| `progress`       | `progreso`         |                                                  |                                                 |
| `detail`         | `detalle`          |                                                  |                                                 |
| `priority`       | `prioridad`        | `highest`, `high`, `medium`, `low`, `lowest`     | `maxima`, `alta`, `media`, `baja`, `minima`     |
| `updated`        | `actualizado`      |                                                  |                                                 |
| `links`          | `enlaces`          | `{ "title", "url" }`                             | `{ "titulo", "url" }`                           |

Priority values ignore case and accents (`Máxima` works).

## Priority

Five levels, like Jira's defaults, highest first: highest, high, medium (default), low, lowest.

- The writer of the data file sets `priority` in each row.
- You set it in the panel. Your choice wins over the file's: effective priority = yours, else the
  file's, else medium. "auto" removes your choice.

## Owner overrides file

What you set in the panel (priority and title) is saved in the **owner overrides file**,
`~/.orca/progreso.prioridad.json`, next to the data file. The panel never writes the data file.
The worker writes the overrides file atomically (a temporary file, then rename) and keeps any other
keys in it. A missing or broken file is ignored.

```json
{
  "prioridades": { "acme store|checkout redesign": "alta" },
  "titulos": { "acme store|checkout redesign": "New payment flow" }
}
```

- Values in `prioridades` use the Spanish names (`maxima`, `alta`, `media`, `baja`, `minima`);
  the English ones are accepted too.
- Titles are cut to 100 characters.
- The key is `client|title` from the data file, normalized: lowercase, accents removed, single
  spaces. Your title never changes the key. `src/key-vectors.json` has examples; any tool that
  writes this file must compute the same keys.

## Tell your bot

Paste this into the instructions of the agent or script that keeps the file up to date:

```text
You keep a progress file for the "Development progress" panel in Orca.

File: ~/.orca/progress.json (UTF-8 JSON). Shape:
{"developments":[{"client":"Acme Store","title":"Checkout redesign","status":"working",
 "progress":65,"detail":"Waiting for QA","workspace":"acme-checkout","priority":"high",
 "updated":"2026-12-18T10:30:00Z","links":[{"title":"ABC-123 Ticket",
 "url":"https://tracker.example.com/browse/ABC-123"}]}]}

Rules:
- status: working | needs-decision | waiting | done. Use needs-decision only when a person must
  decide something.
- progress: integer 0-100. priority: highest | high | medium | low | lowest (default medium).
- Set "updated" to the current ISO 8601 time on every row you change.
- Keep it short: detail up to 120 characters, at most 5 links per row (http/https only),
  titles up to 100 characters.
- Keep the file small: remove "done" rows older than 2 days, and keep about 60 rows at most.
- Change only the rows that changed. Never rewrite rows you did not touch.
- Write atomically: write the whole JSON to a temporary file in ~/.orca/, then rename it over
  ~/.orca/progress.json. Never write the file in place.
- Do not edit ~/.orca/progreso.prioridad.json: it holds the owner's priorities and titles.
  Read it to respect them: its "prioridades" map ("client|title" normalized -> maxima | alta |
  media | baja | minima) wins over your "priority". Keep using the file's own title in "title".
- What to work on next: rows in working or waiting, highest effective priority first, working
  before waiting, then the oldest "updated" first. Never pick done rows.
```

## Development

- `orca plugin dev watch . --check --json`: loads the plugin. The first time it asks for approval.
- `orca plugin test . --json`: tests. `src/panel-model.ts` renders the panel's HTML from its
  state; `src/panel-main.ts` wires it to the DOM and to Orca.
- `orca plugin check . --json` and `orca plugin validate . --json`.
- `npx -p typescript tsc -p . --noEmit`: type check. `src/node.d.ts` declares the Node types the
  worker uses.

## License

MIT. See [LICENSE](LICENSE).
