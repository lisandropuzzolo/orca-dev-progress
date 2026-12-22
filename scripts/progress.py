#!/usr/bin/env python3
"""Edits ~/.orca/progreso.json row by row, without reading or rewriting the whole file.

The file feeds Orca's "Development progress" panel. Shape (field names are part of the format):
  {"desarrollos": [{"cliente", "titulo", "estado", "progreso", "detalle", "ahora", "workspace",
                    "item", "prioridad", "enlaces": [{"titulo", "url"}], "actualizado"}]}

KEY (CLAVE)
  Each row is found by its key: "client|title" normalized (lowercase, no accents, single
  spaces). `list` prints it first on each line. Example: "acme store|new checkout".
  Any spelling of the same client and title finds the row: "Acme Store|New Checkout" works.

PRIORITY
  Five levels, as in Jira, highest first: maxima, alta, media, baja, minima
  (also highest, high, medium, low, lowest; case and accents do not matter).
  No value, or an unknown one in the file, = media (medium).
  The agent sets it in the file with `upsert --prioridad`. The owner sets it in the panel, which
  keeps it in progreso.prioridad.json, next to the file: {"prioridades": {"<key>": "alta"}}.
  Effective priority = the owner's if any; else the file's; else medium.
  A missing or broken progreso.prioridad.json is ignored (with a warning on stderr if broken).

SUBTASKS
  A row can hang from another with --padre 'client|title' (and --peso N, > 0, default 1).
  Up to 3 levels: development, stage, sub-stage. upsert refuses missing parents, cycles and more
  levels. A parent's % is the weighted average of its stages (listo = 100; a parent with its own
  progress > 0 counts as one more stage); its status is the worst of its stages
  (necesita-decision > trabajando > espera > listo) and its priority the highest. list prints the
  tree (children with ↳); next only returns tasks without stages. prune removes a whole subtree
  only when all its rows are listo and the newest is more than 2 days old.
  A row whose parent does not exist shows on its own and list warns on stderr.

OWNER'S TITLE
  The owner can rename a task in the panel. The panel keeps it in the same file:
  {"titulos": {"<key>": "Owner's title"}} (up to 100 characters). The agent's row does not change
  and the KEY keeps using the agent's title: upsert, get and remove never search by the owner's title.
  If you pass the owner's title by mistake, the error suggests the right key ("did you mean ...?")
  and does not create the row.

COMMANDS (short output; never prints the whole file)
  Line format of list and next: key, effective priority (* = set by the owner), status,
  progress, title (cut), separated by tabs. If the owner renamed the row, the title
  reads "Agent's title (owner: Owner's title)*".

  list [--estado X] [--cliente X] [--item N]
      One line per row, sorted by effective priority and then by status
      (necesita-decision, trabajando, espera, listo).
  next [--n 3]
      What to do now: rows in trabajando or espera (never listo nor necesita-decision), sorted
      by effective priority, then trabajando before espera, then oldest "actualizado".
  get KEY
      The whole row as JSON, plus "titulo_dueno" (null when the owner did not rename it).
  upsert KEY [--cliente ..] [--titulo ..] [--estado ..] [--progreso N] [--detalle ..]
             [--ahora 'text' | --sin-ahora]
             [--workspace ..] [--item N] [--prioridad maxima|alta|media|baja|minima]
             [--hasta YYYY-MM-DD | --sin-hasta] [--padre 'client|title' | --sin-padre] [--peso N]
             [--enlace 'title|url' ...] [--sin-enlaces]
      Creates the row or changes only the given fields, and sets "actualizado".
      A new row takes client and title from the KEY unless --cliente / --titulo are given.
      --enlace (repeatable) replaces the whole link list; --sin-enlaces empties it.
      --item 0 removes the item.
      --ahora: what is being done right now, ≤60 characters (refused if longer; never cut).
      Passing --estado other than trabajando clears "ahora", unless --ahora comes in the same
      call. --sin-ahora clears it.
  sync FILE.json [--prune] [--dry-run]
      Batch update from a list of objects with "item" (integer > 0). Finds the row by item and
      changes only the fields it brings: estado, progreso, detalle, ahora, hasta, prioridad, padre,
      peso, workspace, enlaces. With no row for that item, creates it with "titulo" (and "cliente").
      Never renames nor touches what the owner set. --prune removes rows with an item that are not
      in the list (rows without an item stay). --dry-run shows what would change, without writing.
      Invalid entries are skipped with a warning. One atomic write.
  remove KEY
  stats
      What reading the data costs: bytes and estimated tokens (characters / 4) of the whole file,
      of the list output and per row (average and the 5 heaviest). Warns on stderr when the file
      goes over ~8000 tokens. Read only.
  prune [--listo-dias 2] [--max-filas 60]
      Removes "listo" rows not updated for more than N days. If more than --max-filas rows remain,
      removes the oldest "listo" ones, and warns if that is not enough. Also removes from
      progreso.prioridad.json the priorities and titles of rows that no longer exist.

  upsert and remove also remove "listo" rows older than 2 days (and clean orphan priorities).

LIMITS (on write the value is cut, never refused; the warning goes to stderr)
  titulo 100 characters, detalle 120, up to 5 links per row, link title 80 characters,
  link URLs http:// or https:// only, progreso 0-100.
  estado must be one of: trabajando, necesita-decision, bloqueado, espera, listo.
  bloqueado = something or someone outside holds it up; put the reason in the detail. For a parent,
  the severity order is necesita-decision > bloqueado > trabajando > espera > listo.
  hasta = planned date YYYY-MM-DD (--hasta / --sin-hasta); the panel marks it red once past.
  descripcion = long Markdown text (≤2000 characters), optional: --descripcion-file FILE.md
  or --sin-descripcion. Over the limit it is refused (exit 2), never cut. list only marks
  [desc]; get KEY prints it whole. The panel shows it folded.

FILE
  ~/.orca/progreso.json, or --archivo PATH, or the PROGRESS_FILE environment variable.
  Writes atomically (temporary file + os.replace) and under a lock (fcntl.flock on
  FILE.lock). A row without "actualizado" gets the current time on the next write.
"""

