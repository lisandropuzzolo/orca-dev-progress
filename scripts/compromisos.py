#!/usr/bin/env python3
"""Keeps ~/.orca/compromisos.json: what other people committed to do.

An agent keeps it with this script. Orca's "Commitments" panel only reads the file.
Full format and calculations: compromisos.md (next to this script). Commands, flags and field
names are part of the format, so they keep their names.

COMMANDS (short output; never prints the whole file)
  add --persona P --tarea T (--vence ISO | --plazo N | --sin-plazo) [--desarrollo 'client|title'] [--frena]
      [--para-que TEXT] [--consecuencia TEXT] [--enlace 'Title|URL' ...]
      [--medio M] [--enlace-pedido URL] [--fecha ISO]
      Creates an open commitment and prints its id (c-YYYYMMDD-N).
      --vence 2026-12-21T16:00: date and time (local time without a zone); YYYY-MM-DD = the end of
      that day. --plazo N is a shortcut: due N days after the request, at the same time.
      --desarrollo is the key of the progreso.json row (normalized: lowercase, no accents).
      --medio and --enlace-pedido describe the first request.
  remind ID [--medio M] [--enlace-pedido URL] [--fecha ISO]
      Records another request. Prints how many times it was asked for.
      M: slack | email | jira | reunion | otro, or a short text (≤20).
  set-pedido ID N [--fecha ISO] [--medio M] [--enlace-pedido URL | --sin-enlace-pedido]
      Fixes request N (1 = the first). Requests stay sorted by date and pedidoEl is always the
      first one. venceEl does not move; plazoDias is derived again. Requests only counted in
      pedidosExtra cannot be fixed.
  nota ID (--texto T | --texto-file FILE.md) [--fecha YYYY-MM-DD]
      Adds a note at the end (what the person said over time). Markdown, ≤500 characters;
      date defaults to today. Up to 30 notes per commitment: past that, it is refused with a warning.
  set-nota ID N [--texto T | --texto-file F] [--fecha YYYY-MM-DD]
      Fixes note N (1 = the first added; get numbers them).
  quitar-nota ID N
      Removes note N.
  respuesta ID (--texto T | --texto-file F) --cobertura parcial|total [--medio M] [--enlace URL] [--fecha ISO]
      Records a reply from the person (Markdown ≤500, channel as in requests, date defaults to
      now). --cobertura total marks the commitment done (hechoEl = the reply's date) in the same
      write; if it was already done, it only appends. Up to 30 per commitment.
  set-respuesta ID N [--texto T | --texto-file F] [--cobertura C] [--medio M]
                [--enlace URL | --sin-enlace] [--fecha ISO]
      Fixes reply N (1 = the first; get numbers them).
  quitar-respuesta ID N
      Removes reply N.
  remove ID --si
      Removes a commitment entered by mistake and the owner's correction. Without --si it does nothing.
  get ID
      A commitment in full: what for, consequence, links and every request.
  done ID [--fecha ISO]
      Marks the commitment done.
  set ID [--tarea T] [--vence ISO | --plazo N | --sin-plazo] [--frena | --no-frena]
         [--desarrollo 'client|title' | --sin-desarrollo]
         [--para-que T] [--consecuencia T] [--enlace 'Title|URL' ...] [--quitar-enlace URL ...]
         [--sin-enlaces]
      Changes only what is given. --vence as in add; --plazo N = N days after pedidoEl.
      --para-que "" or --consecuencia "" clear them. --enlace adds, --quitar-enlace removes by URL.
  list [--persona X] [--vencidas] [--frenan] [--todos]
      One line per commitment, tab-separated: id, person, status, due, lateness, requests
      (* = corrected by the owner), development it holds up, task (cut).
      Open ones only by default. Order: what holds something up first, then the most late.
  stats
      What reading the data costs: bytes and estimated tokens (characters / 4) of the whole file,
      of the list output and per commitment (average and the 5 heaviest). Warns on stderr when the
      file goes over ~8000 tokens. Read only.
  prune [--dias 90]
      Removes the ones done more than N days ago and adds their numbers to "totales" per person.
      Also removes owner corrections for ids that no longer exist.
      add, remind and done run prune --dias 90 by themselves.

LIMITS (on write, values are cut with a warning on stderr; it does not fail)
  persona 60 characters, tarea 120, paraQue 200, consecuencia 200, up to 10 links (http/https,
  title 100), medio 20. Up to 30 requests are kept: the first and the newest; the rest stay
  counted in "pedidosExtra".

REQUESTS
  Each request is {"fecha", "medio", "enlace"?}. The old format (only the date) reads as an
  unknown channel and moves to the new format the next time that row is touched.

FILES
  ~/.orca/compromisos.json, or --archivo PATH, or the COMPROMISOS_FILE variable.
  Owner corrections (the panel writes them; here they are only read and pruned):
  compromisos.correcciones.json next to the file: {"pedidos": {"<id>": 3}}.
  Writes atomically (temporary file + os.replace) and under a lock (fcntl.flock on FILE.lock).

DATES
  --fecha uses the current time when not given. --hoy YYYY-MM-DD sets "now" to 12:00 of that day
  for lateness and prune; --ahora ISO sets the exact moment.
  venceEl is an ISO date-time with zone. An old date-only venceEl is due at 23:59:59 of that
  day. plazoDias is no longer the source: it is derived from venceEl (calendar days from pedidoEl).
  Lateness: with date and time. get and list show it in min (under 1 h), h (under 1 day) or d
  (calendar days). Done on time = hechoEl <= venceEl.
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

ESTADOS = ("abierto", "hecho")
MAX_PERSONA = 60
MAX_TAREA = 120
MAX_PARA_QUE = 200
MAX_CONSECUENCIA = 200
MAX_ENLACES = 10
MAX_ENLACE_TITULO = 100
MAX_MEDIO = 20
MAX_PEDIDOS = 30
MEDIOS = ("slack", "email", "jira", "reunion", "otro")
MAX_NOTA = 500
MAX_NOTAS = 30
MAX_RESPUESTAS = 30
COBERTURAS = ("parcial", "total")
DIAS_CERRADOS = 90


class UsageError(Exception):
    pass


def warn(msg):
    print(f"warning: {msg}", file=sys.stderr)


def norm(text):
    """As in progress.py: lowercase, no accents, single spaces."""
    text = unicodedata.normalize("NFKD", str(text or ""))
    text = "".join(c for c in text if not unicodedata.combining(c))
    return " ".join(text.lower().split())


def desarrollo_key(value):
    if "|" not in value:
        raise UsageError('--desarrollo is "client|title", for example "acme store|checkout"')
    cliente, resto = value.split("|", 1)
    if not norm(resto):
        raise UsageError("--desarrollo has no title after |")
    return f"{norm(cliente)}|{norm(resto)}"


def cut(value, limit, label):
    value = " ".join(str(value).split())
    if len(value) > limit:
        warn(f"{label} cut to {limit} characters")
        value = value[: limit - 1].rstrip() + "…"
    return value


# ---- dates ---------------------------------------------------------------------------------


def parse_when(value):
    """ISO date-time with zone (no zone = local time)."""
    try:
        when = dt.datetime.fromisoformat(value)
    except (TypeError, ValueError):
        raise UsageError(f"invalid date: {value!r} (use ISO, for example 2026-12-21T10:00:00-03:00)")
    return when if when.tzinfo else when.astimezone()


def now_iso(args):
    when = parse_when(args.fecha) if getattr(args, "fecha", None) else dt.datetime.now().astimezone()
    return when.replace(microsecond=0).isoformat()


def local_date(iso):
    try:
        return parse_when(iso).astimezone().date()
    except UsageError:
        return None


def ahora(args):
    """The reference moment: --ahora, or --hoy at 12:00 local time, or now."""
    if getattr(args, "ahora", None):
        return parse_when(args.ahora)
    if args.hoy:
        try:
            return dt.datetime.combine(dt.date.fromisoformat(args.hoy), dt.time(12)).astimezone()
        except ValueError:
            raise UsageError("--hoy is YYYY-MM-DD")
    return dt.datetime.now().astimezone()


def today(args):
    return ahora(args).astimezone().date()


def vence_dt(value):
    """venceEl as a moment: YYYY-MM-DD is the end of that day (23:59:59 local time). None when missing or unreadable."""
    if not value:
        return None
    if len(value) == 10:
        try:
            return dt.datetime.combine(dt.date.fromisoformat(value), dt.time(23, 59, 59)).astimezone()
        except ValueError:
            return None
    try:
        return parse_when(value)
    except UsageError:
        return None


def vence_iso(value):
    """--vence: ISO date-time (no zone = local time) or YYYY-MM-DD (end of the day). Returns ISO with zone."""
    value = (value or "").strip()
    if len(value) == 10:
        try:
            dt.date.fromisoformat(value)
        except ValueError:
            raise UsageError(f"invalid --vence: {value!r} (use YYYY-MM-DD or YYYY-MM-DDTHH:MM)")
        return vence_dt(value).isoformat()
    try:
        return parse_when(value).replace(microsecond=0).isoformat()
    except UsageError:
        raise UsageError(f"invalid --vence: {value!r} (use YYYY-MM-DD or YYYY-MM-DDTHH:MM)")


def plazo_derivado(c):
    """plazoDias for compatibility: calendar days between pedidoEl and venceEl, or None."""
    vence, inicio = vence_dt(c.get("venceEl")), local_date(c.get("pedidoEl"))
    if vence is None or inicio is None:
        return None
    dias = (vence.astimezone().date() - inicio).days
    return dias if dias >= 0 else None


def fin_de(c, now):
    """Open: now. Done: hechoEl (now when unreadable)."""
    if c.get("estado") == "hecho" and c.get("hechoEl"):
        try:
            return parse_when(c["hechoEl"])
        except UsageError:
            pass
    return now


def atraso(c, now):
    """Seconds late (>0 late; with date and time), or None without a deadline."""
    vence = vence_dt(c.get("venceEl"))
    return None if vence is None else (fin_de(c, now) - vence).total_seconds()


def atraso_dias(c, now):
    """For totals and averages: calendar days from one day late on; under that, the fraction of a day."""
    s = atraso(c, now)
    if s is None or s < 86400:
        return None if s is None else s / 86400
    dias = (fin_de(c, now).astimezone().date() - vence_dt(c["venceEl"]).astimezone().date()).days
    return max(1, dias)


def atraso_texto(c, now):
    """"25 min", "2 h", "3 d"; "on time", or "-" without a deadline."""
    s = atraso(c, now)
    if s is None:
        return "-"
    if s <= 0:
        return "on time"
    if s < 3600:
        return f"{max(1, int(s // 60))} min"
    if s < 86400:
        return f"{int(s // 3600)} h"
    return f"{atraso_dias(c, now)} d"


def vence_texto(c):
    """"2026-12-21 16:00" in local time; no time when due at the end of the day."""
    vence = vence_dt(c.get("venceEl"))
    if vence is None:
        return None
    local = vence.astimezone()
    return local.strftime("%Y-%m-%d") if (local.hour, local.minute) == (23, 59) else local.strftime("%Y-%m-%d %H:%M")


# ---- files ---------------------------------------------------------------------------------


def data_path(arg):
    return os.path.expanduser(arg or os.environ.get("COMPROMISOS_FILE") or "~/.orca/compromisos.json")


def corrections_path(path):
    return os.path.splitext(path)[0] + ".correcciones.json"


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
        return {"version": 1, "compromisos": [], "totales": {}}
    if not isinstance(data, dict) or not isinstance(data.get("compromisos"), list):
        raise UsageError(f'{path} has no "compromisos" list')
    data.setdefault("version", 1)
    if not isinstance(data.get("totales"), dict):
        data["totales"] = {}
    return data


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


def read_corrections(path):
    """(raw, {id: requests}). Missing or broken: empty (with a warning if broken)."""
    cpath = corrections_path(path)
    try:
        with open(cpath, encoding="utf-8") as f:
            raw = json.load(f)
    except FileNotFoundError:
        return {}, {}
    except (OSError, ValueError) as e:
        warn(f"ignoring {cpath}: {e}")
        return {}, {}
    pedidos = raw.get("pedidos") if isinstance(raw, dict) else None
    if not isinstance(pedidos, dict):
        return (raw if isinstance(raw, dict) else {}), {}
    clean = {k: v for k, v in pedidos.items() if isinstance(v, int) and not isinstance(v, bool) and v >= 1}
    return raw, clean


def pedidos_efectivos(c, corrections):
    fixed = corrections.get(c.get("id"))
    return (fixed, True) if fixed else (veces_pedido(c), False)


def veces_pedido(c):
    """How many times it was asked for, per the file: stored requests + the ones only counted."""
    extra = c.get("pedidosExtra")
    return len(c.get("pedidos") or []) + (extra if isinstance(extra, int) and extra > 0 else 0)


# ---- links and requests --------------------------------------------------------------------


def safe_url(url):
    url = str(url or "").strip()
    try:
        parts = urlsplit(url)
    except ValueError:
        return None
    return url if parts.scheme in ("http", "https") and parts.netloc else None


def parse_enlace(raw):
    """'Title|URL' -> {"titulo", "url"}; raises UsageError when it is no good."""
    titulo, sep, url = str(raw).rpartition("|")
    titulo = " ".join(titulo.split()) if sep else ""
    if not titulo or not safe_url(url):
        raise UsageError(f"invalid link {raw!r}: use 'Title|https://…'")
    return {"titulo": cut(titulo, MAX_ENLACE_TITULO, "link title"), "url": safe_url(url)}


def medio_of(value):
    """slack|email|jira|reunion|otro, or a short free text. Empty = None."""
    m = " ".join(str(value or "").split())
    if not m:
        return None
    return norm(m) if norm(m) in MEDIOS else cut(m, MAX_MEDIO, "medio")


def pedido_obj(p):
    """A request as an object. Old format (only the date) = unknown channel (null)."""
    if isinstance(p, str):
        return {"fecha": p, "medio": None}
    if isinstance(p, dict):
        out = {"fecha": str(p.get("fecha") or ""), "medio": medio_of(p.get("medio"))}
        if safe_url(p.get("enlace")):
            out["enlace"] = safe_url(p.get("enlace"))
        return out
    return {"fecha": "", "medio": None}


def normalize(c):
    """When a row is touched: requests in the new format and size limits. pedidos[0] = pedidoEl."""
    pedidos = [pedido_obj(p) for p in (c.get("pedidos") or [])]
    if len(pedidos) > MAX_PEDIDOS:
        sobran = len(pedidos) - MAX_PEDIDOS
        # The first (pedidoEl) and the newest are kept; the ones in between are only counted.
        pedidos = [pedidos[0]] + pedidos[1 + sobran:]
        c["pedidosExtra"] = (c.get("pedidosExtra") or 0) + sobran
        warn(f"{c.get('id')}: {MAX_PEDIDOS} requests are kept; {sobran} stay only counted")
    c["pedidos"] = pedidos
    for campo, limite, nombre in (("paraQue", MAX_PARA_QUE, "paraQue"), ("consecuencia", MAX_CONSECUENCIA, "consecuencia")):
        if c.get(campo):
            c[campo] = cut(c[campo], limite, nombre)
    if "enlaces" in c:
        enlaces, urls = [], set()
        for e in c.get("enlaces") or []:
            url = safe_url(e.get("url")) if isinstance(e, dict) else None
            titulo = " ".join(str(e.get("titulo") or "").split()) if isinstance(e, dict) else ""
            if not url or not titulo or url in urls:
                continue
            urls.add(url)
            enlaces.append({"titulo": cut(titulo, MAX_ENLACE_TITULO, "link title"), "url": url})
        if len(enlaces) > MAX_ENLACES:
            warn(f"{c.get('id')}: {MAX_ENLACES} links are kept")
            enlaces = enlaces[:MAX_ENLACES]
        c["enlaces"] = enlaces
    return c


def nuevo_pedido(args):
    p = {"fecha": now_iso(args), "medio": medio_of(getattr(args, "medio", None))}
    if getattr(args, "enlace_pedido", None):
        if not safe_url(args.enlace_pedido):
            raise UsageError("--enlace-pedido must be an http(s) URL")
        p["enlace"] = safe_url(args.enlace_pedido)
    return p


# ---- prune ---------------------------------------------------------------------------------


def prune(data, path, now, dias=DIAS_CERRADOS):
    """Moves to "totales" the ones done more than `dias` days ago. Returns how many it pruned."""
    hoy = now.astimezone().date()
    _, corrections = read_corrections(path)
    keep, podados = [], 0
    for c in data["compromisos"]:
        hecho = local_date(c.get("hechoEl")) if c.get("estado") == "hecho" else None
        if hecho is None or (hoy - hecho).days <= dias:
            keep.append(c)
            continue
        podados += 1
        key = norm(c.get("persona"))
        t = data["totales"].setdefault(
            key, {"persona": c.get("persona"), "tareas": 0, "conPlazo": 0, "enPlazo": 0, "atrasoDias": 0, "pedidos": 0, "hasta": None}
        )
        t["tareas"] += 1
        a = atraso_dias(c, now)
        if a is not None:
            t["conPlazo"] += 1
            t["enPlazo"] += 1 if a <= 0 else 0
            t["atrasoDias"] = round(t["atrasoDias"] + max(0, a), 2)
        t["pedidos"] += pedidos_efectivos(c, corrections)[0]
        if t["hasta"] is None or hecho.isoformat() > t["hasta"]:
            t["hasta"] = hecho.isoformat()
    data["compromisos"] = keep
    return podados


def clean_corrections(path, data):
    raw, _ = read_corrections(path)
    pedidos = raw.get("pedidos") if isinstance(raw, dict) else None
    if not isinstance(pedidos, dict):
        return 0
    ids = {c.get("id") for c in data["compromisos"]}
    stale = [k for k in pedidos if k not in ids]
    for k in stale:
        del pedidos[k]
    if stale:
        write_json_atomic(corrections_path(path), raw)
    return len(stale)


def save(path, data, args):
    podados = prune(data, path, ahora(args))
    write_json_atomic(path, data)
    clean_corrections(path, data)
    if podados:
        print(f"pruned {podados} commitments done more than {DIAS_CERRADOS} days ago")


# ---- commands ------------------------------------------------------------------------------


def find(data, cid):
    for c in data["compromisos"]:
        if c.get("id") == cid:
            return c
    raise UsageError(f"no commitment with the id {cid}")


def new_id(data, fecha):
    prefix = f"c-{fecha.strftime('%Y%m%d')}-"
    used = [int(c["id"][len(prefix):]) for c in data["compromisos"] if str(c.get("id", "")).startswith(prefix) and c["id"][len(prefix):].isdigit()]
    return f"{prefix}{max(used, default=0) + 1}"


def cmd_add(args, path):
    if args.plazo is not None and args.plazo < 0:
        raise UsageError("--plazo is a whole number of days, 0 or more")
    if args.plazo is None and not args.sin_plazo and not args.vence:
        raise UsageError("give --vence DATE[THH:MM], --plazo N or --sin-plazo")
    vence = vence_iso(args.vence) if args.vence else None
    persona = cut(args.persona, MAX_PERSONA, "persona")
    tarea = cut(args.tarea, MAX_TAREA, "tarea")
    if not persona or not tarea:
        raise UsageError("--persona and --tarea cannot be empty")
    desarrollo = desarrollo_key(args.desarrollo) if args.desarrollo else None
    enlaces = [parse_enlace(e) for e in (args.enlace or [])]
    primero = nuevo_pedido(args)
    pedido = primero["fecha"]
    fecha = parse_when(pedido).date()
    with locked(path, exclusive=True):
        data = read(path)
        c = {
            "id": new_id(data, fecha),
            "persona": persona,
            "tarea": tarea,
            "desarrollo": desarrollo,
            "pedidoEl": pedido,
            "plazoDias": None,
            # --plazo N: N days after the request, at the same time.
            "venceEl": vence or ((parse_when(pedido) + dt.timedelta(days=args.plazo)).isoformat() if args.plazo is not None else None),
            "estado": "abierto",
            "hechoEl": None,
            "pedidos": [primero],
            "frena": bool(args.frena),
            "paraQue": args.para_que or None,
            "consecuencia": args.consecuencia or None,
            "enlaces": enlaces,
        }
        c["plazoDias"] = plazo_derivado(c)
        data["compromisos"].append(normalize(c))
        save(path, data, args)
    print(c["id"])


def cmd_remind(args, path):
    with locked(path, exclusive=True):
        data = read(path)
        c = find(data, args.id)
        if c.get("estado") == "hecho":
            raise UsageError(f"{args.id} is already done")
        c.setdefault("pedidos", []).append(nuevo_pedido(args))
        normalize(c)
        save(path, data, args)
    print(f"{args.id}: asked {veces_pedido(c)} times")


def cmd_done(args, path):
    with locked(path, exclusive=True):
        data = read(path)
        c = find(data, args.id)
        c["estado"] = "hecho"
        c["hechoEl"] = now_iso(args)
        normalize(c)
        save(path, data, args)
    print(f"{args.id}: done")


def cmd_set(args, path):
    if args.plazo is not None and args.plazo < 0:
        raise UsageError("--plazo is a whole number of days, 0 or more")
    tarea = cut(args.tarea, MAX_TAREA, "tarea") if args.tarea is not None else None
    if args.tarea is not None and not tarea:
        raise UsageError("--tarea cannot be empty")
    desarrollo = desarrollo_key(args.desarrollo) if args.desarrollo else None
    with locked(path, exclusive=True):
        data = read(path)
        c = find(data, args.id)
        changed = []
        if tarea is not None:
            c["tarea"] = tarea
            changed.append("tarea")
        if args.vence or args.plazo is not None or args.sin_plazo:
            if args.vence:
                c["venceEl"] = vence_iso(args.vence)
            elif args.sin_plazo:
                c["venceEl"] = None
            else:
                try:
                    inicio = parse_when(c.get("pedidoEl"))
                except UsageError:
                    raise UsageError(f"{args.id} has no valid pedidoEl to compute the due date")
                c["venceEl"] = (inicio + dt.timedelta(days=args.plazo)).isoformat()
            c["plazoDias"] = plazo_derivado(c)
            changed.append("plazo")
        if args.frena is not None:
            c["frena"] = args.frena
            changed.append("frena")
        if desarrollo or args.sin_desarrollo:
            c["desarrollo"] = None if args.sin_desarrollo else desarrollo
            changed.append("desarrollo")
        for flag, campo in ((args.para_que, "paraQue"), (args.consecuencia, "consecuencia")):
            if flag is not None:
                c[campo] = " ".join(flag.split()) or None
                changed.append(campo)
        if args.sin_enlaces or args.enlace or args.quitar_enlace:
            enlaces = [] if args.sin_enlaces else list(c.get("enlaces") or [])
            quitar = {safe_url(u) or u for u in (args.quitar_enlace or [])}
            enlaces = [e for e in enlaces if isinstance(e, dict) and e.get("url") not in quitar]
            enlaces += [parse_enlace(e) for e in (args.enlace or [])]
            c["enlaces"] = enlaces
            changed.append("enlaces")
        if not changed:
            raise UsageError("set got nothing to change")
        normalize(c)
        save(path, data, args)
    print(f"{args.id}: changed {', '.join(changed)}")


def momento(fecha):
    """To sort requests by date; an invalid date goes last."""
    try:
        return (0, parse_when(fecha).timestamp())
    except UsageError:
        return (1, 0)


def cmd_set_pedido(args, path):
    """Fixes request N (1 = the first). Keeps the date order and pedidoEl = the first."""
    if args.n < 1:
        raise UsageError("N starts at 1 (the first request)")
    fecha = parse_when(args.fecha).replace(microsecond=0).isoformat() if args.fecha else None
    if args.enlace_pedido and not safe_url(args.enlace_pedido):
        raise UsageError("--enlace-pedido must be an http(s) URL")
    if fecha is None and args.medio is None and not args.enlace_pedido and not args.sin_enlace_pedido:
        raise UsageError("set-pedido got nothing to change")
    with locked(path, exclusive=True):
        data = read(path)
        c = find(data, args.id)
        pedidos = [pedido_obj(p) for p in (c.get("pedidos") or [])]
        if args.n > len(pedidos):
            if args.n <= veces_pedido(c):
                raise UsageError(f"request {args.n} is only counted in pedidosExtra: its date and channel were not kept")
            raise UsageError(f"{args.id} has {len(pedidos)} requests")
        p = pedidos[args.n - 1]
        if fecha is not None:
            p["fecha"] = fecha
        if args.medio is not None:
            p["medio"] = medio_of(args.medio)
        if args.sin_enlace_pedido:
            p.pop("enlace", None)
        elif args.enlace_pedido:
            p["enlace"] = safe_url(args.enlace_pedido)
        pedidos.sort(key=lambda x: momento(x["fecha"]))
        c["pedidos"] = pedidos
        if pedidos[0]["fecha"] != c.get("pedidoEl"):
            # venceEl is the source: it does not move; plazoDias is derived again.
            c["pedidoEl"] = pedidos[0]["fecha"]
            c["plazoDias"] = plazo_derivado(c)
        normalize(c)
        save(path, data, args)
    print(f"{args.id}: request {args.n} fixed; pedidoEl {c['pedidoEl']}, due {vence_texto(c) or 'no deadline'}")


# ---- notes ---------------------------------------------------------------------------------


def nota_texto(args):
    """The text of --texto or --texto-file: refused over 500 characters (never cut)."""
    if args.texto_file:
        try:
            with open(args.texto_file, encoding="utf-8") as f:
                texto = f.read()
        except OSError as e:
            raise UsageError(f"could not read {args.texto_file}: {e}")
    else:
        texto = args.texto or ""
    texto = texto.strip()
    if not texto:
        raise UsageError("the text is empty")
    if len(texto) > MAX_NOTA:
        raise UsageError(f"the text has {len(texto)} characters; the maximum is {MAX_NOTA}")
    return texto


def nota_fecha(args):
    """YYYY-MM-DD or ISO date-time; defaults to today."""
    if not args.fecha:
        return dt.datetime.now().astimezone().date().isoformat()
    value = args.fecha.strip()
    try:
        if len(value) == 10:
            return dt.date.fromisoformat(value).isoformat()
        return parse_when(value).replace(microsecond=0).isoformat()
    except ValueError:
        raise UsageError(f"invalid date: {value!r} (use YYYY-MM-DD)")


def nota_n(c, n):
    notas = c.get("notas") or []
    if not 1 <= n <= len(notas):
        raise UsageError(f"{c.get('id')} has {len(notas)} notes (N starts at 1)")
    return notas


def cmd_nota(args, path):
    """Adds a note at the end. At 30 notes it is refused: remove or fix one."""
    texto, fecha = nota_texto(args), nota_fecha(args)
    with locked(path, exclusive=True):
        data = read(path)
        c = find(data, args.id)
        notas = c.setdefault("notas", [])
        if len(notas) >= MAX_NOTAS:
            raise UsageError(f"{args.id} already has {MAX_NOTAS} notes: fix one with set-nota or remove one with quitar-nota")
        notas.append({"fecha": fecha, "texto": texto})
        save(path, data, args)
    print(f"{args.id}: note {len(notas)} added ({fecha})")


def cmd_set_nota(args, path):
    texto = nota_texto(args) if (args.texto or args.texto_file) else None
    fecha = nota_fecha(args) if args.fecha else None
    if texto is None and fecha is None:
        raise UsageError("set-nota got nothing to change")
    with locked(path, exclusive=True):
        data = read(path)
        c = find(data, args.id)
        nota = nota_n(c, args.n)[args.n - 1]
        if texto is not None:
            nota["texto"] = texto
        if fecha is not None:
            nota["fecha"] = fecha
        save(path, data, args)
    print(f"{args.id}: note {args.n} fixed")


def cmd_quitar_nota(args, path):
    with locked(path, exclusive=True):
        data = read(path)
        c = find(data, args.id)
        nota_n(c, args.n).pop(args.n - 1)
        if not c["notas"]:
            del c["notas"]
        save(path, data, args)
    print(f"{args.id}: note {args.n} removed")


# ---- replies --------------------------------------------------------------------------------


def respuesta_fecha(args):
    """ISO date-time (or YYYY-MM-DD); defaults to now."""
    if not args.fecha:
        return now_iso(args)
    value = args.fecha.strip()
    try:
        if len(value) == 10:
            return dt.date.fromisoformat(value).isoformat()
        return parse_when(value).replace(microsecond=0).isoformat()
    except ValueError:
        raise UsageError(f"invalid date: {value!r} (use ISO or YYYY-MM-DD)")


def marcar_hecho_si_total(c, r):
    """A reply with total coverage closes the commitment with its date (if it was still open)."""
    if r["cobertura"] == "total" and c.get("estado") != "hecho":
        c["estado"] = "hecho"
        c["hechoEl"] = r["fecha"]
        return True
    return False


def dias_desde(fecha, hoy):
    d = local_date(fecha) if fecha else None
    return None if d is None else (hoy - d).days


def cmd_respuesta(args, path):
    """Records a reply. --cobertura total marks the commitment done in the same write."""
    texto, fecha = nota_texto(args), respuesta_fecha(args)
    if args.enlace and not safe_url(args.enlace):
        raise UsageError("--enlace must be an http(s) URL")
    r = {"fecha": fecha, "medio": medio_of(args.medio), "texto": texto, "cobertura": args.cobertura}
    if args.enlace:
        r["enlace"] = safe_url(args.enlace)
    with locked(path, exclusive=True):
        data = read(path)
        c = find(data, args.id)
        respuestas = c.setdefault("respuestas", [])
        if len(respuestas) >= MAX_RESPUESTAS:
            raise UsageError(f"{args.id} already has {MAX_RESPUESTAS} replies: fix one with set-respuesta or remove one with quitar-respuesta")
        respuestas.append(r)
        cerrado = marcar_hecho_si_total(c, r)
        normalize(c)
        save(path, data, args)
    print(f"{args.id}: reply {len(respuestas)} added ({args.cobertura})" + (" and marked done" if cerrado else ""))


def respuesta_n(c, n):
    respuestas = c.get("respuestas") or []
    if not 1 <= n <= len(respuestas):
        raise UsageError(f"{c.get('id')} has {len(respuestas)} replies (N starts at 1)")
    return respuestas


def cmd_set_respuesta(args, path):
    texto = nota_texto(args) if (args.texto or args.texto_file) else None
    fecha = respuesta_fecha(args) if args.fecha else None
    if args.enlace and not safe_url(args.enlace):
        raise UsageError("--enlace must be an http(s) URL")
    if texto is None and fecha is None and args.medio is None and args.cobertura is None and not args.enlace and not args.sin_enlace:
        raise UsageError("set-respuesta got nothing to change")
    with locked(path, exclusive=True):
        data = read(path)
        c = find(data, args.id)
        r = respuesta_n(c, args.n)[args.n - 1]
        if texto is not None:
            r["texto"] = texto
        if fecha is not None:
            r["fecha"] = fecha
        if args.medio is not None:
            r["medio"] = medio_of(args.medio)
        if args.cobertura is not None:
            r["cobertura"] = args.cobertura
        if args.sin_enlace:
            r.pop("enlace", None)
        elif args.enlace:
            r["enlace"] = safe_url(args.enlace)
        cerrado = marcar_hecho_si_total(c, r)
        save(path, data, args)
    print(f"{args.id}: reply {args.n} fixed" + (" and marked done" if cerrado else ""))


def cmd_quitar_respuesta(args, path):
    with locked(path, exclusive=True):
        data = read(path)
        c = find(data, args.id)
        respuesta_n(c, args.n).pop(args.n - 1)
        if not c["respuestas"]:
            del c["respuestas"]
        save(path, data, args)
    print(f"{args.id}: reply {args.n} removed")


def cmd_remove(args, path):
    """Removes a commitment entered by mistake. Asks for --si so nothing goes by accident."""
    if not args.si:
        raise UsageError(f"remove deletes {args.id} for good: run the command again with --si to confirm")
    with locked(path, exclusive=True):
        data = read(path)
        c = find(data, args.id)
        data["compromisos"] = [x for x in data["compromisos"] if x is not c]
        save(path, data, args)
    print(f"{args.id}: removed ({c.get('persona')} · {c.get('tarea')})")


MEDIO_TEXTO = {"slack": "Slack", "email": "email", "jira": "Jira", "reunion": "meeting", "otro": "other"}


def cmd_get(args, path):
    """A commitment in full, as text, to review it without listing everything."""
    now = ahora(args)
    with locked(path, exclusive=False):
        data = read(path)
    c = find(data, args.id)
    _, corrections = read_corrections(path)
    n, fixed = pedidos_efectivos(c, corrections)
    out = [
        f"id: {c.get('id')}",
        f"person: {c.get('persona')}",
        f"task: {c.get('tarea')}",
        f"status: {c.get('estado')}" + (f" (done on {c.get('hechoEl')})" if c.get("estado") == "hecho" else ""),
        f"asked on: {c.get('pedidoEl')}",
        "due: " + (vence_texto(c) or "no deadline"),
        "late: " + atraso_texto(c, now),
        "holds up: " + ((c.get("desarrollo") or "something") if c.get("frena") else "no") + (f" · development {c['desarrollo']}" if c.get("desarrollo") and not c.get("frena") else ""),
        f"what for: {c.get('paraQue') or '-'}",
        f"consequence: {c.get('consecuencia') or '-'}",
    ]
    enlaces = c.get("enlaces") or []
    out.append(f"links ({len(enlaces)}):" if enlaces else "links: -")
    out += [f"  - {e.get('titulo')}: {e.get('url')}" for e in enlaces if isinstance(e, dict)]
    out.append(f"requests ({n}{', corrected by the owner; the file says ' + str(veces_pedido(c)) if fixed else ''}):")
    for p in (c.get("pedidos") or []):
        o = pedido_obj(p)
        medio = MEDIO_TEXTO.get(o["medio"], o["medio"]) if o["medio"] else "unknown channel"
        out.append(f"  - {o['fecha']} · {medio}" + (f" · {o['enlace']}" if o.get("enlace") else ""))
    respuestas = c.get("respuestas") or []
    out.append(f"replies ({len(respuestas)}):" if respuestas else "replies: -")
    for i, r in enumerate(respuestas, 1):
        medio = MEDIO_TEXTO.get(r.get("medio"), r.get("medio")) if r.get("medio") else "medio desconocido"
        out.append(f"  {i}. {r.get('fecha')} · {medio} · {r.get('cobertura')}: {r.get('texto')}" + (f" · {r['enlace']}" if r.get("enlace") else ""))
    notas = c.get("notas") or []
    out.append(f"notes ({len(notas)}):" if notas else "notes: -")
    for i, nota in enumerate(notas, 1):
        out.append(f"  {i}. {nota.get('fecha')}: {nota.get('texto')}")
    if c.get("pedidosExtra"):
        out.append(f"  (+{c['pedidosExtra']} older requests, only counted)")
    print("\n".join(out))


def sort_key(c, now):
    a = atraso(c, now)
    return (0 if c.get("frena") else 1, -(a if a is not None else -10**12), str(c.get("pedidoEl") or ""))


def line(c, now, corrections):
    hoy = now.astimezone().date()
    vence = f"due {vence_texto(c)}" if vence_texto(c) else "no deadline"
    atr = atraso_texto(c, now)
    atr = atr if atr in ("-", "on time") else f"late {atr}"
    n, fixed = pedidos_efectivos(c, corrections)
    frena = f"holds up {c.get('desarrollo') or 'something'}" if c.get("frena") else "-"
    tarea = str(c.get("tarea", ""))
    tarea = tarea if len(tarea) <= 60 else tarea[:59] + "…"
    if c.get("notas"):
        tarea += f" [{len(c['notas'])} notes]"
    if c.get("respuestas"):
        dias = dias_desde(max(str(r.get("fecha") or "") for r in c["respuestas"]), hoy)
        tarea += f" [{len(c['respuestas'])} replies, last {dias} d ago]" if dias is not None else f" [{len(c['respuestas'])} replies]"
    return f"{c.get('id')}\t{c.get('persona')}\t{c.get('estado')}\t{vence}\t{atr}\tasked {n}{'*' if fixed else ''}\t{frena}\t{tarea}"


def cmd_list(args, path):
    now = ahora(args)
    with locked(path, exclusive=False):
        data = read(path)
    _, corrections = read_corrections(path)
    rows = data["compromisos"]
    if not args.todos:
        rows = [c for c in rows if c.get("estado") != "hecho"]
    if args.persona:
        rows = [c for c in rows if norm(args.persona) in norm(c.get("persona"))]
    if args.vencidas:
        rows = [c for c in rows if c.get("estado") != "hecho" and (atraso(c, now) or 0) > 0]
    if args.frenan:
        rows = [c for c in rows if c.get("frena")]
    rows = sorted(rows, key=lambda c: sort_key(c, now))
    for c in rows:
        print(line(c, now, corrections))
    print(f"({len(rows)} of {len(data['compromisos'])} commitments)", file=sys.stderr)


def cmd_prune(args, path):
    with locked(path, exclusive=True):
        data = read(path)
        podados = prune(data, path, ahora(args), args.dias)
        write_json_atomic(path, data)
        limpias = clean_corrections(path, data)
    print(f"pruned {podados}; {len(data['compromisos'])} remain")
    if limpias:
        print(f"removed {limpias} corrections of ids that no longer exist")



# ---- stats ---------------------------------------------------------------------------------

STATS_AVISO_TOKENS = 8000
_row_name = lambda c: f"{c.get('id')}  {c.get('persona')}: {str(c.get('tarea', ''))[:50]}"
_list_argv = lambda path, args: ["--archivo", path] + (["--hoy", args.hoy] if args.hoy else []) + ["list"]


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
    rows = data['compromisos']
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
    p = argparse.ArgumentParser(prog="compromisos.py", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--archivo", help="data file (default: $COMPROMISOS_FILE or ~/.orca/compromisos.json)")
    p.add_argument("--hoy", help="today's date YYYY-MM-DD for lateness and prune (at 12:00; default, now)")
    p.add_argument("--ahora", metavar="ISO", help="reference moment for lateness and prune (for tests)")
    sub = p.add_subparsers(dest="cmd", required=True)

    s = sub.add_parser("add", help="creates a commitment")
    s.add_argument("--persona", required=True)
    s.add_argument("--tarea", required=True)
    g = s.add_mutually_exclusive_group()
    g.add_argument("--vence", metavar="ISO", help="YYYY-MM-DDTHH:MM (local time without a zone) or YYYY-MM-DD (end of the day)")
    g.add_argument("--plazo", type=int, metavar="DAYS", help="shortcut: due N days after the request, at the same time")
    g.add_argument("--sin-plazo", action="store_true")
    s.add_argument("--desarrollo", metavar="'client|title'")
    s.add_argument("--frena", action="store_true")
    s.add_argument("--para-que", metavar="TEXT", help="what it is for (≤200)")
    s.add_argument("--consecuencia", metavar="TEXT", help="what happens if it is not done (≤200)")
    s.add_argument("--enlace", action="append", metavar="'Title|URL'", help="repeatable, up to 10")
    s.add_argument("--medio", metavar="M", help="how it was asked: slack|email|jira|reunion|otro (or a short text)")
    s.add_argument("--enlace-pedido", metavar="URL", help="link to the request (message, email, ticket)")
    s.add_argument("--fecha", metavar="ISO")
    s.set_defaults(fn=cmd_add)

    s = sub.add_parser("remind", help="records another request")
    s.add_argument("id")
    s.add_argument("--medio", metavar="M")
    s.add_argument("--enlace-pedido", metavar="URL")
    s.add_argument("--fecha", metavar="ISO")
    s.set_defaults(fn=cmd_remind)

    s = sub.add_parser("done", help="marks it done")
    s.add_argument("id")
    s.add_argument("--fecha", metavar="ISO")
    s.set_defaults(fn=cmd_done)

    s = sub.add_parser("set", help="changes task, deadline, frena or development")
    s.add_argument("id")
    s.add_argument("--tarea")
    g = s.add_mutually_exclusive_group()
    g.add_argument("--vence", metavar="ISO", help="YYYY-MM-DDTHH:MM (local time without a zone) or YYYY-MM-DD (end of the day)")
    g.add_argument("--plazo", type=int, metavar="DAYS", help="shortcut: due N days after the request, at the same time")
    g.add_argument("--sin-plazo", action="store_true")
    g = s.add_mutually_exclusive_group()
    g.add_argument("--frena", dest="frena", action="store_const", const=True, default=None)
    g.add_argument("--no-frena", dest="frena", action="store_const", const=False)
    g = s.add_mutually_exclusive_group()
    g.add_argument("--desarrollo", metavar="'client|title'")
    g.add_argument("--sin-desarrollo", action="store_true")
    s.add_argument("--para-que", metavar="TEXT", help="empty clears it")
    s.add_argument("--consecuencia", metavar="TEXT", help="empty clears it")
    s.add_argument("--enlace", action="append", metavar="'Title|URL'", help="adds a link (repeatable)")
    s.add_argument("--quitar-enlace", action="append", metavar="URL", help="removes the link with that URL (repeatable)")
    s.add_argument("--sin-enlaces", action="store_true", help="removes all links")
    s.set_defaults(fn=cmd_set)

    for name, fn, helptext in (("nota", cmd_nota, "adds a note (what the person said)"), ("set-nota", cmd_set_nota, "fixes note N")):
        s = sub.add_parser(name, help=helptext)
        s.add_argument("id")
        if name == "set-nota":
            s.add_argument("n", type=int, metavar="N")
        g = s.add_mutually_exclusive_group(required=name == "nota")
        g.add_argument("--texto", metavar="TEXT", help="Markdown, ≤500 characters")
        g.add_argument("--texto-file", metavar="FILE.md")
        s.add_argument("--fecha", metavar="YYYY-MM-DD", help="default, today")
        s.set_defaults(fn=fn)

    for name, fn, helptext in (("respuesta", cmd_respuesta, "records a reply"), ("set-respuesta", cmd_set_respuesta, "fixes reply N")):
        s = sub.add_parser(name, help=helptext)
        s.add_argument("id")
        if name == "set-respuesta":
            s.add_argument("n", type=int, metavar="N")
        g = s.add_mutually_exclusive_group(required=name == "respuesta")
        g.add_argument("--texto", metavar="TEXT", help="Markdown, ≤500 characters")
        g.add_argument("--texto-file", metavar="FILE.md")
        s.add_argument("--cobertura", choices=COBERTURAS, required=name == "respuesta", help="total marks the commitment done")
        s.add_argument("--medio", metavar="M")
        g = s.add_mutually_exclusive_group()
        g.add_argument("--enlace", metavar="URL")
        if name == "set-respuesta":
            g.add_argument("--sin-enlace", action="store_true")
        s.add_argument("--fecha", metavar="ISO", help="default, now")
        s.set_defaults(fn=fn)

    s = sub.add_parser("quitar-respuesta", help="removes reply N")
    s.add_argument("id")
    s.add_argument("n", type=int, metavar="N")
    s.set_defaults(fn=cmd_quitar_respuesta)

    s = sub.add_parser("quitar-nota", help="removes note N")
    s.add_argument("id")
    s.add_argument("n", type=int, metavar="N")
    s.set_defaults(fn=cmd_quitar_nota)

    s = sub.add_parser("set-pedido", help="fixes a request (1 = the first)")
    s.add_argument("id")
    s.add_argument("n", type=int, metavar="N")
    s.add_argument("--fecha", metavar="ISO")
    s.add_argument("--medio", metavar="M")
    g = s.add_mutually_exclusive_group()
    g.add_argument("--enlace-pedido", metavar="URL")
    g.add_argument("--sin-enlace-pedido", action="store_true")
    s.set_defaults(fn=cmd_set_pedido)

    s = sub.add_parser("remove", help="removes a commitment entered by mistake (asks for --si)")
    s.add_argument("id")
    s.add_argument("--si", action="store_true", help="confirms the removal")
    s.set_defaults(fn=cmd_remove)

    s = sub.add_parser("get", help="a commitment in full")
    s.add_argument("id")
    s.set_defaults(fn=cmd_get)

    s = sub.add_parser("list", help="one line per commitment")
    s.add_argument("--persona")
    s.add_argument("--vencidas", action="store_true")
    s.add_argument("--frenan", action="store_true")
    s.add_argument("--todos", action="store_true", help="includes the done ones")
    s.set_defaults(fn=cmd_list)

    s = sub.add_parser("stats", help="bytes and estimated tokens of the file and of list")
    s.set_defaults(fn=cmd_stats)

    s = sub.add_parser("prune", help="moves old done ones to totals")
    s.add_argument("--dias", type=int, default=DIAS_CERRADOS)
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
        print(f"error: the file is not valid JSON ({e})", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
