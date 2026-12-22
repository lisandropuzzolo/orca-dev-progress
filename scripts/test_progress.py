#!/usr/bin/env python3
"""Tests for progress.py. They run in a temporary folder: they never touch ~/.orca/progreso.json.

    python3 -m unittest ~/.orca/bin/test_progress.py   (o: python3 ~/.orca/bin/test_progress.py)
"""

import datetime as dt
import json
import os
import subprocess
import sys
import tempfile
import unittest

SCRIPT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "progress.py")
REAL = os.path.realpath(os.path.expanduser("~/.orca/progreso.json"))


class ProgressTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.file = os.path.join(self.dir.name, "progreso.json")
        self.assertNotEqual(os.path.realpath(self.file), REAL)

    def tearDown(self):
        self.dir.cleanup()

    def run_cli(self, *args, check=True):
        env = {**os.environ, "PROGRESS_FILE": self.file}
        p = subprocess.run([sys.executable, SCRIPT, *args], capture_output=True, text=True, env=env)
        if check and p.returncode != 0:
            self.fail(f"exit {p.returncode}: {p.stderr}")
        return p

    def data(self):
        with open(self.file, encoding="utf-8") as f:
            return json.load(f)

    def seed(self, rows):
        with open(self.file, "w", encoding="utf-8") as f:
            json.dump({"desarrollos": rows}, f, ensure_ascii=False)

    def old(self, days):
        return (dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=days)).isoformat()

    def test_upsert_creates_from_key_and_updates_only_given_fields(self):
        p = self.run_cli("upsert", "Acme Store|Checkout Nuevo", "--estado", "trabajando", "--progreso", "40")
        self.assertEqual(p.stdout.strip(), "created acme store|checkout nuevo")
        row = self.data()["desarrollos"][0]
        self.assertEqual((row["cliente"], row["titulo"], row["estado"], row["progreso"]), ("Acme Store", "Checkout Nuevo", "trabajando", 40))
        self.assertIn("actualizado", row)
        # Another spelling, with accents and case, finds the same row.
        p = self.run_cli("upsert", "ACMÉ  store|checkout nuevo", "--detalle", "Falta QA")
        self.assertEqual(p.stdout.strip(), "updated acme store|checkout nuevo")
        rows = self.data()["desarrollos"]
        self.assertEqual(len(rows), 1)
        self.assertEqual((rows[0]["estado"], rows[0]["progreso"], rows[0]["detalle"]), ("trabajando", 40, "Falta QA"))

    def test_limits_are_cut_with_a_warning(self):
        p = self.run_cli(
            "upsert", "Acme|T", "--titulo", "x" * 150, "--detalle", "d" * 300, "--progreso", "140",
            *sum((["--enlace", f"{'L' * 100} {i}|https://example.com/{i}"] for i in range(7)), []),
        )
        row = self.data()["desarrollos"][0]
        self.assertEqual(len(row["titulo"]), 100)
        self.assertEqual(len(row["detalle"]), 120)
        self.assertEqual(row["progreso"], 100)
        self.assertEqual(len(row["enlaces"]), 5)
        self.assertTrue(all(len(e["titulo"]) == 80 for e in row["enlaces"]))
        for text in ("titulo cut", "detalle cut", "progreso set to", "only 5 links"):
            self.assertIn(text, p.stderr)

    def test_only_http_links_are_kept(self):
        p = self.run_cli(
            "upsert", "Acme|T",
            "--enlace", "Ticket ABC-1|https://tracker.example.com/ABC-1",
            "--enlace", "Malo|javascript:alert(1)",
            "--enlace", "Local|file:///etc/passwd",
            "--enlace", "Orca|orca://bot/x",
            "--enlace", "Data|data:text/html,x",
            "--enlace", "|https://sin-titulo.example.com",
        )
        self.assertEqual(self.data()["desarrollos"][0]["enlaces"], [{"titulo": "Ticket ABC-1", "url": "https://tracker.example.com/ABC-1"}])
        self.assertEqual(p.stderr.count("link dropped"), 5)
        self.run_cli("upsert", "Acme|T", "--sin-enlaces")
        self.assertEqual(self.data()["desarrollos"][0]["enlaces"], [])

    def test_invalid_estado_fails_without_writing(self):
        p = self.run_cli("upsert", "Acme|T", "--estado", "hecho", check=False)
        self.assertEqual(p.returncode, 2)
        self.assertFalse(os.path.exists(self.file))

    def test_list_is_short_and_filters(self):
        self.seed([
            {"cliente": "Acme", "titulo": "Uno", "estado": "espera", "progreso": 0, "detalle": "secreto largo", "enlaces": [{"titulo": "t", "url": "https://e.com"}]},
            {"cliente": "Globex", "titulo": "Dos " + "x" * 80, "estado": "trabajando", "progreso": 50},
        ])
        p = self.run_cli("list")
        lines = p.stdout.strip().splitlines()
        # Same priority (media): trabajando sorts before espera.
        self.assertTrue(lines[0].startswith("globex|dos"))
        self.assertTrue(lines[0].endswith("…"))
        self.assertEqual(lines[1], "acme|uno\tmedia\tespera\t0%\tUno")
        self.assertNotIn("secreto", p.stdout)
        self.assertNotIn("https://", p.stdout)
        self.assertEqual(self.run_cli("list", "--estado", "trabajando").stdout.count("\n"), 1)
        self.assertEqual(self.run_cli("list", "--cliente", "acme").stdout.count("\n"), 1)

    def test_get_and_remove(self):
        self.run_cli("upsert", "Acme|Uno", "--item", "620")
        self.assertEqual(json.loads(self.run_cli("get", "acme|uno").stdout)["item"], 620)
        self.run_cli("upsert", "Acme|Uno", "--item", "0")
        self.assertIsNone(json.loads(self.run_cli("get", "acme|uno").stdout)["item"])
        self.assertEqual(self.run_cli("remove", "acme|uno").stdout.strip(), "removed acme|uno")
        self.assertEqual(self.data()["desarrollos"], [])
        self.assertEqual(self.run_cli("get", "acme|uno", check=False).returncode, 2)

    def test_upsert_prunes_listo_older_than_two_days(self):
        self.seed([
            {"cliente": "A", "titulo": "Viejo", "estado": "listo", "actualizado": self.old(3)},
            {"cliente": "A", "titulo": "Reciente", "estado": "listo", "actualizado": self.old(1)},
            {"cliente": "A", "titulo": "Queue", "estado": "espera", "actualizado": self.old(30)},
            {"cliente": "A", "titulo": "Sin fecha", "estado": "listo"},
        ])
        p = self.run_cli("upsert", "A|Nuevo")
        self.assertIn("removed 1", p.stdout)
        rows = self.data()["desarrollos"]
        self.assertEqual([r["titulo"] for r in rows], ["Reciente", "Queue", "Sin fecha", "Nuevo"])
        # A row without "actualizado" is stamped now, so it ages from today.
        self.assertIn("actualizado", rows[2])

    def test_prune_max_rows_removes_oldest_listo_and_warns(self):
        self.seed(
            [{"cliente": "A", "titulo": f"L{i}", "estado": "listo", "actualizado": self.old(i / 24)} for i in range(5)]
            + [{"cliente": "A", "titulo": f"E{i}", "estado": "espera"} for i in range(4)]
        )
        p = self.run_cli("prune", "--max-filas", "6")
        self.assertEqual(p.stdout.strip(), "removed 3 rows; 6 remain")
        self.assertEqual([r["titulo"] for r in self.data()["desarrollos"] if r["estado"] == "listo"], ["L0", "L1"])
        p = self.run_cli("prune", "--max-filas", "3")
        self.assertIn("no more 'listo' rows", p.stderr)
        self.assertEqual(len(self.data()["desarrollos"]), 4)

    def test_write_is_atomic_and_keeps_other_keys(self):
        with open(self.file, "w", encoding="utf-8") as f:
            json.dump({"desarrollos": [], "otro": 1}, f)
        self.run_cli("upsert", "A|B")
        self.assertEqual(self.data()["otro"], 1)
        leftovers = [n for n in os.listdir(self.dir.name) if n.endswith(".tmp")]
        self.assertEqual(leftovers, [])

    def test_archivo_flag_wins(self):
        other = os.path.join(self.dir.name, "otro.json")
        subprocess.run([sys.executable, SCRIPT, "--archivo", other, "upsert", "A|B"], check=True, capture_output=True, env={**os.environ, "PROGRESS_FILE": self.file})
        self.assertTrue(os.path.exists(other))
        self.assertFalse(os.path.exists(self.file))

    def test_concurrent_upserts_do_not_lose_rows(self):
        env = {**os.environ, "PROGRESS_FILE": self.file}
        procs = [subprocess.Popen([sys.executable, SCRIPT, "upsert", f"A|T{i}"], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL) for i in range(8)]
        for p in procs:
            self.assertEqual(p.wait(), 0)
        self.assertEqual(len(self.data()["desarrollos"]), 8)

    # ---- priority ---------------------------------------------------------------------------

    def overrides(self, mapping):
        with open(os.path.join(self.dir.name, "progreso.prioridad.json"), "w", encoding="utf-8") as f:
            json.dump({"prioridades": mapping}, f)

    def test_upsert_prioridad_accepts_aliases_and_rejects_others(self):
        self.run_cli("upsert", "A|Uno", "--prioridad", "high")
        self.assertEqual(self.data()["desarrollos"][0]["prioridad"], "alta")
        self.run_cli("upsert", "A|Uno", "--prioridad", "Baja")
        self.assertEqual(self.data()["desarrollos"][0]["prioridad"], "baja")
        before = self.data()
        p = self.run_cli("upsert", "A|Uno", "--prioridad", "urgente", check=False)
        self.assertEqual(p.returncode, 2)
        self.assertIn("invalid priority: use maxima, alta, media, baja or minima", p.stderr)
        self.assertEqual(self.data(), before)
        for value, stored in (("highest", "maxima"), ("Máxima", "maxima"), ("lowest", "minima"), ("minima", "minima")):
            self.run_cli("upsert", "A|Uno", "--prioridad", value)
            self.assertEqual(self.data()["desarrollos"][0]["prioridad"], stored)

    def test_list_shows_effective_priority_and_marks_the_owner(self):
        self.seed([
            {"cliente": "A", "titulo": "Archivo alta", "estado": "espera", "prioridad": "alta"},
            {"cliente": "A", "titulo": "Dueño alta", "estado": "listo", "prioridad": "baja"},
            {"cliente": "A", "titulo": "Sin valor", "estado": "trabajando"},
            {"cliente": "A", "titulo": "Baja", "estado": "necesita-decision", "prioridad": "low"},
        ])
        self.overrides({"a|dueno alta": "alta", "a|no existe": "baja"})
        lines = self.run_cli("list").stdout.strip().splitlines()
        self.assertEqual([l.split("\t")[1] for l in lines], ["alta", "alta*", "media", "baja"])
        self.assertEqual([l.split("\t")[0] for l in lines], ["a|archivo alta", "a|dueno alta", "a|sin valor", "a|baja"])

    def test_next_orders_by_priority_then_working_then_oldest(self):
        self.seed([
            {"cliente": "A", "titulo": "Espera vieja", "estado": "espera", "actualizado": self.old(9)},
            {"cliente": "A", "titulo": "Espera nueva", "estado": "espera", "actualizado": self.old(1)},
            {"cliente": "A", "titulo": "Trabajando", "estado": "trabajando", "actualizado": self.old(0)},
            {"cliente": "A", "titulo": "Alta espera", "estado": "espera", "prioridad": "alta", "actualizado": self.old(0)},
            {"cliente": "A", "titulo": "Decidir", "estado": "necesita-decision", "prioridad": "alta"},
            {"cliente": "A", "titulo": "Listo", "estado": "listo", "prioridad": "alta"},
            {"cliente": "A", "titulo": "Baja", "estado": "trabajando", "prioridad": "baja"},
        ])
        self.overrides({"a|baja": "alta"})
        out = self.run_cli("next", "--n", "4").stdout.strip().splitlines()
        self.assertEqual(
            [l.split("\t")[0] for l in out],
            ["a|baja", "a|alta espera", "a|trabajando", "a|espera vieja"],
        )
        self.assertEqual(out[0].split("\t")[1], "alta*")
        self.assertEqual(len(self.run_cli("next").stdout.strip().splitlines()), 3)

    def test_broken_overrides_file_is_ignored_with_a_warning(self):
        self.seed([{"cliente": "A", "titulo": "Uno", "estado": "espera", "prioridad": "alta"}])
        with open(os.path.join(self.dir.name, "progreso.prioridad.json"), "w") as f:
            f.write("{ roto")
        p = self.run_cli("list")
        self.assertIn("\talta\t", p.stdout)
        self.assertIn("ignoring", p.stderr)

    def test_prune_removes_owner_priorities_of_missing_rows(self):
        self.seed([{"cliente": "A", "titulo": "Uno", "estado": "espera"}])
        self.overrides({"a|uno": "alta", "a|borrada": "baja"})
        p = self.run_cli("prune")
        self.assertIn("removed 1 owner priorities", p.stdout)
        with open(os.path.join(self.dir.name, "progreso.prioridad.json"), encoding="utf-8") as f:
            self.assertEqual(json.load(f), {"prioridades": {"a|uno": "alta"}})
        self.run_cli("remove", "a|uno")
        with open(os.path.join(self.dir.name, "progreso.prioridad.json"), encoding="utf-8") as f:
            self.assertEqual(json.load(f), {"prioridades": {}})

    def test_keys_match_the_vectors_shared_with_the_panel(self):
        sys.path.insert(0, os.path.dirname(SCRIPT))
        import progress
        with open(os.path.join(os.path.dirname(SCRIPT), "..", "src", "key-vectors.json"), encoding="utf-8") as f:
            vectors = json.load(f)["vectors"]
        for v in vectors:
            self.assertEqual(progress.key_of({"cliente": v["cliente"], "titulo": v["titulo"]}), v["key"], v)

    # ---- owner's title ----------------------------------------------------------------------

    def owner(self, data):
        with open(os.path.join(self.dir.name, "progreso.prioridad.json"), "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False)

    def owner_file(self):
        with open(os.path.join(self.dir.name, "progreso.prioridad.json"), encoding="utf-8") as f:
            return json.load(f)

    def test_list_next_and_get_show_the_owner_title(self):
        self.seed([
            {"cliente": "A", "titulo": "Checkout", "estado": "trabajando"},
            {"cliente": "A", "titulo": "Otra", "estado": "espera"},
        ])
        self.owner({"prioridades": {"a|checkout": "alta"}, "titulos": {"a|checkout": "Pago   nuevo " + "x" * 200}})
        lines = self.run_cli("list").stdout.strip().splitlines()
        self.assertTrue(lines[0].startswith("a|checkout\talta*\ttrabajando\t0%\tCheckout (owner: Pago nuevo x"))
        self.assertTrue(lines[0].endswith("…)*"))
        self.assertEqual(lines[1], "a|otra\tmedia\tespera\t0%\tOtra")
        self.assertIn("(owner: Pago nuevo", self.run_cli("next").stdout)
        row = json.loads(self.run_cli("get", "a|checkout").stdout)
        self.assertEqual(len(row["titulo_dueno"]), 100)
        self.assertEqual(row["titulo"], "Checkout")
        self.assertIsNone(json.loads(self.run_cli("get", "a|otra").stdout)["titulo_dueno"])

    def test_the_owner_title_never_finds_rows_and_the_error_suggests_the_key(self):
        self.seed([{"cliente": "Acme", "titulo": "Checkout", "estado": "espera"}])
        self.owner({"titulos": {"acme|checkout": "Pago Nuevo"}})
        before = self.data()
        for cmd in (["upsert", "Acme|pago nuevo", "--progreso", "50"], ["remove", "Acme|Pago Nuevo"], ["get", "acme|pago nuevo"]):
            p = self.run_cli(*cmd, check=False)
            self.assertEqual(p.returncode, 2, cmd)
            self.assertIn("did you mean 'acme|checkout'?", p.stderr)
        self.assertEqual(self.data(), before)
        # A key that matches no owner title creates the row as before.
        self.assertEqual(self.run_cli("upsert", "Acme|Otra").stdout.strip(), "created acme|otra")

    def test_prune_upsert_and_remove_clean_owner_titles_of_missing_rows(self):
        self.seed([{"cliente": "A", "titulo": "Uno", "estado": "espera"}, {"cliente": "A", "titulo": "Dos", "estado": "espera"}])
        self.owner({"titulos": {"a|uno": "U", "a|dos": "D", "a|vieja": "V"}, "prioridades": {"a|vieja": "alta"}, "otro": 1})
        p = self.run_cli("prune")
        self.assertIn("removed 2 owner priorities or titles", p.stdout)
        self.assertEqual(self.owner_file(), {"titulos": {"a|uno": "U", "a|dos": "D"}, "prioridades": {}, "otro": 1})
        self.run_cli("remove", "a|dos")
        self.assertEqual(self.owner_file()["titulos"], {"a|uno": "U"})
        self.assertEqual(self.data()["desarrollos"][0]["titulo"], "Uno")

    def test_a_broken_owner_file_is_ignored(self):
        self.seed([{"cliente": "A", "titulo": "Uno", "estado": "espera"}])
        with open(os.path.join(self.dir.name, "progreso.prioridad.json"), "w") as f:
            f.write("[1, 2")
        p = self.run_cli("get", "a|uno")
        self.assertIsNone(json.loads(p.stdout)["titulo_dueno"])
        self.assertIn("ignoring", p.stderr)

    def test_five_levels_order_list_and_next_and_unknown_is_media(self):
        self.seed([
            {"cliente": "A", "titulo": "Min", "estado": "espera", "prioridad": "minima"},
            {"cliente": "A", "titulo": "Baja", "estado": "espera", "prioridad": "baja"},
            {"cliente": "A", "titulo": "Rara", "estado": "espera", "prioridad": "urgentisima"},
            {"cliente": "A", "titulo": "Alta", "estado": "espera", "prioridad": "alta"},
            {"cliente": "A", "titulo": "Max", "estado": "espera", "prioridad": "maxima"},
        ])
        self.overrides({"a|baja": "highest"})
        lines = self.run_cli("list").stdout.strip().splitlines()
        # Ties keep the file order: "Baja" (now maxima by the owner) comes before "Max".
        self.assertEqual([l.split("\t")[0] for l in lines], ["a|baja", "a|max", "a|alta", "a|rara", "a|min"])
        self.assertEqual([l.split("\t")[1] for l in lines], ["maxima*", "maxima", "alta", "media", "minima"])
        nxt = self.run_cli("next", "--n", "5").stdout.strip().splitlines()
        self.assertEqual([l.split("\t")[0] for l in nxt], ["a|baja", "a|max", "a|alta", "a|rara", "a|min"])
        # Old values keep their meaning and the file is not rewritten by reading.
        self.assertEqual(self.data()["desarrollos"][2]["prioridad"], "urgentisima")

    # ---- subtasks ---------------------------------------------------------------------------

    def test_upsert_padre_validates_parent_cycle_and_depth(self):
        self.run_cli("upsert", "A|Rollout")
        self.run_cli("upsert", "A|Etapa 1", "--padre", "a|ROLLOUT", "--peso", "2")
        row = json.loads(self.run_cli("get", "a|etapa 1").stdout)
        self.assertEqual((row["padre"], row["peso"]), ("a|rollout", 2))
        self.run_cli("upsert", "A|Sub 1", "--padre", "A|Etapa 1")
        for args, msg in (
            (["upsert", "A|Nueva", "--padre", "A|No existe"], "no parent row"),
            (["upsert", "A|Rollout", "--padre", "A|Rollout"], "its own parent"),
            (["upsert", "A|Rollout", "--padre", "A|Sub 1"], "cycle"),
            (["upsert", "A|Sub sub", "--padre", "A|Sub 1"], "3 levels"),
            (["upsert", "A|Etapa 1", "--peso", "0"], "greater than 0"),
        ):
            p = self.run_cli(*args, check=False)
            self.assertEqual(p.returncode, 2, args)
            self.assertIn(msg, p.stderr, args)
        self.assertNotIn("a|nueva", self.run_cli("list").stdout)
        self.run_cli("upsert", "A|Sub 1", "--sin-padre")
        self.assertNotIn("padre", json.loads(self.run_cli("get", "a|sub 1").stdout))

    def test_list_shows_the_tree_with_derived_parent_values(self):
        self.seed([
            {"cliente": "A", "titulo": "Rollout", "estado": "espera", "progreso": 0},
            {"cliente": "A", "titulo": "E1", "estado": "listo", "progreso": 80, "padre": "a|rollout", "peso": 2, "prioridad": "baja"},
            {"cliente": "A", "titulo": "E2", "estado": "trabajando", "progreso": 50, "padre": "a|rollout", "prioridad": "alta"},
            {"cliente": "A", "titulo": "E3", "estado": "espera", "progreso": 0, "padre": "a|rollout"},
            {"cliente": "A", "titulo": "Suelta", "estado": "espera"},
            {"cliente": "A", "titulo": "Huerfana", "estado": "espera", "padre": "a|no existe"},
        ])
        p = self.run_cli("list")
        lines = p.stdout.strip().splitlines()
        self.assertEqual(lines[0], "a|rollout\talta\ttrabajando\t63%\tRollout [3 stages, 1 done]")
        self.assertEqual([l.split("\t")[0] for l in lines[1:4]], ["a|e2", "a|e3", "a|e1"])
        self.assertTrue(lines[1].endswith("\t↳ E2"))
        self.assertIn("Huerfana (missing parent)", p.stdout)
        self.assertIn("1 rows with a missing parent", p.stderr)
        flat = self.run_cli("list", "--estado", "espera").stdout
        self.assertIn("E3 (of Rollout)", flat)
        nxt = [l.split("\t")[0] for l in self.run_cli("next", "--n", "9").stdout.splitlines()]
        self.assertNotIn("a|rollout", nxt)
        self.assertEqual(nxt[0], "a|e2")

    def test_list_item_filter(self):
        self.seed([{"cliente": "A", "titulo": "Uno", "estado": "espera", "item": 620}, {"cliente": "A", "titulo": "Dos", "estado": "espera", "item": 7}])
        self.assertEqual([l.split("\t")[0] for l in self.run_cli("list", "--item", "620").stdout.splitlines()], ["a|uno"])

    def test_done_stages_are_pruned_only_with_their_whole_subtree(self):
        self.seed([
            {"cliente": "A", "titulo": "Padre", "estado": "espera", "actualizado": self.old(9)},
            {"cliente": "A", "titulo": "Hija lista", "estado": "listo", "padre": "a|padre", "actualizado": self.old(9)},
            {"cliente": "A", "titulo": "Hija abierta", "estado": "espera", "padre": "a|padre", "actualizado": self.old(9)},
            {"cliente": "A", "titulo": "Todo listo", "estado": "listo", "actualizado": self.old(9)},
            {"cliente": "A", "titulo": "Hija de todo listo", "estado": "listo", "padre": "a|todo listo", "actualizado": self.old(1)},
            {"cliente": "A", "titulo": "Viejo", "estado": "listo", "actualizado": self.old(9)},
            {"cliente": "A", "titulo": "Viejo hija", "estado": "listo", "padre": "a|viejo", "actualizado": self.old(8)},
        ])
        p = self.run_cli("prune")
        self.assertIn("removed 2 rows", p.stdout)
        self.assertEqual(
            [r["titulo"] for r in self.data()["desarrollos"]],
            ["Padre", "Hija lista", "Hija abierta", "Todo listo", "Hija de todo listo"],
        )

    # ---- blocked, planned date, sync --------------------------------------------------------

    def test_bloqueado_and_hasta(self):
        self.run_cli("upsert", "A|Muro", "--estado", "bloqueado", "--detalle", "Espera la API del proveedor", "--hasta", "2026-12-24")
        row = json.loads(self.run_cli("get", "a|muro").stdout)
        self.assertEqual((row["estado"], row["hasta"]), ("bloqueado", "2026-12-24"))
        self.assertEqual(self.run_cli("upsert", "A|Muro", "--hasta", "24/12", check=False).returncode, 2)
        self.run_cli("upsert", "A|Muro", "--sin-hasta")
        self.assertNotIn("hasta", json.loads(self.run_cli("get", "a|muro").stdout))
        self.run_cli("upsert", "A|Padre")
        self.run_cli("upsert", "A|Hija 1", "--padre", "A|Padre", "--estado", "trabajando")
        self.run_cli("upsert", "A|Hija 2", "--padre", "A|Padre", "--estado", "bloqueado")
        line = [l for l in self.run_cli("list").stdout.splitlines() if l.startswith("a|padre\t")][0]
        self.assertEqual(line.split("\t")[2], "bloqueado")
        self.assertNotIn("a|muro", self.run_cli("next", "--n", "9").stdout)

    def sync_file(self, entries):
        path = os.path.join(self.dir.name, "pm.json")
        with open(path, "w", encoding="utf-8") as f:
            json.dump(entries, f, ensure_ascii=False)
        return path

    def test_sync_updates_by_item_creates_with_title_and_keeps_owner_data(self):
        self.seed([
            {"cliente": "A", "titulo": "Uno", "estado": "espera", "item": 10, "prioridad": "baja", "detalle": "viejo"},
            {"cliente": "A", "titulo": "Sin item", "estado": "espera"},
            {"cliente": "A", "titulo": "Otro", "estado": "espera", "item": 11},
        ])
        self.overrides({"a|uno": "alta"})
        owner_file = os.path.join(self.dir.name, "progreso.prioridad.json")
        with open(owner_file) as fh:
            owner_before = fh.read()
        f = self.sync_file([
            {"item": 10, "estado": "trabajando", "titulo": "Renombrado no", "progreso": 40},
            {"item": 12, "estado": "espera", "titulo": "Nueva", "cliente": "B", "hasta": "2026-12-30"},
            {"item": 11, "estado": "espera"},
            {"item": 13, "estado": "espera"},
            {"estado": "listo"},
            {"item": 14, "estado": "hecho", "titulo": "Mala"},
        ])
        p = self.run_cli("sync", f)
        self.assertIn("1 updated, 1 created, 1 unchanged, 0 removed, 3 skipped", p.stdout)
        rows = {r["titulo"]: r for r in self.data()["desarrollos"]}
        self.assertEqual((rows["Uno"]["estado"], rows["Uno"]["progreso"], rows["Uno"]["prioridad"], rows["Uno"]["detalle"]), ("trabajando", 40, "baja", "viejo"))
        self.assertNotIn("Renombrado no", rows)
        self.assertEqual((rows["Nueva"]["cliente"], rows["Nueva"]["item"], rows["Nueva"]["hasta"]), ("B", 12, "2026-12-30"))
        self.assertIn("Sin item", rows)
        self.assertIn("no titulo to create it", p.stderr)
        self.assertIn("invalid estado", p.stderr)
        with open(owner_file) as fh:
            self.assertEqual(fh.read(), owner_before)

    def test_sync_prune_with_dry_run_and_a_single_write(self):
        self.seed([
            {"cliente": "A", "titulo": "Queda", "estado": "espera", "item": 1},
            {"cliente": "A", "titulo": "Se va", "estado": "espera", "item": 2},
            {"cliente": "A", "titulo": "Sin item", "estado": "espera"},
        ])
        f = self.sync_file([{"item": 1, "estado": "trabajando"}])
        before = self.data()
        p = self.run_cli("sync", f, "--prune", "--dry-run")
        self.assertIn("dry run: 1 updated, 0 would be created, 0 unchanged, 1 removed", p.stdout)
        self.assertIn("removed\ta|se va", p.stdout)
        self.assertEqual(self.data(), before)
        self.run_cli("sync", f, "--prune")
        self.assertEqual([r["titulo"] for r in self.data()["desarrollos"]], ["Queda", "Sin item"])
        self.assertEqual([n for n in os.listdir(self.dir.name) if n.endswith(".tmp")], [])

    def test_sync_rejects_a_bad_parent_without_touching_the_row(self):
        self.seed([{"cliente": "A", "titulo": "Uno", "estado": "espera", "item": 1}])
        f = self.sync_file([{"item": 1, "estado": "trabajando", "padre": "A|No existe"}])
        p = self.run_cli("sync", f)
        self.assertIn("no parent row", p.stderr)
        self.assertEqual(self.data()["desarrollos"][0]["estado"], "espera")

    # ---- Markdown description ---------------------------------------------------------------

    def md(self, text, name="d.md"):
        path = os.path.join(self.dir.name, name)
        with open(path, "w", encoding="utf-8") as f:
            f.write(text)
        return path

    def test_descripcion_from_file_is_checked_marked_in_list_and_shown_by_get(self):
        self.run_cli("upsert", "A|Uno", "--descripcion-file", self.md("  ## Alcance\n- login\n"))
        row = json.loads(self.run_cli("get", "a|uno").stdout)
        self.assertEqual(row["descripcion"], "## Alcance\n- login")
        line = self.run_cli("list").stdout.strip()
        self.assertTrue(line.endswith("Uno [desc]"))
        self.assertNotIn("Alcance", line)
        before = self.data()
        p = self.run_cli("upsert", "A|Uno", "--descripcion-file", self.md("x" * 2001), check=False)
        self.assertEqual(p.returncode, 2)
        self.assertIn("the maximum is 2000", p.stderr)
        self.assertEqual(self.data(), before)
        self.assertEqual(self.run_cli("upsert", "A|Uno", "--descripcion-file", "/no/existe.md", check=False).returncode, 2)
        self.run_cli("upsert", "A|Uno", "--sin-descripcion")
        self.assertNotIn("descripcion", json.loads(self.run_cli("get", "a|uno").stdout))

    def test_sync_accepts_descripcion_and_rejects_long_ones(self):
        self.seed([{"cliente": "A", "titulo": "Uno", "estado": "espera", "item": 1}, {"cliente": "A", "titulo": "Dos", "estado": "espera", "item": 2}])
        path = os.path.join(self.dir.name, "pm.json")
        with open(path, "w", encoding="utf-8") as f:
            json.dump([{"item": 1, "descripcion": "**ok**"}, {"item": 2, "descripcion": "y" * 2001}], f)
        p = self.run_cli("sync", path)
        self.assertIn("1 updated", p.stdout)
        self.assertIn("the maximum is 2000", p.stderr)
        rows = {r["titulo"]: r for r in self.data()["desarrollos"]}
        self.assertEqual(rows["Uno"]["descripcion"], "**ok**")
        self.assertNotIn("descripcion", rows["Dos"])

    def test_prune_drops_the_descripcion_with_its_row(self):
        self.seed([{"cliente": "A", "titulo": "Vieja", "estado": "listo", "descripcion": "texto", "actualizado": self.old(9)}])
        self.run_cli("prune")
        self.assertEqual(self.data()["desarrollos"], [])

    # ---- now --------------------------------------------------------------------------------

    def test_ahora_is_set_shown_and_cleared_when_leaving_trabajando(self):
        self.run_cli("upsert", "a|uno", "--estado", "trabajando", "--detalle", "Lanzado: child", "--ahora", "corriendo  tests por el QA")
        row = self.data()["desarrollos"][0]
        self.assertEqual((row["ahora"], row["detalle"]), ("corriendo tests por el QA", "Lanzado: child"))
        self.assertIn("[now: corriendo tests por el QA]", self.run_cli("list").stdout)
        self.assertIn('"ahora": "corriendo tests por el QA"', self.run_cli("get", "a|uno").stdout)
        # Other changes keep it.
        self.run_cli("upsert", "a|uno", "--progreso", "60")
        self.assertEqual(self.data()["desarrollos"][0]["ahora"], "corriendo tests por el QA")
        # Leaving "trabajando" clears it; the detail stays.
        self.run_cli("upsert", "a|uno", "--estado", "espera")
        row = self.data()["desarrollos"][0]
        self.assertNotIn("ahora", row)
        self.assertEqual(row["detalle"], "Lanzado: child")
        # Unless the same call sets it.
        self.run_cli("upsert", "a|uno", "--estado", "bloqueado", "--ahora", "esperando acceso")
        self.assertEqual(self.data()["desarrollos"][0]["ahora"], "esperando acceso")
        self.assertNotIn("[ahora:", self.run_cli("list").stdout)
        self.run_cli("upsert", "a|uno", "--sin-ahora")
        self.assertNotIn("ahora", self.data()["desarrollos"][0])

    def test_ahora_over_60_is_rejected_without_writing(self):
        self.run_cli("upsert", "a|uno", "--estado", "trabajando", "--ahora", "corrigiendo CSS")
        before = self.data()
        p = self.run_cli("upsert", "a|uno", "--ahora", "x" * 61, check=False)
        self.assertNotEqual(p.returncode, 0)
        self.assertIn("the maximum is 60", p.stderr)
        self.assertEqual(self.data(), before)
        p = self.run_cli("upsert", "a|uno", "--ahora", "a", "--sin-ahora", check=False)
        self.assertNotEqual(p.returncode, 0)

    def test_sync_sets_ahora_and_clears_it_when_the_state_leaves_trabajando(self):
        self.seed([
            {"cliente": "A", "titulo": "Uno", "estado": "trabajando", "item": 10, "ahora": "viejo"},
            {"cliente": "A", "titulo": "Dos", "estado": "trabajando", "item": 11, "ahora": "sigue"},
            {"cliente": "A", "titulo": "Tres", "estado": "trabajando", "item": 12},
            {"cliente": "A", "titulo": "Cuatro", "estado": "trabajando", "item": 13, "ahora": "queda"},
        ])
        f = self.sync_file([
            {"item": 10, "estado": "listo"},
            {"item": 11, "estado": "necesita-decision", "ahora": "esperando tu OK"},
            {"item": 12, "ahora": "x" * 61},
            {"item": 13, "progreso": 50},
        ])
        p = self.run_cli("sync", f)
        rows = {r["titulo"]: r for r in self.data()["desarrollos"]}
        self.assertNotIn("ahora", rows["Uno"])
        self.assertEqual(rows["Dos"]["ahora"], "esperando tu OK")
        self.assertNotIn("ahora", rows["Tres"])
        self.assertIn("the maximum is 60", p.stderr)
        self.assertEqual(rows["Cuatro"]["ahora"], "queda")

    def test_stats_reports_bytes_and_tokens_and_warns_over_the_threshold(self):
        self.seed([{"cliente": "A", "titulo": f"Fila {i}", "estado": "espera", "detalle": "x" * (50 + i)} for i in range(8)])
        before = self.data()
        p = self.run_cli("stats")
        self.assertRegex(p.stdout, r"whole: +[\d.]+ bytes · ~[\d.]+ tokens \(8 rows\)")
        self.assertIn("list:", p.stdout)
        self.assertIn("the 5 heaviest:", p.stdout)
        self.assertEqual(p.stdout.count("tokens  a|fila"), 5)
        self.assertIn("a|fila 7", p.stdout.split("the 5 heaviest:")[1].splitlines()[1])
        self.assertEqual(p.stderr, "")
        self.assertEqual(self.data(), before)
        self.seed([{"cliente": "A", "titulo": f"Fila {i}", "estado": "espera", "detalle": "x" * 110} for i in range(250)])
        self.assertIn("warning: the file goes over ~8.000 tokens", self.run_cli("stats").stderr)


if __name__ == "__main__":
    unittest.main()