import argparse
import contextlib
import datetime as dt
import fcntl
import io
import json
import os
import sys
import tempfile
import unicodedata
from urllib.parse import urlsplit

ESTADOS = ("trabajando", "necesita-decision", "bloqueado", "espera", "listo")
MAX_TITULO = 100
MAX_DETALLE = 120
MAX_AHORA = 60


def check_ahora(text):
    """"ahora": one short line about what is being done right now. Refused over 60 (never cut)."""
    text = " ".join(str(text or "").split())
    if len(text) > MAX_AHORA:
        raise UsageError(f"ahora has {len(text)} characters; the maximum is {MAX_AHORA}: {text!r}")
    return text or None
MAX_ENLACES = 5
MAX_ENLACE_TITULO = 80
LISTO_DIAS = 2
# Jira's five levels, highest first. Canonical in Spanish (the file's values); English aliases.
PRIORIDADES = ("maxima", "alta", "media", "baja", "minima")
PRIORIDAD_ALIAS = {
    **{p: p for p in PRIORIDADES},
    "highest": "maxima", "high": "alta", "medium": "media", "low": "baja", "lowest": "minima",
}
RANGO_PRIORIDAD = {p: i for i, p in enumerate(PRIORIDADES)}
# Severity order (the worst goes up to the parent) and urgency in list. The same as the panel.
RANGO_ESTADO = {"necesita-decision": 0, "bloqueado": 1, "trabajando": 2, "espera": 3, "listo": 4}


class UsageError(Exception):
    pass


def warn(msg):
    print(f"warning: {msg}", file=sys.stderr)


def now_iso():
    return dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat()


def norm(text):
    text = unicodedata.normalize("NFKD", str(text or ""))
    text = "".join(c for c in text if not unicodedata.combining(c))
    return " ".join(text.lower().split())


def key_of(row):
    return f"{norm(row.get('cliente'))}|{norm(row.get('titulo'))}"


def parse_key(key):
    if "|" not in key:
        raise UsageError('the key is "client|title", for example "acme store|checkout"')
    cliente, titulo = key.split("|", 1)
    if not titulo.strip():
        raise UsageError("the key has no title after |")
    return cliente.strip(), titulo.strip(), f"{norm(cliente)}|{norm(titulo)}"


def cut(value, limit, label):
    value = " ".join(str(value).split())
    if len(value) > limit:
        warn(f"{label} cut to {limit} characters")
        value = value[: limit - 1].rstrip() + "…"
    return value


def safe_url(url):
    url = str(url or "").strip()
    try:
        parts = urlsplit(url)
    except ValueError:
        return None
    return url if parts.scheme in ("http", "https") and parts.netloc else None


def clean_links(links):
    out = []
    for link in links or []:
        if not isinstance(link, dict):
            continue
        titulo = " ".join(str(link.get("titulo") or link.get("title") or "").split())
        url = safe_url(link.get("url"))
        if not titulo or not url:
            warn(f"link dropped (needs a title and an http/https URL): {titulo or '?'}")
            continue
        if len(out) == MAX_ENLACES:
            warn(f"only {MAX_ENLACES} links are kept per row")
            break
        out.append({"titulo": cut(titulo, MAX_ENLACE_TITULO, "link title"), "url": url})
    return out


def enforce_limits(row):
    """Applies the write limits to a whole row."""
    row["titulo"] = cut(row.get("titulo", ""), MAX_TITULO, "titulo")
    if row.get("detalle"):
        row["detalle"] = cut(row["detalle"], MAX_DETALLE, "detalle")
    if "enlaces" in row:
        row["enlaces"] = clean_links(row["enlaces"])
    return row


# ---- file access ---------------------------------------------------------------------------


def data_path(arg):
    return os.path.expanduser(arg or os.environ.get("PROGRESS_FILE") or "~/.orca/progreso.json")


def parse_prioridad(value):
    return PRIORIDAD_ALIAS.get(norm(value))


def overrides_path(path):
    """progreso.json -> progreso.prioridad.json, in the same folder."""
    return os.path.splitext(path)[0] + ".prioridad.json"


