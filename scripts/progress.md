# Keeping `~/.orca/progreso.json` (guide for the agent)

The "Development progress" panel reads this file. Do not read or rewrite it whole: use
`progress.py`. It writes atomically, under a lock, and keeps what the owner set in the panel.
Full reference: `python3 progress.py --help`.

Commands, flags and field names (`upsert`, `--estado`, `trabajando`, …) are part of the file
format, so they keep their names.

## Daily use

| To                                 | Command                                                                              |
| ---------------------------------- | ------------------------------------------------------------------------------------ |
| See everything, as a tree          | `progress.py list`                                                                   |
| See one row by item                | `progress.py list --item 620`                                                        |
| What to do next                    | `progress.py next --n 3`                                                             |
| Create or change a row             | `progress.py upsert 'Client|Title' --estado trabajando --progreso 40 --item 620`     |
| Update many rows at once           | `progress.py sync /tmp/batch.json` (try `--dry-run` first)                           |
| Remove                             | `progress.py remove 'client|title'`                                                  |
| What reading the file costs        | `progress.py stats`                                                                  |

A row's key is `client|title`, lowercase and without accents. `list` prints it first.

## Statuses

`trabajando` (working), `necesita-decision` (needs a decision), `bloqueado` (blocked), `espera`
(waiting), `listo` (done).

- `necesita-decision`: the owner has to decide something. Set `--item` to the item where it is decided.
- `bloqueado`: something or someone outside holds it up. Put the reason in `--detalle`.
- `--hasta YYYY-MM-DD`: planned date. The panel shows it in red once past and not done.

## Now (optional): what is being done right now

`ahora` is one short line (≤60 characters) with what is being done right now, for example
"running the QA tests" or "fixing the CSS". The panel shows it beside "Working".

It is apart from `detalle` on purpose: `detalle` is the row's stable summary; `ahora` is
ephemeral and goes away when the step ends, without losing the detail.

```bash
progress.py upsert 'Acme|Checkout' --estado trabajando --ahora 'running the QA tests'
progress.py upsert 'Acme|Checkout' --sin-ahora      # clears it
```

- Over 60 characters: refused with a warning (never cut). Write it shorter.
- Passing `--estado` other than `trabajando` (espera, bloqueado, listo, necesita-decision) clears
  `ahora` by itself, so no old text stays. If the same call brings `--ahora`, that one wins.
- The panel shows it only while the status is `trabajando`. A parent that derives "Working" shows
  the `ahora` of its first working stage, with "+N stages" when there are more.
- `list` adds it at the end as `[now: …]` (working rows only); `get` prints it whole.
- Rule of use: when a step starts, `--ahora` with a verb and its object ("fixing the cart CSS");
  when the step changes, another `--ahora`; when it ends or waits, change the status and `ahora`
  clears by itself.

## Description (optional, Markdown)

To explain more than the one-line `detalle`, a row can carry a `descripcion` in Markdown, up to
2000 characters. The panel shows it folded, behind a "Description" button.

```bash
progress.py upsert 'Acme|Checkout' --descripcion-file /tmp/checkout.md   # loads it from a file
progress.py upsert 'Acme|Checkout' --sin-descripcion                     # removes it
progress.py get 'acme|checkout'                                          # prints it whole
```

- Supported: headings (`#`), lists (`-` or `1.`), **bold**, *italics*, `code`, code blocks and
  links `[text](https://…)` (http/https only). HTML is not interpreted: it shows as text.
- Over 2000 characters, `upsert` and `sync` refuse it with a warning; it is never cut.
- `list` does not print it: it only marks `[desc]` at the end of the title, to save tokens.
- `sync` accepts `"descripcion"` in each entry. It goes away with its row.

## Subtasks (stages)

A row can hang from another with `--padre 'client|title'`. Up to 3 levels: development, stage,
sub-stage.

```bash
progress.py upsert 'Acme|Checkout'                          # the parent
progress.py upsert 'Acme|Design'      --padre 'acme|checkout' --estado listo
progress.py upsert 'Acme|Integration' --padre 'acme|checkout' --estado trabajando --progreso 60 --peso 2
```

- The panel computes the parent's %: the average of its stages weighted by `--peso` (default 1;
  `listo` counts as 100). Do not give the parent a % unless it has its own work: a `progreso`
  above 0 on the parent counts as one more stage, "(own)".
- Parent's status: the worst of its stages (necesita-decision > bloqueado > trabajando > espera >
  listo). Parent's priority: the highest of its stages.
- To group a long queue, create a parent (for example `'|Queue'`, without a client) and hang the
  tasks from it. The panel shows it folded with "N waiting".
- `upsert` refuses missing parents, cycles and more than 3 levels. `--sin-padre` detaches the row.
- Cleanup never removes a done stage while another one in the same tree is open: it removes the
  whole tree once everything has been done for more than 2 days.

## Batch `sync`

A JSON file with a list; each object has `item` and only the fields that change:

```json
[
  {"item": 620, "estado": "necesita-decision", "detalle": "Choose the payment method"},
  {"item": 631, "estado": "espera", "titulo": "Migrate the catalog", "cliente": "Acme", "padre": "acme|checkout"}
]
```

- Finds the row by `item`. With no such row, creates it with `titulo` (and `cliente`).
- Fields it updates: `estado`, `progreso`, `detalle`, `ahora`, `hasta`, `prioridad`, `padre`,
  `peso`, `workspace`, `enlaces`. Never renames.
- An entry with `estado` other than `trabajando` and no `ahora` clears the row's `ahora`.
  `"ahora": null` or `""` also clears it.
- Never touches the priority or title the owner set (they live in another file).
- `--prune` removes rows with an item that are not in the list; rows without an item stay.
  Run `--dry-run` first: it shows what it would create, change and remove, without writing.
- An invalid entry is skipped with a warning; the rest applies in one write.

## Limits

Detail 120 characters, title 100, up to 5 links per row (http/https). The script cuts and warns.

## Token cost: `stats`

`progress.py stats` measures what reading the data costs. Read only.

- Whole file, `list` output and per row: bytes and estimated tokens.
- Estimated tokens = characters / 4. A rough figure for JSON text; good enough to compare and
  follow trends.
- Shows the average per row and the 5 heaviest rows.
- Threshold: warns on stderr when the file goes over ~8000 tokens (about 32 KB). Past that, an
  agent that reads the whole file every turn spends too much context: read with `list` or `get`,
  and prune or shorten the heaviest rows (description, detail, links).
