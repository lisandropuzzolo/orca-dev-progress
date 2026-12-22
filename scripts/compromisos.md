# The `~/.orca/compromisos.json` format

Commitments other people made to the owner. An agent keeps the file with `compromisos.py`. The
"Commitments" panel only reads it; it never writes it.

Full example: `compromisos.example.json` (in this folder). Field names, values and commands are
part of the format, so they keep their names.

## Root

| Field         | Type   | Rule                                                                         |
| ------------- | ------ | ---------------------------------------------------------------------------- |
| `version`     | number | `1`. Goes up if the format changes.                                          |
| `compromisos` | list   | One object per commitment. Open ones and the ones closed in the last 90 days. |
| `totales`     | object | Per person summary of closed commitments already pruned. Key: normalized person. |

## Commitment

| Field          | Type                    | Rule                                                                                        |
| -------------- | ----------------------- | ------------------------------------------------------------------------------------------- |
| `id`           | text                    | `c-YYYYMMDD-N`. Unique. The script makes it; it is never reused or changed.                 |
| `persona`      | text                    | Who committed. Up to 60 characters. Grouped by its normalized form.                        |
| `tarea`        | text                    | What they have to do. Up to 120 characters.                                                |
| `desarrollo`   | text or null            | Key of a `progreso.json` row: `client|title` normalized (lowercase, no accents, single spaces). |
| `pedidoEl`     | ISO date-time           | First time it was asked for. Equal to `pedidos[0]`.                                        |
| `plazoDias`    | integer ≥ 0 or null     | Derived from `venceEl` (calendar days from `pedidoEl`), for compatibility only.            |
| `venceEl`      | ISO date-time or null   | When it is due, with zone (`2026-12-21T16:00:00-03:00`). `null` = no deadline. See "Deadline". |
| `estado`       | `abierto` \| `hecho`    | Open or done.                                                                               |
| `hechoEl`      | ISO date-time or null   | When it was done. `null` while open.                                                        |
| `pedidos`      | list of objects         | Each time it was asked for, in order: `{"fecha", "medio", "enlace"?}`. `pedidos[0].fecha` = `pedidoEl`. |
| `pedidosExtra` | integer, optional       | Old requests no longer stored (cap 30), only counted.                                      |
| `frena`        | boolean                 | `true` when it holds up a development or other work.                                       |
| `paraQue`      | text or null            | What it is for. Up to 200 characters.                                                      |
| `consecuencia` | text or null            | What happens if it is not done. Up to 200 characters.                                      |
| `enlaces`      | list                    | `{"titulo", "url"}`: tickets, tasks, documents. Up to 10; http/https only; title ≤100.     |
| `notas`        | list, optional          | `{"fecha", "texto"}`: what the person said over time. See "Notes".                         |
| `respuestas`   | list, optional          | The person's replies, with channel and coverage. See "Replies".                            |

### Notes

- Each note has its own date (`YYYY-MM-DD` or ISO date-time) and Markdown text up to 500
  characters. They are appended; earlier ones are never rewritten.
- Up to 30 notes per commitment. Past that, `nota` is refused with a warning: fix one with
  `set-nota` or remove one with `quitar-nota` (simplest: there is no automatic summary).
- `compromisos.py nota ID --texto '…' [--fecha YYYY-MM-DD]` (or `--texto-file FILE.md`); the date
  defaults to today. `set-nota ID N` fixes and `quitar-nota ID N` removes note N (1 = the first
  added; `get` numbers them). `list` only marks `[N notes]`. They go away with the commitment.
- The panel shows them under a folded "Notes (N)", newest first, with their date.

### Deadline

- `venceEl` is the source: date and time with zone. `plazoDias` no longer rules; the script derives it.
- An old date-only `venceEl` (`YYYY-MM-DD`) is due at the end of that day: 23:59:59 local time.
  Existing data keeps working without a migration.
- `add --vence 2026-12-21T16:00` (local time without a zone). `--vence YYYY-MM-DD` = the end of that
  day. `--plazo N` stays as a shortcut: due N days after `pedidoEl`, at the same time.
  `--sin-plazo` = no deadline.
- `set ID --vence …`, `set ID --plazo N` or `set ID --sin-plazo` change it.
- `set-pedido` does not move `venceEl`.

### Replies

A reply is data: when they answered, through which channel and how much it covered. Notes stay
as the owner's free text.

| Field       | Rule                                                                                     |
| ----------- | ---------------------------------------------------------------------------------------- |
| `fecha`     | ISO date-time with zone, or `YYYY-MM-DD`.                                                |
| `medio`     | The same values as in "Request". `null` = unknown.                                       |
| `texto`     | Markdown, up to 500 characters.                                                          |
| `enlace`    | Optional: http(s) URL of the reply.                                                      |
| `cobertura` | `parcial` (partial) or `total`.                                                          |

- Up to 30 replies per commitment. Past that, `respuesta` is refused with a warning, as notes are.
- `compromisos.py respuesta ID --texto '…' --cobertura parcial|total [--medio M] [--enlace URL]
  [--fecha ISO]` (or `--texto-file FILE.md`); the date defaults to now.