MAX_TITULO_DUENO = 100


def clean_owner_title(value):
    """Owner's title: single spaces, no surrounding blanks, up to 100 characters; '' if nothing is left."""
    if not isinstance(value, str):
        return ""
    return " ".join(value.split())[:MAX_TITULO_DUENO].strip()


def read_overrides(path):
    """What the owner sets in the panel: (raw, {key: priority}, {key: title}).
    A missing or broken file returns everything empty (with a warning if broken)."""
    opath = overrides_path(path)
    try:
        with open(opath, encoding="utf-8") as f:
            raw = json.load(f)
    except FileNotFoundError:
        return {}, {}, {}
    except (OSError, ValueError) as e:
        warn(f"ignoring {opath}: {e}")
        return {}, {}, {}
    if not isinstance(raw, dict):
        warn(f"ignoring {opath}: not a JSON object")
        return {}, {}, {}
    prios = raw.get("prioridades")
    prios = {k: p for k, v in prios.items() if (p := parse_prioridad(v))} if isinstance(prios, dict) else {}
    titles = raw.get("titulos")
    titles = {k: t for k, v in titles.items() if (t := clean_owner_title(v))} if isinstance(titles, dict) else {}
    return raw, prios, titles


def effective(row, overrides):
    """(effective priority, True if the owner set it)."""
    own = overrides.get(key_of(row))
    if own:
        return own, True
    return parse_prioridad(row.get("prioridad")) or "media", False


def short(text, limit):
    text = str(text or "")
    return text if len(text) <= limit else text[: limit - 1] + "…"


def effective_tree(row, overrides, tree):
    """Like effective(), but a parent with children takes the highest priority among them."""
    kids = tree.kids(row) if tree else []
    if not kids:
        return effective(row, overrides)
    best = min((effective_tree(c, overrides, tree)[0] for c in kids), key=lambda p: RANGO_PRIORIDAD[p])
    return best, False


def line(row, overrides, titles, tree=None, depth=None):
    """One line: key, priority, status, progress, title. A parent shows its derived % and status
    and how many stages it has; a child goes indented (in the tree) or with its parent."""
    prio, own = effective_tree(row, overrides, tree)
    titulo = short(row.get("titulo"), 50)
    dueno = titles.get(key_of(row))
    if dueno and dueno != row.get("titulo"):
        titulo = f"{titulo} (owner: {short(dueno, 50)})*"
    progreso, estado = (row.get("progreso", 0), row.get("estado", "?"))
    kids = tree.kids(row) if tree else []
    if kids:
        progreso, estado = tree.derived(row)
        listas = sum(1 for c in kids if tree.derived(c)[1] == "listo")
        titulo += f" [{len(kids)} stages, {listas} done]"
    parent = tree.parent.get(id(row)) if tree else None
    if parent is not None:
        if depth:
            titulo = "  " * (depth - 2) + "↳ " + titulo
        else:
            titulo += f" (of {short(parent.get('titulo'), 40)})"
    elif tree and tree.is_orphan(row):
        titulo += " (missing parent)"
    if row.get("descripcion"):
        titulo += " [desc]"
    if row.get("ahora") and row.get("estado") == "trabajando":
        titulo += f" [now: {short(row['ahora'], 40)}]"
    return f"{key_of(row)}\t{prio}{'*' if own else ''}\t{estado}\t{progreso}%\t{titulo}"


def suggestion(data, titles, key):
    """If `key` uses the owner's title instead of the agent's, the right key; else None."""
    for row in data["desarrollos"]:
        dueno = titles.get(key_of(row))
        if dueno and f"{norm(row.get('cliente'))}|{norm(dueno)}" == key:
            return key_of(row)
    return None


def not_found(data, path, key):
    _, _, titles = read_overrides(path)
    hint = suggestion(data, titles, key)
    if hint:
        return UsageError(
            f"no row with the key {key}; did you mean '{hint}'? "
            "(that is the owner's title; the key uses the agent's title)"
        )
    return UsageError(f"no row with the key {key}")


def write_json_atomic(path, data):
    folder = os.path.dirname(path) or "."
    fd, tmp = tempfile.mkstemp(prefix="." + os.path.basename(path) + ".", suffix=".tmp", dir=folder)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
            f.write("\n")
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
    except BaseException:
        with contextlib.suppress(FileNotFoundError):
            os.unlink(tmp)
        raise


def clean_overrides(path, data):
    """Removes from the owner's file the priorities and titles of rows that no longer exist."""
    raw, _, _ = read_overrides(path)
    keys = {key_of(r) for r in data["desarrollos"]}
    removed = 0
    for name in ("prioridades", "titulos"):
        mapping = raw.get(name)
        if not isinstance(mapping, dict):
            continue
        for k in [k for k in mapping if k not in keys]:
            del mapping[k]
            removed += 1
    if removed:
        write_json_atomic(overrides_path(path), raw)
    return removed


