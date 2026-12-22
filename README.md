# Development progress

An [Orca](https://github.com/stablyai/orca) plugin with two sidebar panels:

- **Development progress**: the progress of each development, grouped by client, with subtasks,
  the live status of its agents, what is being done right now and how long since it moved.
  Pressing a row opens the development's workspace.
- **Commitments**: what other people committed to do for you, grouped by person, with deadlines
  (date and time), how many times you asked, their replies and your notes.

Both panels read JSON files that a person, a script or an agent keeps up to date. Two small
Python scripts (`scripts/progress.py` and `scripts/compromisos.py`) keep those files safely, so an
agent never has to read or rewrite them whole.

## Install

- In Orca, open **Settings → Plugins**, search for **Development progress** in the community
  catalog and install it.
- Or from a terminal: `orca plugin install lisandropuzzolo.dev-progress`.

Orca asks for your approval before the plugin runs (see [Access](#access)).

### Scripts (optional, for agents)

The scripts need Python 3.9 or newer and nothing else. Copy them where your agent can run them:

```bash
mkdir -p ~/.orca/bin
cp scripts/progress.py scripts/compromisos.py ~/.orca/bin/
python3 ~/.orca/bin/progress.py --help
python3 ~/.orca/bin/compromisos.py --help
```

- `progress.py` keeps `~/.orca/progreso.json` (or `$PROGRESS_FILE`). Guide: `scripts/progress.md`.
- `compromisos.py` keeps `~/.orca/compromisos.json` (or `$COMPROMISOS_FILE`). Format and rules:
  `scripts/compromisos.md`; full example: `scripts/compromisos.example.json`.
- Both write atomically under a lock, never print the whole file, and keep what you change in
  the panels (priorities, titles, request counts), which lives in separate files.
- Their tests: `python3 scripts/test_progress.py` and `python3 scripts/test_compromisos.py`
  (they run in a temporary folder and never touch your files).
- Commands, flags and field names come from the files' format (`upsert --estado trabajando`,
  `nota`, `respuesta`, …), so they keep their names; help, messages and docs are in English.

### Prompt for your agent

Paste this into the instructions of the agent that keeps the panels up to date:

```text
You keep two files that feed my Orca panels. Never read or rewrite them whole: use the scripts.

Developments (~/.orca/progreso.json), with ~/.orca/bin/progress.py:
- Start of a task: progress.py upsert 'Client|Title' --estado trabajando --progreso N
- Each step: --ahora '<verb + object, ≤60 characters>' (for example 'running the tests').
- Waiting, blocked or done: change --estado (espera | bloqueado | listo); "ahora" clears itself.
  For bloqueado, put the reason in --detalle. When I must decide: --estado necesita-decision.
- Subtasks: --padre 'client|title'. Planned date: --hasta YYYY-MM-DD.
- See the state with progress.py list or next; one row with get.

Commitments (~/.orca/compromisos.json), with ~/.orca/bin/compromisos.py:
- When someone commits to something: compromisos.py add --persona P --tarea T --vence ISO
  (or --sin-plazo), with --frena and --desarrollo 'client|title' if it holds up a development.
- Each time I ask again: remind ID --medio slack|email|jira|reunion|otro.
- Each reply: respuesta ID --texto '...' --cobertura parcial|total (total marks it done).
- When it is done without a reply: done ID.
- See the state with compromisos.py list; one commitment with get ID.

Run stats on either script now and then; if it warns, read with list/get and prune old rows.
```

## Panel controls

- **Filter**: the field above the list filters by client, title and detail (of developments and
  stages), as partial text and without case or accents: "north" finds "Northwind Traders",
  "envio" finds "Envío". When the parent or its client matches, all its stages show. When only some
  stages match, the parent shows unfolded with just those stages, so the match is in sight; it
  folds back when the filter is cleared.
- **Now** (`ahora`, ≤60 characters): what is being done right now, apart from `detalle` (the
  stable summary). While the card says "Working", it shows on the same line: "● Working · writing
  the no-shipping notice", in the working blue. It takes the room left and ends in "…"; the full
  text is in the tooltip, and on keyboard focus it unfolds. On a narrow panel the priority wraps
  below, never "ahora". A parent that derives "Working" shows its own, else the first working
  stage's text alone (the stage name only in the tooltip) and "+N stages" for others. Any other
  status hides it, and `progress.py` clears it when the status leaves "trabajando". The "Detail"
  filter field also looks in it.
- **No movement**: a working task whose row has not changed (`actualizado`) for more than N hours
  shows "no movement for 3 h" in amber beside its status. N is the plugin setting "No movement
  after (hours)", 2 by default. Only tasks (leaves) count; a parent shows the longest of its working
  stages. Rows an Orca agent is working on right now never count. A "No movement (N)" chip appears
  in the chip row while some task has none, and filters like the status chips (saved with the
  view). The status bar does not count it.
- **Filter fields**: the funnel next to ⇅ opens a menu (check boxes) to choose where the text box
  looks: client, title, detail, stage / subtask (titles of stages only), description, links (title
  or URL), status, priority (by name in English or Spanish, or the file's value) and item (number).
  With none chosen, it looks in all of them. The funnel shows how many are chosen; "Search all fields"
  clears the choice, which is saved in storage like the sort. The stage rule above still applies,
  and the status chips do not change.
  When no row is left, the panel says so.
- **Sort** (⇅, next to refresh): by client, by urgency (`needs-decision`, `working`, `waiting`,
  `done`), by priority (highest first, ties by urgency), by progress high to low, or low to high.
  The choice is kept in the plugin's storage.
- **Status chips**: one per status, with counters; several can be on at once (combined with the
  text filter). The selection is kept in the plugin's storage.
- **Priority**: each row has a mark and a select with Jira's five levels (Highest ▲▲, High ▲,
  Medium =, Low ▼, Lowest ▼▼) or "auto", which follows the file. The arrows tell the levels apart
  without relying on color. See [Priority](#priority).
- **Rename**: double-click a title, press F2 on it or press the pencil (✎) to edit it in place.
  Enter or leaving the field saves, Escape cancels. Up to 100 characters; empty or equal to the
  file's title goes back to the file's title. A renamed row shows a `*` whose tooltip has the
  original title, and the text filter finds it by either title. See [Owner title](#owner-title).
- **Age**: each row shows how long ago it changed ("3 d ago"), from `updated` / `actualizado`,
  computed when the panel draws. Rows that are not `done` and unchanged for more than 7 days are
  marked "stale".
- **Hide**: `done` rows have a "Hide" button. Hidden rows are kept in the plugin's storage (client + title)
  and the data file does not change. "Hidden (n)" lists them so you can show them again. A hidden
  row that is no longer `done` shows again by itself.
- **Colors**: the panel is HTML (`src/panel.html`), so it sets real colors. `needs-decision` is a
  dot and text in Orca's own orange (`--agent-question`: orange 500 dark / 600 light; text orange
  300 dark / 700 light), picked by the `light`/`dark` class Orca puts on `<html>`. Progress bars:
  `done` green, `working` blue, `needs-decision` orange, `waiting` the theme's muted color.
  Everything else comes from the `--orca-*` variables.

## Language

The panel follows Orca's UI language (`env.locale`): Spanish for `es` and any `es-*`, English
otherwise. Orca does not share its translations with plugins, so every text lives in
`src/i18n.ts`. Edit that file to change a wording or add a language.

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
      "workspace": "acme-checkout",
      "links": [
        { "title": "ABC-123 Ticket", "url": "https://tracker.example.com/browse/ABC-123" },
        { "title": "Design doc", "url": "https://docs.example.com/checkout" }
      ]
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
- `links`: optional list of `{ "title", "url" }` (tickets, documents). Only `http:` and `https:`
  URLs are kept; items without a title or with any other URL are dropped. At most 20 per
  development; titles are cut to 120 characters. Titles are shown as text, never as HTML.

  When a development has links, its detail line gets an arrow (▸). Pressing it opens the list (▾)
  and pressing it again closes it; with no detail it reads "Links (n)". Pressing a link opens it in
  the browser. Orca may ask you to confirm each new host the first time: the manifest has no field
  to pre-allow hosts.
- `priority`: `highest`, `high`, `medium`, `low` or `lowest` (Spanish `prioridad`: `maxima`,
  `alta`, `media`, `baja`, `minima`; case and accents do not matter). Optional;
  no value means medium.
- `updated`: ISO 8601 date of the last change (Spanish `actualizado`). Optional; drives the age.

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
| `links`          | `enlaces`            |
| `links[].title`  | `enlaces[].titulo`   |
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

## Priority

Two people set it, and the owner wins:

- The writer of the data file (for example an agent running `progress.py upsert --prioridad alta`)
  sets `priority` / `prioridad` in each row.
- The owner sets it in the panel. The panel never writes the data file: the worker keeps the
  owner's choices in `~/.orca/progreso.prioridad.json`, written atomically (temporary file +
  rename in the same folder):

  ```json
  { "prioridades": { "acme store|checkout redesign": "alta" } }
  ```

  Choosing "auto" removes the key.

Five levels, like Jira's defaults, highest first: `maxima` / `highest`, `alta` / `high`,
`media` / `medium` (default), `baja` / `low`, `minima` / `lowest`. The files store the Spanish
names; the older `alta`, `media` and `baja` keep their meaning, and an unknown value reads as medium.

Effective priority = the owner's, else the file's, else medium. The key is `cliente|titulo`
normalized (lowercase, no accents, single spaces), the same as `progress.py`. `src/key-vectors.json`
holds test vectors that the panel tests and `progress.py`'s tests both check; keep the copy next to
`progress.py` identical.

## Owner title

The owner's title is an override, like the priority: the data file's row does not change, and the
row key (`cliente|titulo`) keeps using the file's title. The worker saves it in the same owner
file, atomically, keeping its other keys:

```json
{
  "prioridades": { "acme store|checkout redesign": "alta" },
  "titulos": { "acme store|checkout redesign": "New payment flow" }
}
```

`progress.py` shows it in `list` and `next` as `File title (dueño: Owner title)*`, adds
`titulo_dueno` to `get`, and never looks rows up by it: when a key uses the owner's title by
mistake, the error suggests the right key. `prune`, `upsert` and `remove` drop owner titles of rows
that no longer exist.

## Subtasks

A row can name a parent with `parent` (Spanish `padre`: the parent's row key, `client|title`
normalized) and a `weight` (`peso`, > 0, default 1). Up to three task levels: development, stage,
sub-stage. Rows without a parent look exactly as before.

- A parent's % is the weighted average of its stages (`done` counts 100). When the parent has its
  own stored progress > 0, that work counts as one more stage, shown as "(own work)".
- Its status is the worst of its stages: needs-decision > blocked > working > waiting > done. Its
  priority is the highest of its stages and is not editable on the parent.
- The card shows "N of M stages done" and how many stages are in each other status. Parents start
  folded; the stages open inside the card, each with everything a task has.
- Links: the parent shows its own and its stages' links (one per URL), the inherited ones marked
  "↳ from <stage>".
- "Needs you" and "held up by" go up to the parent, with "+N" when more than one stage has them;
  the first stage's item number shows as text.
- Filters, sort and hide work on every level: a parent shows when it or any stage matches. Hiding
  done stages does not change the parent's %.
- The status chips and the status bar count tasks only (rows without stages).
- Cycles, missing parents and rows deeper than three levels show as top-level rows.

## Description

An optional `description` (Spanish `descripcion`) in Markdown, up to 2000 characters, per row
(parents and stages too). The card shows a folded "Description" toggle; when open, it renders
headings, lists, bold, italic, inline code, code blocks and http(s) links. There is no raw HTML:
everything is escaped, and links open in the browser only when they are http(s)
(`src/markdown.ts`, tested against XSS). Rows without it look as before.

## Blocked and planned date

- Status `blocked` (Spanish `bloqueado`): something or someone outside holds it up; the reason goes
  in the detail. Red stripe and its own chip.
- `due` (Spanish `hasta`), `YYYY-MM-DD`: planned date, shown on the card, red when past and not done.

## Commitments panel

The "Commitments" panel reads `~/.orca/compromisos.json` (or `COMPROMISOS_FILE`), kept by an agent
with `scripts/compromisos.py`; the panel never writes it. Format and rules: `scripts/compromisos.md`.

- Open commitments grouped by person, with on-time %, average delay and asks per task; the most
  blocking and most delayed first. Filters: a text field (person, task and development, partial,
  without case or accents), person, overdue, holding something up.
- Deadlines have a date and a time (`venceEl`, ISO with zone; an old bare date means the end of
  that day). Open cards say "due in 25 min", "due in 3 h", "due today 4:00 PM", "due tomorrow
  10:00 AM" or "due Dec 24" (with the time unless it is the end of the day), and redraw every
  minute. Late ones say "2 h late" or "3 days late" (minutes under an hour, hours under a day,
  calendar days after that), in red; only late ones are red. What is due within 4 h is in bold. Done late: "done 3 h late";
  under late or done cards, "was due Dec 18". An average delay under a day shows in hours. Sorting, the "Overdue" chip, on-time %
  and average delay use the full date and time (on time = done at or before the deadline).
- Sort menu (⇅), saved: by delay (default: blocking first, then most late, then nearest due date,
  no deadline last), newest or oldest request, due date, most asked, days without a reply, person
  A-Z, status. Orders
  apply inside each person's group; "person" orders the groups. A "Done" chip also shows the
  commitments already done.
- Each person is a folding group: the heading shows the name, pending count and late count (red,
  only when there are any), with the on-time numbers on the line below. Pressing it (or Enter or
  Space) folds or unfolds that person's cards; folded people are remembered in storage, and people
  no longer in the file are forgotten. Groups start unfolded. A filter that leaves a person with
  nothing hides the group.
- Dated notes (`notas`, Markdown, ≤500 characters each, at most 30) record what the person
  answered; the card shows them folded under "Notes (N)", newest first, rendered with the same safe
  Markdown renderer as descriptions.
- Replies (`respuestas`: date, channel, Markdown text, optional link, partial or total coverage, at
  most 30) show folded under "Replies (N)", newest first, with a partial/total chip and an "open"
  link. The card says "last reply N d ago" or "no reply"; the person heading adds "replies in ~N d" (request to first reply) when there is data. "Days without a reply" sorts by days since the
  last reply, or since the last ask when there was none.
- The owner corrects how many times something was asked for; that goes to
  `compromisos.correcciones.json`, next to the data file.
- Development cards with open commitments show "Held up by <person> · 3 h late" (hours under a
  day, days after). Pressing it shows that person in the Commitments panel.
- The other way: on a commitment card, the development it holds up ("Holds up: X") is a link to
  its row in Development progress: parents unfold, filters that hide it clear, the row scrolls into
  view and flashes briefly. A development no longer in the progress file shows dimmed, without a
  link.
- Plugins cannot open panels, so these links do not open the other panel: they show the person or
  the row there right away when that panel is open, or as soon as you open it.

## Status bar

A bell item shows "N need you" (in Orca's language) while some development needs a decision, with
up to 5 titles in its tooltip, and hides when there are none. The worker refreshes it when the
files change, when an agent's status changes, and every 30 seconds as a backup.

## Access

The plugin is `trusted-worker` and asks for:

- `workspace:read`: list workspaces and their agent status.
- `agent:read`: hear agent status changes.
- `workspace:write`: only to call `workspace.open` when you press a row.
- `settings:own`: read the "No movement after (hours)" setting.
- `storage:own`: keep your view (filters, sort, folded groups, hidden rows) and the links between
  the two panels.

It reads `~/.orca/` only. It writes only the files that keep what you change in the panels: the
priority and title overrides next to the progress file, and the request-count corrections next to
the commitments file. It never writes the data files the agent keeps.

No network access and no npm dependencies.

## Development

- `orca plugin dev watch . --check --json`: loads the plugin. The first time it asks for approval.
- `orca plugin test . --json`: panel model, view and worker tests. `src/panel-model.ts` renders
  the panel's HTML from its state; `src/panel-main.ts` wires it to the DOM and to Orca.
- `orca plugin check . --json`: validates and runs the worker (it does not draw HTML panels).
- `orca plugin validate . --json`: validates the manifest.
- `npx -p typescript tsc -p . --noEmit`: type check. `src/node.d.ts` declares the Node types the
  worker uses.

## License

MIT. See [LICENSE](LICENSE).