- `--cobertura total` marks the commitment done (`estado: "hecho"`, `hechoEl` = the reply's date)
  in the same write. If it was already done, it only appends the reply.
- `set-respuesta ID N` fixes and `quitar-respuesta ID N` removes reply N (1 = the first added;
  `get` numbers them). Fixing to `total` also marks it done; removing a reply never reopens it.
- `list` marks `[N replies, last N d ago]`. They go away with the commitment.
- A file without `respuestas` looks as before.

### Request

| Field    | Rule                                                                                        |
| -------- | ------------------------------------------------------------------------------------------- |
| `fecha`  | ISO date-time with zone.                                                                    |
| `medio`  | `slack`, `email`, `jira`, `reunion` (meeting), `otro` (other), or a short text (≤20). `null` = unknown. |
| `enlace` | Optional: http(s) URL of the request (chat message, email, ticket).                        |

Compatibility: the old format (`"pedidos"` as a list of dates) still reads; each date counts as a
request with an unknown channel. The script moves the row to the new format when it touches it
(`remind`, `done`, `set`); rows it does not touch stay as they are.

Date-times carry a time zone (`2026-12-16T10:00:00-03:00`). Calculations by day use the local date.

## Calculations (the same in the script and in the panel)

- **Lateness** (only with `venceEl`), with date and time:
  - open: now − `venceEl`;
  - done: `hechoEl` − `venceEl`.
  - Above 0 = late. 0 or less = on time (done on time = `hechoEl` <= `venceEl`).
  - Shown in minutes under 1 h, in hours under 1 day and, from there on, in calendar days (local
    date of the end − local date of `venceEl`; so an old date-only `venceEl` gives the same days
    as before).
  - For averages and `totales.atrasoDias`: those calendar days; under a day, the fraction
    (hours ÷ 24). `atrasoDias` can have decimals.
- **Overdue**: open, with `venceEl` and lateness > 0.
- **Panel text** (open, not due yet): "due in 25 min" (under 1 h), "due in 3 h" (under 4 h),
  "due today 4:00 PM", "due tomorrow 10:00 AM" (within 24 h) and, further on, "due Dec 24" with the
  time unless it is due at the end of the day. Late: "2 h late", "3 days late", in red. Only what
  is late is red; what is due within 4 h is bold. Done late: "done 3 h late". Below, on late and
  done cards: "was due Dec 18". The header's average delay shows in hours when under a day.
- **Effective requests**: the owner's correction if any (see below); else
  `len(pedidos) + pedidosExtra`.
- **Person header** (commitments in the list + that person's `totales`):
  - % done on time = closed on time ÷ closed with a deadline.
  - Average delay = sum of positive late days of closed ones with a deadline ÷ closed with a deadline.
  - Average requests per task = effective requests ÷ tasks (open and closed).
  - Open ones count neither in % nor in average delay; they do count in average requests.
  - Average reply time = days between the local date of `pedidoEl` and that of the first reply,
    averaged over the commitments in the list that have replies. Without replies, not shown.
    `totales` does not keep it.
- **Days without a reply**: today − local date of the last reply; if there never was one, today −
  local date of the last request.
- **Default order ("By delay")**: what `frena` first; then the most late (date and time); then the
  ones not due yet, soonest first; no deadline last; on a tie, the oldest request.
- **Other panel orders** (⇅ menu, saved like the developments panel's): newest or oldest request
  first (`pedidoEl`), due date (`venceEl` with time, no deadline last), most asked first
  (effective requests), days without a reply (most first), person A-Z and status (open, then done;
  the "Done" chip shows the done ones the file still keeps). Each order sorts inside each person's
  group and falls back to the default order on a tie. "By person" orders the groups A-Z; with the
  others, the group with the first commitment goes first. In every order, done ones go after open ones.

## Closed ones and size

- A `hecho` commitment stays 90 days from `hechoEl`.
- Then `prune` removes it and adds its numbers to `totales[persona]`:
  `tareas`, `conPlazo`, `enPlazo`, `atrasoDias` (positive only), `pedidos` (effective) and
  `hasta` (the newest `hechoEl` pruned).
- Each `add`, `remind` and `done` runs that same `prune`.
- Write limits (cut with a warning, never fails): `persona` 60 characters, `tarea` 120,
  `paraQue` and `consecuencia` 200, `enlaces` 10 (title 100), `medio` 20, `pedidos` 30 kept
  (the first and the newest; the rest adds up in `pedidosExtra`).
- To review one commitment without listing all of them: `compromisos.py get ID`.

## Corrections

- `compromisos.py set-pedido ID N [--fecha ISO] [--medio M] [--enlace-pedido URL | --sin-enlace-pedido]`:
  fixes request N (1 = the first). Requests stay sorted by date and `pedidoEl` is always the
  first; `venceEl` does not move and `plazoDias` is derived again. The row moves to the new format.
  Requests only counted in `pedidosExtra` cannot be fixed.
- `compromisos.py remove ID --si`: removes a commitment entered by mistake and the owner's
  correction in `compromisos.correcciones.json`. Without `--si` it does nothing (no removals by
  accident). It does not touch `totales`.

## The owner's correction

The owner corrects the number of requests from the panel. It is kept apart, in
`~/.orca/compromisos.correcciones.json`; the agent's file does not change:

```json
{ "pedidos": { "c-20261216-1": 3 } }
```

- Key: the commitment's `id`. Value: integer ≥ 1.
- The panel writes this file atomically (temporary file + rename), keeping other keys.
- `prune` removes corrections of ids that no longer exist.
- If missing or broken, it is ignored.

## Notes for later

- `desarrollo` is an opaque key: the panel compares it whole with the row's. A subtask's key can
  extend its development's (for example `client|title/subtask`) without changing this format.
- Unknown fields are kept on rewrite: they can be added without breaking the script.

## Token cost: `stats`

`compromisos.py stats` measures what reading the data costs. Read only.

- Whole file, `list` output and per commitment: bytes and estimated tokens.
- Estimated tokens = characters / 4. A rough figure for JSON text; good enough to compare and
  follow trends.
- Shows the average per commitment and the 5 heaviest.
- Threshold: warns on stderr when the file goes over ~8000 tokens (about 32 KB). Past that, an
  agent that reads the whole file every turn spends too much context: read with `list` or `get`,
  and prune or shorten the heaviest commitments (notes, replies, links).