@contextlib.contextmanager
def locked(path, exclusive):
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    with open(path + ".lock", "a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX if exclusive else fcntl.LOCK_SH)
        try:
            yield
        finally:
            fcntl.flock(lock, fcntl.LOCK_UN)


def read(path):
    try:
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
    except FileNotFoundError:
        return {"desarrollos": []}
    if not isinstance(data, dict) or not isinstance(data.get("desarrollos"), list):
        raise UsageError(f'{path} has no "desarrollos" list')
    return data


def write(path, data):
    stamp = now_iso()
    for row in data["desarrollos"]:
        row.setdefault("actualizado", stamp)
    write_json_atomic(path, data)


# ---- prune ---------------------------------------------------------------------------------


def age_days(row, now):
    try:
        when = dt.datetime.fromisoformat(str(row.get("actualizado")))
    except ValueError:
        return None
    if when.tzinfo is None:
        when = when.replace(tzinfo=dt.timezone.utc)
    return (now - when).total_seconds() / 86400


# ---- subtasks ------------------------------------------------------------------------------

MAX_NIVELES = 3


def parent_key(value):
    """Normalized parent key "client|title", or None."""
    if not isinstance(value, str) or "|" not in value:
        return None
    cliente, resto = value.split("|", 1)
    return f"{norm(cliente)}|{norm(resto)}" if norm(resto) else None


class Tree:
    """The rows as a tree, with the panel's rules (src/tree.ts): up to 3 levels; cycles,
    missing parents and deeper rows stay as rows on their own (orphans)."""

    def __init__(self, rows):
        self.rows = rows
        self.by_key = {}
        for r in rows:
            self.by_key.setdefault(key_of(r), r)
        self.parent = {}
        for r in rows:
            p = parent_key(r.get("padre"))
            chain = self._ancestors(r) if p in self.by_key else None
            self.parent[id(r)] = self.by_key[p] if chain is not None and len(chain) + 1 <= MAX_NIVELES else None
        self.children = {}
        for r in rows:
            p = self.parent[id(r)]
            if p is not None:
                self.children.setdefault(id(p), []).append(r)

    def _ancestors(self, r):
        chain, p, me = [], parent_key(r.get("padre")), key_of(r)
        while p:
            if p == me or p in chain:
                return None
            row = self.by_key.get(p)
            if row is None:
                break
            chain.append(p)
            p = parent_key(row.get("padre"))
        return chain

    def kids(self, r):
        return self.children.get(id(r), [])

    def is_orphan(self, r):
        return bool(r.get("padre")) and self.parent[id(r)] is None

    def roots(self):
        return [r for r in self.rows if self.parent[id(r)] is None]

    def subtree(self, r):
        out = [r]
        for c in self.kids(r):
            out += self.subtree(c)
        return out

    def depth(self, r):
        d, p = 1, self.parent[id(r)]
        while p is not None:
            d, p = d + 1, self.parent[id(p)]
        return d

    def height(self, r):
        return 1 + max((self.height(c) for c in self.kids(r)), default=0)

    def derived(self, r):
        """(progress, status) of a row: for a parent, weighted average and worst status."""
        kids = self.kids(r)
        if not kids:
            return r.get("progreso", 0) or 0, r.get("estado", "espera")
        total = peso_total = 0.0
        estado = "listo"
        for c in kids:
            prog, est = self.derived(c)
            peso = peso_of(c)
            total += peso * (100 if est == "listo" else prog)
            peso_total += peso
            if RANGO_ESTADO.get(est, 9) < RANGO_ESTADO.get(estado, 9):
                estado = est
        propio = r.get("progreso", 0) or 0
        if propio > 0:
            total += 100 if r.get("estado") == "listo" else propio
            peso_total += 1
            if RANGO_ESTADO.get(r.get("estado"), 9) < RANGO_ESTADO.get(estado, 9):
                estado = r.get("estado")
        # Same rounding as the panel (Math.round): halves go up.
        return int(total / peso_total + 0.5), estado


def peso_of(row):
    p = row.get("peso")
    return p if isinstance(p, (int, float)) and not isinstance(p, bool) and p > 0 else 1


def prune(data, listo_dias=LISTO_DIAS, max_filas=None):
    """Removes old "listo" rows. Returns the removed keys.
    With subtasks: a subtree goes as a whole, and only when all its rows are "listo" and the
    newest is more than N days old. A done child is never pruned alone."""
    now = dt.datetime.now(dt.timezone.utc)
    tree = Tree(data["desarrollos"])

    def ages(unit):
        return [age_days(r, now) for r in unit]

    def done(unit):
        return all(r.get("estado") == "listo" for r in unit)

    units = [tree.subtree(r) for r in tree.roots()]
    removed = []
    keep_units = []
    for unit in units:
        a = ages(unit)
        if done(unit) and all(x is not None for x in a) and min(a) > listo_dias:
            removed += unit
        else:
            keep_units.append(unit)
    count = sum(len(u) for u in keep_units)
    if max_filas is not None and count > max_filas:
        candidates = sorted(
            (u for u in keep_units if done(u)),
            key=lambda u: min((x for x in ages(u) if x is not None), default=0),
            reverse=True,
        )
        for u in candidates:
            if count <= max_filas:
                break
            keep_units = [k for k in keep_units if k is not u]
            removed += u
            count -= len(u)
        if count > max_filas:
            warn(f"{count} rows remain, more than --max-filas {max_filas}: no more 'listo' rows to remove")
    gone = {id(r) for r in removed}
    data["desarrollos"] = [r for r in data["desarrollos"] if id(r) not in gone]
    return [key_of(r) for r in removed]


# ---- commands ------------------------------------------------------------------------------


def find(data, key):
    for i, row in enumerate(data["desarrollos"]):
        if key_of(row) == key:
            return i
    return None


def cmd_list(args, path):
    with locked(path, exclusive=False):
        data = read(path)
    rows = data["desarrollos"]
    if args.estado:
        rows = [r for r in rows if r.get("estado") == args.estado]
    if args.cliente:
        rows = [r for r in rows if norm(args.cliente) in norm(r.get("cliente"))]
    if args.item is not None:
        rows = [r for r in rows if r.get("item") == args.item]
    _, overrides, titles = read_overrides(path)
    tree = Tree(data["desarrollos"])
    orphans = [key_of(r) for r in data["desarrollos"] if tree.is_orphan(r)]
    if orphans:
        warn(f"{len(orphans)} rows with a missing parent, in a cycle or deeper than {MAX_NIVELES} levels (shown on their own): {', '.join(orphans)}")

    def order(r):
        _, est = tree.derived(r)
        return (RANGO_PRIORIDAD[effective_tree(r, overrides, tree)[0]], RANGO_ESTADO.get(est, 9))

    if args.estado or args.cliente or args.item is not None:
        # With a filter, a flat list: each child says which parent it hangs from.
        for r in sorted(rows, key=order):
            print(line(r, overrides, titles, tree))
    else:
        rows = []

        def walk(nodes, depth):
            for r in sorted(nodes, key=order):
                rows.append(r)
                print(line(r, overrides, titles, tree, depth))
                walk(tree.kids(r), depth + 1)

        walk(tree.roots(), 1)
    print(f"({len(rows)} of {len(data['desarrollos'])} rows)", file=sys.stderr)


def cmd_next(args, path):
    with locked(path, exclusive=False):
        data = read(path)
    _, overrides, titles = read_overrides(path)
    tree = Tree(data["desarrollos"])
    # Only tasks: a parent's state comes from its stages.
    rows = [r for r in data["desarrollos"] if r.get("estado") in ("trabajando", "espera") and not tree.kids(r)]
    rows.sort(
        key=lambda r: (
            RANGO_PRIORIDAD[effective(r, overrides)[0]],
            0 if r.get("estado") == "trabajando" else 1,
            str(r.get("actualizado") or ""),
        )
    )
    for r in rows[: max(0, args.n)]:
        print(line(r, overrides, titles, tree))


def cmd_get(args, path):
    _, _, key = parse_key(args.clave)
    with locked(path, exclusive=False):
        data = read(path)
    i = find(data, key)
    if i is None:
        raise not_found(data, path, key)
    _, _, titles = read_overrides(path)
    row = dict(data["desarrollos"][i])
    row["titulo_dueno"] = titles.get(key)
    print(json.dumps(row, ensure_ascii=False, indent=2))


MAX_DESCRIPCION = 2000


def check_descripcion(text, origen):
    """Markdown description: refused over 2000 characters (never cut silently)."""
    text = str(text or "").strip()
    if len(text) > MAX_DESCRIPCION:
        raise UsageError(f"the description in {origen} has {len(text)} characters; the maximum is {MAX_DESCRIPCION}")
    return text or None


def read_descripcion(path):
    try:
        with open(path, encoding="utf-8") as f:
            return check_descripcion(f.read(), path)
    except OSError as e:
        raise UsageError(f"could not read {path}: {e}")


def parse_hasta(value):
    """Fecha prevista AAAA-MM-DD."""
    try:
        return dt.date.fromisoformat(str(value).strip()[:10]).isoformat()
    except ValueError:
        raise UsageError(f"invalid hasta: {value!r} (use YYYY-MM-DD)")


def check_parent(data, row, padre, created):
    """The parent exists, is neither the row nor one of its children, and stays within 3 levels."""
    if padre == key_of(row):
        raise UsageError("a row cannot be its own parent")
    rows = data["desarrollos"] + ([row] if created else [])
    tree = Tree(rows)
    parent = tree.by_key.get(padre)
    if parent is None:
        raise UsageError(f"no parent row with the key {padre}")
    if any(key_of(r) == padre for r in tree.subtree(row)):
        raise UsageError(f"{padre} descends from {key_of(row)}: that would make a cycle")
    if tree.depth(parent) + tree.height(row) > MAX_NIVELES:
        raise UsageError(f"that would go past {MAX_NIVELES} levels (development, stage, sub-stage)")


def cmd_upsert(args, path):
    cliente, titulo, key = parse_key(args.clave)
    ahora = check_ahora(args.ahora) if args.ahora is not None else None
    if args.estado is not None and args.estado not in ESTADOS:
        raise UsageError(f"estado must be one of: {', '.join(ESTADOS)}")
    prioridad = None
    if args.prioridad is not None:
        prioridad = parse_prioridad(args.prioridad)
        if not prioridad:
            raise UsageError(
                "invalid priority: use maxima, alta, media, baja or minima "
                "(or highest, high, medium, low, lowest)"
            )
    with locked(path, exclusive=True):
        data = read(path)
        i = find(data, key)
        created = i is None
        if created and suggestion(data, read_overrides(path)[2], key):
            raise not_found(data, path, key)
        if created:
            row = {
                "cliente": cliente,
                "titulo": titulo,
                "estado": "espera",
                "progreso": 0,
                "detalle": "",
                "workspace": "",
                "item": None,
                "enlaces": [],
            }
        else:
            row = data["desarrollos"][i]
        for field in ("cliente", "titulo", "estado", "detalle", "workspace"):
            value = getattr(args, field)
            if value is not None:
                row[field] = value
        # "ahora" is ephemeral: leaving "trabajando" clears it unless this call sets it.
        if args.sin_ahora or (args.ahora is not None and not ahora):
            row.pop("ahora", None)
        elif ahora:
            row["ahora"] = ahora
        elif args.estado is not None and args.estado != "trabajando":
            row.pop("ahora", None)
        if args.progreso is not None:
            p = max(0, min(100, args.progreso))
            if p != args.progreso:
                warn(f"progreso set to {p} (range 0-100)")
            row["progreso"] = p
        if prioridad:
            row["prioridad"] = prioridad
        if args.peso is not None:
            if args.peso <= 0:
                raise UsageError("--peso must be greater than 0")
            row["peso"] = int(args.peso) if float(args.peso).is_integer() else args.peso
        if args.sin_padre:
            row.pop("padre", None)
        elif args.padre is not None:
            padre = parent_key(args.padre)
            if not padre:
                raise UsageError('--padre is "client|title" of the parent row')
            check_parent(data, row, padre, created)
            row["padre"] = padre
        if args.item is not None:
            row["item"] = args.item if args.item > 0 else None
        if args.sin_descripcion:
            row.pop("descripcion", None)
        elif args.descripcion_file is not None:
            texto = read_descripcion(args.descripcion_file)
            if texto:
                row["descripcion"] = texto
            else:
                row.pop("descripcion", None)
        if args.sin_hasta:
            row.pop("hasta", None)
        elif args.hasta is not None:
            row["hasta"] = parse_hasta(args.hasta)
        if args.sin_enlaces:
            row["enlaces"] = []
        elif args.enlace:
            links = []
            for raw in args.enlace:
                t, sep, u = raw.rpartition("|")
                links.append({"titulo": t if sep else "", "url": u})
            row["enlaces"] = links
        enforce_limits(row)
        row["actualizado"] = now_iso()
        if created:
            data["desarrollos"].append(row)
        removed = prune(data)
        write(path, data)
        clean_overrides(path, data)
    print(f"{'created' if created else 'updated'} {key_of(row)}")
    if removed:
        print(f"removed {len(removed)} old 'listo' rows")


SYNC_CAMPOS = ("estado", "progreso", "detalle", "ahora", "descripcion", "hasta", "prioridad", "padre", "peso", "workspace", "enlaces")


def sync_entry(e, created, data):
    """Validates one sync entry and returns the fields to write. Raises UsageError if it is no good."""
    out = {}
    if "estado" in e:
        if e["estado"] not in ESTADOS:
            raise UsageError(f"invalid estado {e['estado']!r}")
        out["estado"] = e["estado"]
    if "progreso" in e:
        if not isinstance(e["progreso"], (int, float)) or isinstance(e["progreso"], bool):
            raise UsageError("progreso is not a number")
        out["progreso"] = max(0, min(100, int(e["progreso"])))
    if "detalle" in e:
        out["detalle"] = str(e["detalle"] or "")
    if "ahora" in e:
        out["ahora"] = check_ahora(e["ahora"])
    elif out.get("estado") not in (None, "trabajando"):
        # Leaving "trabajando" clears "ahora", unless the entry sets it.
        out["ahora"] = None
    if "descripcion" in e:
        out["descripcion"] = check_descripcion(e["descripcion"], "the entry")
    if "hasta" in e:
        out["hasta"] = parse_hasta(e["hasta"]) if e["hasta"] else None
    if "prioridad" in e:
        p = parse_prioridad(e["prioridad"])
        if not p:
            raise UsageError(f"invalid prioridad {e['prioridad']!r}")
        out["prioridad"] = p
    if "padre" in e:
        out["padre"] = parent_key(e["padre"]) if e["padre"] else None
        if e["padre"] and not out["padre"]:
            raise UsageError('padre is "client|title"')
    if "peso" in e:
        if not isinstance(e["peso"], (int, float)) or isinstance(e["peso"], bool) or e["peso"] <= 0:
            raise UsageError("peso must be a number greater than 0")
        out["peso"] = e["peso"]
    if "workspace" in e:
        out["workspace"] = str(e["workspace"] or "")
    if "enlaces" in e:
        out["enlaces"] = e["enlaces"] if isinstance(e["enlaces"], list) else []
    return out


def cmd_sync(args, path):
    """Batch update, by item number, of what the agent's JSON lists. One write."""
    try:
        with open(args.json, encoding="utf-8") as f:
            entries = json.load(f)
    except (OSError, ValueError) as e:
        raise UsageError(f"could not read {args.json}: {e}")
    if isinstance(entries, dict):
        entries = entries.get("desarrollos") or entries.get("items")
    if not isinstance(entries, list):
        raise UsageError(f"{args.json} must be a list of objects with item")
    with locked(path, exclusive=True):
        data = read(path)
        by_item = {}
        for r in data["desarrollos"]:
            if isinstance(r.get("item"), int):
                by_item.setdefault(r["item"], r)
        seen, created, updated, same, skipped = set(), [], [], [], 0
        stamp = now_iso()
        for n, e in enumerate(entries, 1):
            item = e.get("item") if isinstance(e, dict) else None
            if not isinstance(item, int) or isinstance(item, bool) or item <= 0:
                warn(f"entry {n}: missing item (integer > 0); skipped")
                skipped += 1
                continue
            if item in seen:
                warn(f"entry {n}: item {item} repeats; the last one wins")
            seen.add(item)
            row = by_item.get(item)
            is_new = row is None
            try:
                if is_new:
                    titulo = " ".join(str(e.get("titulo") or "").split())
                    if not titulo:
                        raise UsageError("no row with that item and no titulo to create it")
                    base = {"cliente": str(e.get("cliente") or ""), "titulo": titulo, "estado": "espera", "progreso": 0,
                            "detalle": "", "workspace": "", "item": item, "enlaces": []}
                    if find(data, key_of(base)) is not None:
                        raise UsageError(f"there is already a row {key_of(base)} with another item")
                else:
                    base = row
                # Changes go to a copy; the row only changes when the whole entry is valid.
                candidate = json.loads(json.dumps(base))
                for k, v in sync_entry(e, is_new, data).items():
                    if v is None:
                        candidate.pop(k, None)
                    else:
                        candidate[k] = v
                if candidate.get("padre") and candidate.get("padre") != base.get("padre"):
                    check_parent(data, candidate if is_new else row, candidate["padre"], is_new)
                enforce_limits(candidate)
            except UsageError as err:
                warn(f"entry {n} (item {item}): {err}; skipped")
                skipped += 1
                continue
            if is_new:
                candidate["actualizado"] = stamp
                data["desarrollos"].append(candidate)
                by_item[item] = candidate
                created.append(candidate)
            elif json.dumps(candidate, sort_keys=True) != json.dumps(row, sort_keys=True):
                row.clear()
                row.update(candidate)
                row["actualizado"] = stamp
                updated.append(row)
            else:
                same.append(row)
        dropped = []
        if args.prune:
            dropped = [r for r in data["desarrollos"] if isinstance(r.get("item"), int) and r["item"] not in seen]
            gone = {id(r) for r in dropped}
            data["desarrollos"] = [r for r in data["desarrollos"] if id(r) not in gone]
            tree = Tree(data["desarrollos"])
            orphans = [key_of(r) for r in data["desarrollos"] if tree.is_orphan(r)]
            if orphans:
                warn(f"rows whose parent was removed remain: {', '.join(orphans)}")
        old = prune(data) if not args.dry_run else []
        if not args.dry_run:
            write(path, data)
            clean_overrides(path, data)
    verb = "would be created" if args.dry_run else "created"
    print(f"{'dry run: ' if args.dry_run else ''}{len(updated)} updated, {len(created)} {verb}, "
          f"{len(same)} unchanged, {len(dropped)} removed, {skipped} skipped")
    for label, rows in (("created", created), ("updated", updated), ("removed", dropped)):
        for r in rows:
            print(f"  {label}\t{key_of(r)}\titem {r.get('item')}")
    if old:
        print(f"removed {len(old)} old 'listo' rows")


def cmd_remove(args, path):
    _, _, key = parse_key(args.clave)
    with locked(path, exclusive=True):
        data = read(path)
        i = find(data, key)
        if i is None:
            raise not_found(data, path, key)
        del data["desarrollos"][i]
        removed = prune(data)
        write(path, data)
        clean_overrides(path, data)
    print(f"removed {key}")
    if removed:
        print(f"removed {len(removed)} old 'listo' rows")


def cmd_prune(args, path):
    with locked(path, exclusive=True):
        data = read(path)
        removed = prune(data, args.listo_dias, args.max_filas)
        write(path, data)
        cleaned = clean_overrides(path, data)
    print(f"removed {len(removed)} rows; {len(data['desarrollos'])} remain")
    if cleaned:
        print(f"removed {cleaned} owner priorities or titles of rows that no longer exist")



# ---- stats ---------------------------------------------------------------------------------

STATS_AVISO_TOKENS = 8000
_row_name = lambda r: f"{key_of(r)}  {short(r.get('titulo'), 50)}"
_list_argv = lambda path, args: ["--archivo", path, "list"]


def tokens(text):
    """Estimated tokens: characters / 4 (rounded up)."""
    return (len(text) + 3) // 4


def cmd_stats(args, path):
    """What reading the file and its `list` costs, in bytes and estimated tokens."""
    with locked(path, exclusive=False):
        try:
            with open(path, encoding="utf-8") as f:
                raw = f.read()
        except FileNotFoundError:
            raw = ""
        data = read(path)
    out = io.StringIO()
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(io.StringIO()):
        main(_list_argv(path, args))
    listed = out.getvalue()
    rows = data['desarrollos']
    costs = sorted(((len(json.dumps(r, ensure_ascii=False, indent=2)), _row_name(r)) for r in rows), key=lambda x: -x[0])
    fmt = lambda n: f"{n:,}".replace(",", ".")
    print(f"file: {path}")
    print(f"  whole:   {fmt(len(raw.encode('utf-8')))} bytes · ~{fmt(tokens(raw))} tokens ({len(rows)} rows)")
    print(f"  list:    {fmt(len(listed.encode('utf-8')))} bytes · ~{fmt(tokens(listed))} tokens ({listed.count(chr(10))} lines)")
    if rows:
        avg = sum(c for c, _ in costs) / len(costs)
        print(f"  per row: average {fmt(round(avg))} characters · ~{fmt(round(avg / 4))} tokens")
        print("  the 5 heaviest:")
        for chars, name in costs[:5]:
            print(f"    ~{fmt((chars + 3) // 4)} tokens  {name}")
    if tokens(raw) > STATS_AVISO_TOKENS:
        print(f"warning: the file goes over ~{fmt(STATS_AVISO_TOKENS)} tokens; read with list/get instead of the whole file, and prune or shorten the heaviest rows", file=sys.stderr)


def build_parser():
    p = argparse.ArgumentParser(
        prog="progress.py", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    p.add_argument("--archivo", help="data file (default: $PROGRESS_FILE or ~/.orca/progreso.json)")
    sub = p.add_subparsers(dest="cmd", required=True)

    s = sub.add_parser("list", help="one line per row")
    s.add_argument("--estado", choices=ESTADOS)
    s.add_argument("--cliente")
    s.add_argument("--item", type=int, help="only the rows with that item")
    s.set_defaults(fn=cmd_list)

    s = sub.add_parser("next", help="what to do now: trabajando or espera, by priority")
    s.add_argument("--n", type=int, default=3)
    s.set_defaults(fn=cmd_next)

    s = sub.add_parser("get", help="one whole row")
    s.add_argument("clave")
    s.set_defaults(fn=cmd_get)

    s = sub.add_parser("upsert", help="creates or changes a row")
    s.add_argument("clave")
    s.add_argument("--cliente")
    s.add_argument("--titulo")
    s.add_argument("--estado")
    s.add_argument("--progreso", type=int)
    s.add_argument("--detalle")
    g = s.add_mutually_exclusive_group()
    g.add_argument("--ahora", metavar="'text'", help="what is being done now (≤60); cleared when leaving trabajando")
    g.add_argument("--sin-ahora", action="store_true")
    s.add_argument("--workspace")
    s.add_argument("--item", type=int)
    s.add_argument("--enlace", action="append", metavar="'title|url'")
    s.add_argument("--sin-enlaces", action="store_true")
    s.add_argument("--prioridad", metavar="maxima|alta|media|baja|minima")
    g = s.add_mutually_exclusive_group()
    g.add_argument("--descripcion-file", metavar="FILE.md", help="Markdown description (≤2000 characters)")
    g.add_argument("--sin-descripcion", action="store_true")
    g = s.add_mutually_exclusive_group()
    g.add_argument("--hasta", metavar="YYYY-MM-DD", help="planned date")
    g.add_argument("--sin-hasta", action="store_true")
    g = s.add_mutually_exclusive_group()
    g.add_argument("--padre", metavar="'client|title'", help="parent row (subtask)")
    g.add_argument("--sin-padre", action="store_true", help="the row stops being a subtask")
    s.add_argument("--peso", type=float, help="weight in the parent's %% (> 0, default 1)")
    s.set_defaults(fn=cmd_upsert)

    s = sub.add_parser("sync", help="batch update, by item, from the agent's JSON")
    s.add_argument("json", metavar="FILE.json")
    s.add_argument("--prune", action="store_true", help="removes rows with an item not in the JSON")
    s.add_argument("--dry-run", action="store_true", help="shows what would change, without writing")
    s.set_defaults(fn=cmd_sync)

    s = sub.add_parser("remove", help="removes a row")
    s.add_argument("clave")
    s.set_defaults(fn=cmd_remove)

    s = sub.add_parser("stats", help="bytes and estimated tokens of the file and of list")
    s.set_defaults(fn=cmd_stats)

    s = sub.add_parser("prune", help="removes old 'listo' rows")
    s.add_argument("--listo-dias", type=float, default=LISTO_DIAS)
    s.add_argument("--max-filas", type=int, default=60)
    s.set_defaults(fn=cmd_prune)
    return p


def main(argv=None):
    args = build_parser().parse_args(argv)
    try:
        args.fn(args, data_path(args.archivo))
    except UsageError as e:
        print(f"error: {e}", file=sys.stderr)
        return 2
    except json.JSONDecodeError as e:
        print(f"error: the data file is not valid JSON ({e})", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
