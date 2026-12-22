#!/usr/bin/env python3
"""Tests for compromisos.py. They run in a temporary folder: they never touch ~/.orca/compromisos.json.

    python3 ~/.orca/bin/test_compromisos.py
"""

import json
import os
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPT = os.path.join(HERE, "compromisos.py")
REAL = os.path.realpath(os.path.expanduser("~/.orca/compromisos.json"))


class CompromisosTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.file = os.path.join(self.dir.name, "compromisos.json")
        self.fixes = os.path.join(self.dir.name, "compromisos.correcciones.json")
        self.assertNotEqual(os.path.realpath(self.file), REAL)

    def tearDown(self):
        self.dir.cleanup()

    def cli(self, *args, check=True, hoy="2026-12-21"):
        env = {**os.environ, "COMPROMISOS_FILE": self.file, "TZ": "America/Argentina/Buenos_Aires"}
        p = subprocess.run([sys.executable, SCRIPT, "--hoy", hoy, *args], capture_output=True, text=True, env=env)
        if check and p.returncode != 0:
            self.fail(f"exit {p.returncode}: {p.stderr}")
        return p

    def data(self):
        with open(self.file, encoding="utf-8") as f:
            return json.load(f)

    def add(self, persona, tarea, *extra, fecha="2026-12-16T10:00:00-03:00", hoy="2026-12-21"):
        return self.cli("add", "--persona", persona, "--tarea", tarea, "--fecha", fecha, *extra, hoy=hoy).stdout.strip()

    def test_add_creates_the_documented_shape(self):
        cid = self.add("Ana Pérez", "Enviar credenciales", "--plazo", "2", "--desarrollo", "Acmé Store|Checkout  Redesign", "--frena")
        self.assertEqual(cid, "c-20261216-1")
        c = self.data()["compromisos"][0]
        self.assertEqual(c, {
            "id": "c-20261216-1",
            "persona": "Ana Pérez",
            "tarea": "Enviar credenciales",
            "desarrollo": "acme store|checkout redesign",
            "pedidoEl": "2026-12-16T10:00:00-03:00",
            "plazoDias": 2,
            "venceEl": "2026-12-18T10:00:00-03:00",
            "estado": "abierto",
            "hechoEl": None,
            "pedidos": [{"fecha": "2026-12-16T10:00:00-03:00", "medio": None}],
            "frena": True,
            "paraQue": None,
            "consecuencia": None,
            "enlaces": [],
        })
        self.assertEqual(self.data()["version"], 1)
        self.assertEqual(self.add("Juan", "Otra", "--sin-plazo"), "c-20261216-2")
        self.assertIsNone(self.data()["compromisos"][1]["venceEl"])

    def test_add_validates_and_cuts(self):
        p = self.cli("add", "--persona", "A", "--tarea", "T", check=False)
        self.assertEqual(p.returncode, 2)
        self.assertIn("--plazo N or --sin-plazo", p.stderr)
        self.assertFalse(os.path.exists(self.file))
        p = self.cli("add", "--persona", "A", "--tarea", "T", "--plazo", "1", "--desarrollo", "sin barra", check=False)
        self.assertEqual(p.returncode, 2)
        p = self.cli("add", "--persona", "P" * 80, "--tarea", "T" * 200, "--sin-plazo")
        c = self.data()["compromisos"][0]
        self.assertEqual((len(c["persona"]), len(c["tarea"])), (60, 120))
        self.assertIn("persona cut", p.stderr)
        self.assertIn("tarea cut", p.stderr)

    def test_remind_and_done(self):
        cid = self.add("Ana", "T", "--plazo", "2")
        self.assertEqual(self.cli("remind", cid, "--fecha", "2026-12-19T09:30:00-03:00").stdout.strip(), f"{cid}: asked 2 times")
        self.cli("done", cid, "--fecha", "2026-12-20T18:00:00-03:00")
        c = self.data()["compromisos"][0]
        self.assertEqual((c["estado"], c["hechoEl"], len(c["pedidos"])), ("hecho", "2026-12-20T18:00:00-03:00", 2))
        p = self.cli("remind", cid, check=False)
        self.assertEqual(p.returncode, 2)
        self.assertEqual(self.cli("done", "c-nope", check=False).returncode, 2)

    def test_list_orders_by_blocking_then_delay_and_filters(self):
        a = self.add("Ana", "Frena y atrasada 3", "--plazo", "2", "--frena", "--desarrollo", "Acme|Checkout")
        b = self.add("Juan", "Atrasada 5", "--plazo", "0")
        c = self.add("Ana", "En plazo", "--plazo", "10")
        d = self.add("Luis", "Sin plazo", "--sin-plazo")
        e = self.add("Ana", "Hecha", "--plazo", "1")
        self.cli("done", e, "--fecha", "2026-12-17T10:00:00-03:00")
        self.cli("remind", b)
        out = self.cli("list").stdout.strip().splitlines()
        self.assertEqual([l.split("\t")[0] for l in out], [a, b, c, d])
        self.assertEqual(out[0].split("\t")[3:7], ["due 2026-12-18 10:00", "late 3 d", "asked 1", "holds up acme|checkout"])
        self.assertEqual(out[1].split("\t")[4:6], ["late 5 d", "asked 2"])
        self.assertEqual(out[2].split("\t")[4], "on time")
        self.assertEqual(out[3].split("\t")[3:5], ["no deadline", "-"])
        self.assertEqual([l.split("\t")[0] for l in self.cli("list", "--vencidas").stdout.splitlines()], [a, b])
        self.assertEqual([l.split("\t")[0] for l in self.cli("list", "--frenan").stdout.splitlines()], [a])
        self.assertEqual(len(self.cli("list", "--persona", "ana").stdout.splitlines()), 2)
        self.assertEqual(len(self.cli("list", "--todos").stdout.splitlines()), 5)

    def test_owner_correction_overrides_the_count_and_is_cleaned(self):
        cid = self.add("Ana", "T", "--plazo", "1")
        with open(self.fixes, "w") as f:
            json.dump({"pedidos": {cid: 4, "c-viejo-1": 2}, "otro": 1}, f)
        self.assertIn("\tasked 4*\t", self.cli("list").stdout)
        self.cli("prune")
        with open(self.fixes) as f:
            self.assertEqual(json.load(f), {"pedidos": {cid: 4}, "otro": 1})

    def test_closed_rows_live_90_days_then_fold_into_totals(self):
        # Built as of 2026-10-01, when none of them is 90 days old yet.
        oct1 = "2026-10-01"
        late = self.add("Ana Pérez", "Tarde", "--plazo", "1", fecha="2026-08-01T10:00:00-03:00", hoy=oct1)
        self.cli("remind", late, "--fecha", "2026-08-05T10:00:00-03:00", hoy=oct1)
        self.cli("done", late, "--fecha", "2026-08-06T10:00:00-03:00", hoy=oct1)
        ontime = self.add("ana perez", "A tiempo", "--plazo", "5", fecha="2026-08-02T10:00:00-03:00", hoy=oct1)
        self.cli("done", ontime, "--fecha", "2026-08-03T10:00:00-03:00", hoy=oct1)
        free = self.add("Ana Pérez", "Sin plazo", "--sin-plazo", fecha="2026-08-02T10:00:00-03:00", hoy=oct1)
        self.cli("done", free, "--fecha", "2026-09-25T10:00:00-03:00", hoy=oct1)
        self.assertEqual(len(self.data()["compromisos"]), 3)
        with open(self.fixes, "w") as f:
            json.dump({"pedidos": {ontime: 3}}, f)
        # On 2026-12-21: the first two closed more than 90 days ago; the third did not.
        p = self.cli("add", "--persona", "Ana", "--tarea", "Nueva", "--sin-plazo")
        self.assertIn("pruned 2", p.stdout)
        d = self.data()
        self.assertEqual([c["id"] for c in d["compromisos"]], [free, "c-20261221-1"])
        self.assertEqual(d["totales"], {"ana perez": {
            "persona": "Ana Pérez", "tareas": 2, "conPlazo": 2, "enPlazo": 1, "atrasoDias": 4, "pedidos": 5, "hasta": "2026-08-06",
        }})
        with open(self.fixes) as f:
            self.assertEqual(json.load(f), {"pedidos": {}})
        self.assertIn("pruned 1", self.cli("prune", hoy="2026-12-25").stdout)
        self.assertEqual(self.data()["totales"]["ana perez"]["tareas"], 3)

    def test_atomic_write_keeps_unknown_fields_and_never_prints_the_file(self):
        with open(self.file, "w", encoding="utf-8") as f:
            json.dump({"version": 1, "compromisos": [], "totales": {}, "extra": {"a": 1}}, f)
        cid = self.add("Ana", "Secreta tarea larguísima " + "x" * 50, "--plazo", "1")
        self.assertEqual(self.data()["extra"], {"a": 1})
        self.assertEqual([n for n in os.listdir(self.dir.name) if n.endswith(".tmp")], [])
        out = self.cli("list").stdout
        self.assertNotIn("pedidoEl", out)
        self.assertNotIn("{", out)
        self.assertTrue(out.split("\t")[-1].strip().endswith("…"))
        self.assertTrue(cid)

    def test_a_broken_corrections_file_is_ignored(self):
        self.add("Ana", "T", "--plazo", "1")
        with open(self.fixes, "w") as f:
            f.write("{ roto")
        p = self.cli("list")
        self.assertIn("\tasked 1\t", p.stdout)
        self.assertIn("ignoring", p.stderr)

    def test_concurrent_adds_get_unique_ids(self):
        env = {**os.environ, "COMPROMISOS_FILE": self.file}
        procs = [subprocess.Popen([sys.executable, SCRIPT, "add", "--persona", "A", "--tarea", f"T{i}", "--sin-plazo", "--fecha", "2026-12-21T10:00:00-03:00"], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL) for i in range(8)]
        for p in procs:
            self.assertEqual(p.wait(), 0)
        ids = [c["id"] for c in self.data()["compromisos"]]
        self.assertEqual(sorted(ids), sorted(f"c-20261221-{i}" for i in range(1, 9)))

    def test_desarrollo_keys_match_the_shared_vectors(self):
        sys.path.insert(0, HERE)
        import compromisos
        with open(os.path.join(HERE, "..", "src", "key-vectors.json"), encoding="utf-8") as f:
            vectors = json.load(f)["vectors"]
        for v in vectors:
            if v["titulo"].strip():
                self.assertEqual(compromisos.desarrollo_key(f"{v['cliente']}|{v['titulo']}"), v["key"], v)

    def test_the_example_file_follows_the_format(self):
        with open(os.path.join(HERE, "compromisos.example.json"), encoding="utf-8") as f:
            example = json.load(f)
        with open(self.file, "w", encoding="utf-8") as f:
            json.dump(example, f, ensure_ascii=False)
        out = self.cli("list").stdout.strip().splitlines()
        self.assertEqual([l.split("\t")[0] for l in out], ["c-20261216-1", "c-20261217-1"])
        self.assertIn("late 3 d", out[0])

    def test_set_changes_only_what_is_given_and_recomputes_the_due_date(self):
        cid = self.add("Ana", "Vieja", "--plazo", "2", "--frena", "--desarrollo", "Acme|Checkout")
        before = self.data()["compromisos"][0]
        self.assertEqual(self.cli("set", cid, "--plazo", "5").stdout.strip(), f"{cid}: changed plazo")
        c = self.data()["compromisos"][0]
        # --plazo N: N days after the request, at the request's time.
        self.assertEqual((c["plazoDias"], c["venceEl"]), (5, "2026-12-21T10:00:00-03:00"))
        self.assertEqual({k: v for k, v in c.items() if k not in ("plazoDias", "venceEl")}, {k: v for k, v in before.items() if k not in ("plazoDias", "venceEl")})
        self.cli("set", cid, "--tarea", "Nueva", "--no-frena", "--sin-desarrollo")
        c = self.data()["compromisos"][0]
        self.assertEqual((c["tarea"], c["frena"], c["desarrollo"]), ("Nueva", False, None))
        self.cli("set", cid, "--sin-plazo", "--frena", "--desarrollo", "Globex|API")
        c = self.data()["compromisos"][0]
        self.assertEqual((c["plazoDias"], c["venceEl"], c["frena"], c["desarrollo"]), (None, None, True, "globex|api"))
        before = self.data()
        for bad in (["set", cid], ["set", cid, "--plazo", "-1"], ["set", "c-nope", "--frena"], ["set", cid, "--frena", "--no-frena"]):
            self.assertEqual(self.cli(*bad, check=False).returncode, 2, bad)
        self.assertEqual(self.data(), before)

    # ---- purpose, consequence, links and requests with a channel ----------------------------

    def test_add_with_purpose_consequence_links_and_first_ask(self):
        cid = self.add(
            "Ana", "Credenciales", "--plazo", "2",
            "--para-que", "Probar el checkout en staging",
            "--consecuencia", "Sin acceso no se puede validar el pago " + "x" * 300,
            "--enlace", "ABC-123 Ticket|https://tracker.example.com/ABC-123",
            "--enlace", "Hilo|https://chat.example.com/t/1",
            "--medio", "Slack", "--enlace-pedido", "https://chat.example.com/m/1",
        )
        c = self.data()["compromisos"][0]
        self.assertEqual(c["paraQue"], "Probar el checkout en staging")
        self.assertEqual(len(c["consecuencia"]), 200)
        self.assertEqual([e["titulo"] for e in c["enlaces"]], ["ABC-123 Ticket", "Hilo"])
        self.assertEqual(c["pedidos"], [{"fecha": "2026-12-16T10:00:00-03:00", "medio": "slack", "enlace": "https://chat.example.com/m/1"}])
        self.assertEqual(c["pedidos"][0]["fecha"], c["pedidoEl"])
        for bad in (["--enlace", "sin url"], ["--enlace", "Malo|javascript:alert(1)"], ["--enlace-pedido", "file:///x"]):
            p = self.cli("add", "--persona", "A", "--tarea", "T", "--sin-plazo", *bad, check=False)
            self.assertEqual(p.returncode, 2, bad)
        self.assertEqual(len(self.data()["compromisos"]), 1)
        self.assertTrue(cid)

    def test_remind_records_channel_and_link_and_reads_the_old_format(self):
        with open(self.file, "w", encoding="utf-8") as f:
            json.dump({"version": 1, "compromisos": [
                {"id": "c-1", "persona": "Ana", "tarea": "Vieja", "desarrollo": None, "pedidoEl": "2026-12-10T10:00:00-03:00",
                 "plazoDias": 3, "venceEl": "2026-12-13", "estado": "abierto", "hechoEl": None,
                 "pedidos": ["2026-12-10T10:00:00-03:00", "2026-12-12T10:00:00-03:00"], "frena": False},
                {"id": "c-2", "persona": "Juan", "tarea": "Intacta", "pedidoEl": "2026-12-10T10:00:00-03:00",
                 "plazoDias": None, "venceEl": None, "estado": "abierto", "hechoEl": None, "pedidos": ["2026-12-10T10:00:00-03:00"], "frena": False},
            ], "totales": {}}, f)
        self.assertIn("\tasked 2\t", self.cli("list", "--persona", "ana").stdout)
        out = self.cli("remind", "c-1", "--medio", "email", "--enlace-pedido", "https://mail.example.com/m/9", "--fecha", "2026-12-20T09:00:00-03:00").stdout
        self.assertIn("asked 3 times", out)
        c1, c2 = self.data()["compromisos"]
        self.assertEqual(c1["pedidos"], [
            {"fecha": "2026-12-10T10:00:00-03:00", "medio": None},
            {"fecha": "2026-12-12T10:00:00-03:00", "medio": None},
            {"fecha": "2026-12-20T09:00:00-03:00", "medio": "email", "enlace": "https://mail.example.com/m/9"},
        ])
        # A row nobody touched keeps the old format.
        self.assertEqual(c2["pedidos"], ["2026-12-10T10:00:00-03:00"])
        self.cli("remind", "c-2", "--medio", "Llamada de WhatsApp larguísima de verdad")
        self.assertEqual(len(self.data()["compromisos"][1]["pedidos"][1]["medio"]), 20)

    def test_set_changes_purpose_consequence_and_links(self):
        cid = self.add("Ana", "T", "--plazo", "1", "--enlace", "Uno|https://e.com/1", "--enlace", "Dos|https://e.com/2")
        self.cli("set", cid, "--para-que", "Para X", "--consecuencia", "Se atrasa Y", "--quitar-enlace", "https://e.com/1", "--enlace", "Tres|https://e.com/3")
        c = self.data()["compromisos"][0]
        self.assertEqual((c["paraQue"], c["consecuencia"]), ("Para X", "Se atrasa Y"))
        self.assertEqual([e["url"] for e in c["enlaces"]], ["https://e.com/2", "https://e.com/3"])
        self.cli("set", cid, "--para-que", "", "--sin-enlaces")
        c = self.data()["compromisos"][0]
        self.assertEqual((c["paraQue"], c["enlaces"]), (None, []))
        self.cli("set", cid, *sum((["--enlace", f"E{i}|https://e.com/{i}"] for i in range(12)), []))
        self.assertEqual(len(self.data()["compromisos"][0]["enlaces"]), 10)

    def test_get_prints_the_full_detail(self):
        cid = self.add("Ana Pérez", "Credenciales", "--plazo", "2", "--frena", "--desarrollo", "Acme|Checkout",
                       "--para-que", "Probar staging", "--consecuencia", "No se valida el pago",
                       "--enlace", "Ticket|https://tracker.example.com/1", "--medio", "jira")
        self.cli("remind", cid, "--fecha", "2026-12-19T10:00:00-03:00")
        with open(self.fixes, "w") as f:
            json.dump({"pedidos": {cid: 4}}, f)
        out = self.cli("get", cid).stdout
        for line in ("person: Ana Pérez", "late: 3 d", "holds up: acme|checkout", "what for: Probar staging",
                     "consequence: No se valida el pago", "  - Ticket: https://tracker.example.com/1",
                     "requests (4, corrected by the owner; the file says 2):", "· Jira", "· unknown channel"):
            self.assertIn(line, out)
        self.assertEqual(self.cli("get", "c-nope", check=False).returncode, 2)

    def test_many_asks_keep_the_first_and_the_newest_and_count_the_rest(self):
        cid = self.add("Ana", "T", "--sin-plazo")
        with open(self.file, encoding="utf-8") as f:
            d = json.load(f)
        d["compromisos"][0]["pedidos"] += [f"2026-12-17T{h:02d}:00:00-03:00" for h in range(0, 20)] + [f"2026-12-18T{h:02d}:00:00-03:00" for h in range(0, 15)]
        with open(self.file, "w", encoding="utf-8") as f:
            json.dump(d, f)
        p = self.cli("remind", cid)
        self.assertIn("asked 37 times", p.stdout)
        c = self.data()["compromisos"][0]
        self.assertEqual(len(c["pedidos"]), 30)
        self.assertEqual(c["pedidosExtra"], 7)
        self.assertEqual(c["pedidos"][0]["fecha"], c["pedidoEl"])
        self.assertIn("asked 37", self.cli("list").stdout)

    # ---- set-pedido and remove --------------------------------------------------------------

    def old_row(self):
        with open(self.file, "w", encoding="utf-8") as f:
            json.dump({"version": 1, "compromisos": [
                {"id": "c-1", "persona": "Ana", "tarea": "T", "pedidoEl": "2026-12-10T10:00:00-03:00", "plazoDias": 3,
                 "venceEl": "2026-12-13", "estado": "abierto", "hechoEl": None,
                 "pedidos": ["2026-12-10T10:00:00-03:00", "2026-12-15T10:00:00-03:00"], "frena": False, "pedidosExtra": 2},
            ], "totales": {}}, f)

    def test_set_pedido_fixes_one_ask_keeps_date_order_and_keeps_the_due_date(self):
        self.old_row()
        out = self.cli("set-pedido", "c-1", "2", "--medio", "slack", "--enlace-pedido", "https://chat.example.com/m/2").stdout
        self.assertIn("request 2 fixed", out)
        c = self.data()["compromisos"][0]
        self.assertEqual(c["pedidos"], [
            {"fecha": "2026-12-10T10:00:00-03:00", "medio": None},
            {"fecha": "2026-12-15T10:00:00-03:00", "medio": "slack", "enlace": "https://chat.example.com/m/2"},
        ])
        # First ask on a later date: it moves after the other, which becomes pedidoEl.
        self.cli("set-pedido", "c-1", "1", "--fecha", "2026-12-16T09:00:00-03:00")
        c = self.data()["compromisos"][0]
        self.assertEqual([p["fecha"] for p in c["pedidos"]], ["2026-12-15T10:00:00-03:00", "2026-12-16T09:00:00-03:00"])
        # venceEl is the source: it stays; plazoDias is derived again (none: due before the request).
        self.assertEqual((c["pedidoEl"], c["venceEl"], c["plazoDias"]), ("2026-12-15T10:00:00-03:00", "2026-12-13", None))
        self.cli("set-pedido", "c-1", "1", "--fecha", "2026-12-11T10:00:00-03:00", "--sin-enlace-pedido")
        c = self.data()["compromisos"][0]
        self.assertEqual((c["pedidoEl"], c["venceEl"], c["plazoDias"]), ("2026-12-11T10:00:00-03:00", "2026-12-13", 2))
        self.assertNotIn("enlace", c["pedidos"][0])

    def test_set_pedido_refuses_counted_asks_and_bad_input_without_writing(self):
        self.old_row()
        before = self.data()
        for args, msg in (
            (["set-pedido", "c-1", "3", "--medio", "email"], "pedidosExtra"),
            (["set-pedido", "c-1", "5", "--medio", "email"], "has 2 requests"),
            (["set-pedido", "c-1", "0", "--medio", "email"], "starts at 1"),
            (["set-pedido", "c-1", "1"], "nothing to change"),
            (["set-pedido", "c-1", "1", "--enlace-pedido", "javascript:alert(1)"], "http(s)"),
            (["set-pedido", "c-1", "1", "--fecha", "ayer"], "invalid date"),
        ):
            p = self.cli(*args, check=False)
            self.assertEqual(p.returncode, 2, args)
            self.assertIn(msg, p.stderr, args)
        self.assertEqual(self.data(), before)

    def test_remove_needs_si_and_drops_the_owner_correction(self):
        a = self.add("Ana", "Mal cargado", "--sin-plazo")
        b = self.add("Ana", "Bien", "--sin-plazo")
        with open(self.fixes, "w") as f:
            json.dump({"pedidos": {a: 3, b: 2}}, f)
        p = self.cli("remove", a, check=False)
        self.assertEqual(p.returncode, 2)
        self.assertIn("--si", p.stderr)
        self.assertEqual(len(self.data()["compromisos"]), 2)
        self.assertIn("removed", self.cli("remove", a, "--si").stdout)
        self.assertEqual([c["id"] for c in self.data()["compromisos"]], [b])
        with open(self.fixes) as f:
            self.assertEqual(json.load(f), {"pedidos": {b: 2}})
        self.assertEqual(self.cli("remove", "c-nope", "--si", check=False).returncode, 2)

    # ---- notes ------------------------------------------------------------------------------

    def test_notes_append_without_rewriting_and_show_in_get_and_list(self):
        cid = self.add("Ana", "Credenciales", "--sin-plazo")
        self.assertIn("note 1 added (2026-12-19)", self.cli("nota", cid, "--texto", "Contestó que **mañana**", "--fecha", "2026-12-19").stdout)
        md = os.path.join(self.dir.name, "n.md")
        with open(md, "w", encoding="utf-8") as f:
            f.write("  Falta el acceso a `prod`\n")
        self.cli("nota", cid, "--texto-file", md)
        notas = self.data()["compromisos"][0]["notas"]
        self.assertEqual(notas[0], {"fecha": "2026-12-19", "texto": "Contestó que **mañana**"})
        self.assertEqual(notas[1]["texto"], "Falta el acceso a `prod`")
        self.assertRegex(notas[1]["fecha"], r"^\d{4}-\d{2}-\d{2}$")
        out = self.cli("get", cid).stdout
        self.assertIn("notes (2):", out)
        self.assertIn("  1. 2026-12-19: Contestó que **mañana**", out)
        line = self.cli("list").stdout
        self.assertIn("Credenciales [2 notes]", line)
        self.assertNotIn("mañana", line)

    def test_notes_limits_fix_and_remove(self):
        cid = self.add("Ana", "T", "--sin-plazo")
        before = self.data()
        for args, msg in (
            (["nota", cid, "--texto", "x" * 501], "the maximum is 500"),
            (["nota", cid, "--texto", "   "], "empty"),
            (["nota", cid, "--texto", "ok", "--fecha", "ayer"], "invalid date"),
            (["set-nota", cid, "1", "--texto", "nada"], "has 0 notes"),
        ):
            p = self.cli(*args, check=False)
            self.assertEqual(p.returncode, 2, args)
            self.assertIn(msg, p.stderr, args)
        self.assertEqual(self.data(), before)
        for i in range(30):
            self.cli("nota", cid, "--texto", f"n{i}")
        p = self.cli("nota", cid, "--texto", "una más", check=False)
        self.assertEqual(p.returncode, 2)
        self.assertIn("already has 30 notes", p.stderr)
        self.cli("set-nota", cid, "2", "--texto", "corregida", "--fecha", "2026-12-01")
        self.assertEqual(self.data()["compromisos"][0]["notas"][1], {"fecha": "2026-12-01", "texto": "corregida"})
        self.cli("quitar-nota", cid, "1")
        notas = self.data()["compromisos"][0]["notas"]
        self.assertEqual((len(notas), notas[0]["texto"]), (29, "corregida"))

    def test_prune_removes_notes_with_their_commitment(self):
        cid = self.add("Ana", "Vieja", "--plazo", "1", fecha="2026-08-01T10:00:00-03:00", hoy="2026-08-02")
        self.cli("nota", cid, "--texto", "ok", hoy="2026-08-02")
        self.cli("done", cid, "--fecha", "2026-08-02T10:00:00-03:00", hoy="2026-08-02")
        self.cli("prune")
        self.assertEqual(self.data()["compromisos"], [])

    # ---- replies ----------------------------------------------------------------------------

    def test_partial_response_keeps_it_open_and_get_list_show_it(self):
        cid = self.add("Ana", "Credenciales", "--plazo", "2")
        out = self.cli("respuesta", cid, "--texto", "Lo miro **mañana**", "--cobertura", "parcial", "--medio", "Slack", "--fecha", "2026-12-18T09:00:00-03:00").stdout
        self.assertIn("reply 1 added (parcial)", out)
        c = self.data()["compromisos"][0]
        self.assertEqual(c["respuestas"], [{"fecha": "2026-12-18T09:00:00-03:00", "medio": "slack", "texto": "Lo miro **mañana**", "cobertura": "parcial"}])
        self.assertEqual((c["estado"], c["hechoEl"]), ("abierto", None))
        self.assertIn("1. 2026-12-18T09:00:00-03:00 · Slack · parcial: Lo miro **mañana**", self.cli("get", cid).stdout)
        self.assertIn("Credenciales [1 replies, last 3 d ago]", self.cli("list").stdout)

    def test_total_response_closes_it_in_the_same_write(self):
        cid = self.add("Ana", "Credenciales", "--sin-plazo")
        out = self.cli("respuesta", cid, "--texto", "Listo", "--cobertura", "total", "--enlace", "https://x.test/r", "--fecha", "2026-12-20T15:00:00-03:00").stdout
        self.assertIn("marked done", out)
        c = self.data()["compromisos"][0]
        self.assertEqual((c["estado"], c["hechoEl"]), ("hecho", "2026-12-20T15:00:00-03:00"))
        self.assertEqual(c["respuestas"][0]["enlace"], "https://x.test/r")
        # Already done: a second total response only appends; hechoEl stays.
        self.cli("respuesta", cid, "--texto", "Otra", "--cobertura", "total", "--fecha", "2026-12-21T09:00:00-03:00")
        c = self.data()["compromisos"][0]
        self.assertEqual((len(c["respuestas"]), c["hechoEl"]), (2, "2026-12-20T15:00:00-03:00"))

    def test_response_errors_limit_edit_and_remove(self):
        cid = self.add("Ana", "Credenciales", "--sin-plazo")
        for args, error in (
            (["respuesta", cid, "--texto", "x"], "--cobertura"),
            (["respuesta", cid, "--texto", "x", "--cobertura", "toda"], "invalid choice"),
            (["respuesta", cid, "--texto", "x" * 501, "--cobertura", "parcial"], "the maximum is 500"),
            (["respuesta", cid, "--texto", "x", "--cobertura", "parcial", "--enlace", "javascript:alert(1)"], "http(s)"),
            (["respuesta", cid, "--texto", "x", "--cobertura", "parcial", "--fecha", "ayer"], "invalid date"),
            (["set-respuesta", cid, "1", "--texto", "nada"], "has 0 replies"),
        ):
            p = self.cli(*args, check=False)
            self.assertNotEqual(p.returncode, 0, args)
            self.assertIn(error, p.stderr, args)
        for i in range(30):
            self.cli("respuesta", cid, "--texto", f"r{i}", "--cobertura", "parcial", "--fecha", "2026-12-17")
        p = self.cli("respuesta", cid, "--texto", "una más", "--cobertura", "parcial", check=False)
        self.assertNotEqual(p.returncode, 0)
        self.assertIn("already has 30 replies", p.stderr)
        self.cli("set-respuesta", cid, "2", "--texto", "corregida", "--enlace", "https://x.test/2")
        self.assertEqual(self.data()["compromisos"][0]["respuestas"][1]["enlace"], "https://x.test/2")
        self.cli("set-respuesta", cid, "2", "--sin-enlace", "--cobertura", "total", "--fecha", "2026-12-19")
        c = self.data()["compromisos"][0]
        self.assertEqual(c["respuestas"][1], {"fecha": "2026-12-19", "medio": None, "texto": "corregida", "cobertura": "total"})
        self.assertEqual((c["estado"], c["hechoEl"]), ("hecho", "2026-12-19"))
        self.cli("quitar-respuesta", cid, "1")
        self.assertEqual(len(self.data()["compromisos"][0]["respuestas"]), 29)

    def test_file_without_responses_is_unchanged(self):
        cid = self.add("Ana", "Credenciales", "--sin-plazo")
        self.cli("nota", cid, "--texto", "ok", "--fecha", "2026-12-19")
        self.assertNotIn("respuestas", self.data()["compromisos"][0])
        self.assertIn("replies: -", self.cli("get", cid).stdout)
        self.assertNotIn("replies", self.cli("list").stdout)

    def test_prune_removes_responses_with_their_commitment(self):
        cid = self.add("Ana", "Vieja", "--sin-plazo", fecha="2026-08-01T10:00:00-03:00", hoy="2026-08-02")
        self.cli("respuesta", cid, "--texto", "ok", "--cobertura", "total", "--fecha", "2026-08-02T10:00:00-03:00", hoy="2026-08-02")
        self.cli("prune")
        self.assertEqual(self.data()["compromisos"], [])

    # ---- deadline with date and time --------------------------------------------------------

    def test_add_vence_with_time_local_zone_or_end_of_day(self):
        a = self.add("Ana", "Con hora", "--vence", "2026-12-21T16:00")
        b = self.add("Ana", "Fin del día", "--vence", "2026-12-22")
        z = self.add("Ana", "Otra zona", "--vence", "2026-12-21T18:00:00+00:00")
        rows = {c["id"]: c for c in self.data()["compromisos"]}
        self.assertEqual((rows[a]["venceEl"], rows[a]["plazoDias"]), ("2026-12-21T16:00:00-03:00", 5))
        self.assertEqual(rows[b]["venceEl"], "2026-12-22T23:59:59-03:00")
        self.assertEqual(rows[z]["venceEl"], "2026-12-21T18:00:00+00:00")
        out = self.cli("--ahora", "2026-12-21T12:00:00-03:00", "list").stdout
        self.assertIn("due 2026-12-21 16:00\ton time", out)
        self.assertIn("due 2026-12-22\ton time", out)
        # 18:00 UTC is 15:00 here.
        self.assertIn("due 2026-12-21 15:00\ton time", out)
        for bad in (["--vence", "mañana"], ["--vence", "2026-13-01"], ["--vence", "2026-12-21T16:00", "--plazo", "2"]):
            p = self.cli("add", "--persona", "A", "--tarea", "T", *bad, check=False)
            self.assertNotEqual(p.returncode, 0, bad)

    def test_lateness_in_minutes_hours_and_days(self):
        cid = self.add("Ana", "T", "--vence", "2026-12-21T16:00")
        def atraso(ahora):
            return self.cli("--ahora", ahora, "list").stdout.split("\t")[4]
        self.assertEqual(atraso("2026-12-21T15:59:00-03:00"), "on time")
        self.assertEqual(atraso("2026-12-21T16:00:00-03:00"), "on time")
        self.assertEqual(atraso("2026-12-21T16:25:00-03:00"), "late 25 min")
        self.assertEqual(atraso("2026-12-21T18:10:00-03:00"), "late 2 h")
        self.assertEqual(atraso("2026-12-22T15:59:00-03:00"), "late 23 h")
        self.assertEqual(atraso("2026-12-24T09:00:00-03:00"), "late 3 d")
        self.assertIn("due: 2026-12-21 16:00\nlate: 2 h", self.cli("--ahora", "2026-12-21T18:10:00-03:00", "get", cid).stdout)
        self.assertEqual(self.cli("--ahora", "2026-12-21T15:59:00-03:00", "list", "--vencidas").stdout, "")
        self.assertIn(cid, self.cli("--ahora", "2026-12-21T16:01:00-03:00", "list", "--vencidas").stdout)

    def test_old_bare_date_is_the_end_of_that_day(self):
        self.old_row()  # venceEl "2026-12-13", no time
        def atraso(ahora):
            return self.cli("--ahora", ahora, "list").stdout.split("\t")[3:5]
        self.assertEqual(atraso("2026-12-13T23:59:00-03:00"), ["due 2026-12-13", "on time"])
        self.assertEqual(atraso("2026-12-14T00:00:30-03:00"), ["due 2026-12-13", "late 1 min"])
        # As before: from a day late on, calendar days (21 - 13 = 8).
        self.assertEqual(atraso("2026-12-21T12:00:00-03:00"), ["due 2026-12-13", "late 8 d"])

    def test_set_vence_and_on_time_by_date_and_time_in_totals(self):
        a = self.add("Ana", "A tiempo", "--sin-plazo", fecha="2026-08-01T10:00:00-03:00", hoy="2026-08-01")
        b = self.add("Ana", "Un minuto tarde", "--sin-plazo", fecha="2026-08-01T10:00:00-03:00", hoy="2026-08-01")
        self.assertIn("changed plazo", self.cli("set", a, "--vence", "2026-08-02T16:00", hoy="2026-08-01").stdout)
        self.cli("set", b, "--vence", "2026-08-02T16:00", hoy="2026-08-01")
        self.cli("done", a, "--fecha", "2026-08-02T16:00:00-03:00", hoy="2026-08-02")
        self.cli("done", b, "--fecha", "2026-08-02T16:01:00-03:00", hoy="2026-08-02")
        self.cli("prune")
        t = self.data()["totales"]["ana"]
        self.assertEqual((t["conPlazo"], t["enPlazo"]), (2, 1))
        self.assertAlmostEqual(t["atrasoDias"], 0.0, places=2)

    def test_stats_reports_bytes_and_tokens_without_writing(self):
        for i in range(3):
            self.add("Ana", f"Tarea {i}" + " larga" * i, "--sin-plazo")
        before = self.data()
        p = self.cli("stats")
        self.assertRegex(p.stdout, r"whole: +[\d.]+ bytes · ~[\d.]+ tokens \(3 rows\)")
        self.assertRegex(p.stdout, r"list: +[\d.]+ bytes · ~[\d.]+ tokens \(3 lines\)")
        self.assertIn("Ana: Tarea 2 larga larga", p.stdout.split("the 5 heaviest:")[1].splitlines()[1])
        self.assertEqual(self.data(), before)


if __name__ == "__main__":
    unittest.main()
