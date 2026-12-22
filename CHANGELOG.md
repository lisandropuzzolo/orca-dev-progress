# Changelog

## 0.3.0

- Subtasks: rows can hang from a parent (`padre`, `peso`), up to 3 levels. A parent shows its
  derived %, worst status and highest priority, folded with a summary of its stages.
- "Now" (`ahora`): what is being done right now, on the status line of working cards.
- "No movement": working tasks whose row has not changed for N hours (setting, 2 by default) get
  an amber mark and a chip.
- Status `blocked` and a planned date (`hasta`), red once past.
- Markdown description per development, folded, rendered safely.
- Filter: partial text without case or accents, by stage too; a field menu chooses where it looks.
- The view (filter, fields, chips, sort, folded and open items) is saved and comes back when Orca
  mounts the panel again.
- New "Commitments" panel: commitments other people made, grouped by person, with deadlines
  (date and time), requests, replies, notes, sort menu, folding groups and per-person numbers.
  Links between the two panels.
- `scripts/progress.py` and `scripts/compromisos.py`: keep the data files safely (atomic writes,
  locks, short output), with `--help`, docs, tests and a `stats` command for the token cost.
- Requires Orca 1.4.316 or newer.

## 0.2.0

- HTML panel with filters, priority and overrides.

## 0.1.0

- First release: sidebar panel with the progress of each development.
