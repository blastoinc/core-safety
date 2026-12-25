#!/usr/bin/env python3
"""Tests for blastospec_coverage.py. Usage: python3 scripts/test_blastospec_coverage.py"""
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
import blastospec_coverage as coverage

REPO = Path(__file__).resolve().parent.parent
REQUIRED = {"coverage_check": "required", "require_spec": "required"}


def routes(source):
    return {(method, coverage.norm(path)) for method, path in coverage.blasto_routes(source)}


def paths(source):
    return {path for _, path in routes(source)}


class BlastoRoutes(unittest.TestCase):
    def test_comparisons(self):
        self.assertEqual(paths('if (path === "/api/a" || path == "/api/b") {}'), {"/api/a", "/api/b"})
        self.assertEqual(paths('if (url.pathname === "/health") {}'), {"/health"})
        self.assertEqual(paths('if ("/api/a" === req.path) {}'), {"/api/a"})
        self.assertEqual(paths('if (path !== "/api/a") return false;'), {"/api/a"})

    def test_decorators(self):
        self.assertEqual(routes('@GET("/api/a")\n@post("/api/b/{id}")\n@route("/c")'), {("GET", "/api/a"), ("POST", "/api/b/{}"), ("", "/c")})

    def test_match_and_switch(self):
        source = 'match (path) { "/api/a" => { one("/no"); } "/api/b" | "/api/c" => two(), _ => none() }\nother("/no");'
        self.assertEqual(paths(source), {"/api/a", "/api/b", "/api/c"})
        self.assertEqual(paths('match (method, path) { ("GET", "/api/{id}") => one() }'), {"/api/{}"})
        self.assertEqual(paths('switch (path) { case "/api/a": return 1; }'), {"/api/a"})

    def test_prefixes(self):
        self.assertEqual(paths('path.startsWith("/openai/v1/")'), {"/openai/v1/*"})
        self.assertEqual(paths('firstPart(path, "/api/jobs/")'), {"/api/jobs/*"})

    def test_lists(self):
        self.assertEqual(paths('const open: string[] = [\n  "/", "/api/a"\n];\nif (open.includes(path)) {}'), {"/", "/api/a"})
        self.assertEqual(paths('["/api/a", "/api/b"].includes(path)'), {"/api/a", "/api/b"})
        self.assertEqual(paths('const other = ["/no"]; other.includes(name);'), set())

    def test_gateway_helpers(self):
        self.assertEqual(paths('resource(path, "/auth")'), {"/auth", "/auth/*"})
        self.assertEqual(paths('segment(path, "/api/nodes/", "/claim")'), {"/api/nodes/{}/claim"})

    def test_ignores_comments_and_other_values(self):
        self.assertEqual(paths('// path === "/api/old"\n/* path === "/api/older" */'), set())
        self.assertEqual(paths('const base = "https://example.com"; if (path === "/api/a") {}'), {"/api/a"})
        self.assertEqual(paths('path.endsWith("/responses"); url.endsWith("/generate");'), set())


class SpecPaths(unittest.TestCase):
    def test_provider_path_does_not_cover_a_shorter_path(self):
        found = coverage.spec_paths('{"POST": ["/openai/v1/embeddings"]}')
        self.assertIn("/openai/v1/embeddings", found)
        self.assertNotIn("/v1/embeddings", found)

    def test_full_urls_and_plain_text(self):
        found = coverage.spec_paths("See https://example.com/v1/a and GET /health and /api/b/{id}")
        self.assertLessEqual({"/v1/a", "/health", "/api/b/{}"}, found)


class Enforcement(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.write("CLAUDE.md", "Read spec/app.blastospec.")
        self.write("AGENTS.md", "Read spec/app.blastospec.")
        self.write("spec/app.blastospec", '{"GET": ["/health"]}')
        self.write("blasto/app.blasto", 'if (path === "/health") return "health";')
        self.write(coverage.SETTINGS_FILE, json.dumps(REQUIRED))

    def write(self, name, text):
        file = self.root / name
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(text, encoding="utf-8")

    def check(self):
        env = {k: v for k, v in os.environ.items() if not k.startswith(("BLASTOSPEC_", "GITHUB_"))}
        command = [sys.executable, str(REPO / "scripts/blastospec_coverage.py"), "--root", str(self.root)]
        done = subprocess.run(command, env=env, capture_output=True, text=True)
        return done.returncode, done.stdout

    def test_passes_when_covered(self):
        code, output = self.check()
        self.assertEqual(code, 0, output)

    def test_fails_on_a_missing_route(self):
        self.write("blasto/app.blasto", 'if (path === "/admin") return "admin";')
        code, output = self.check()
        self.assertEqual(code, 1, output)
        self.assertIn("/admin (blasto/app.blasto) is not listed", output)

    def test_code_routes_ignores_commented_out_blasto_routes(self):
        self.write("blasto/app.blasto", """
// path === "/api/retired"
// "GET /api/retired-method"
/* if (path === "/v1/retired") return "old";
   "POST /v1/retired-method" */
if (path === "/health") return "health"; // path == "/api/retired-trailing"
""")
        self.assertEqual(coverage.code_routes(self.root), {"/health": "blasto/app.blasto"})
        code, output = self.check()
        self.assertEqual(code, 0, output)

    def test_code_routes_keeps_live_blasto_routes(self):
        self.write("blasto/app.blasto", 'if (path === "/api/a") {}\nif (route === "GET /api/b/{id}") {}')
        self.assertEqual(set(coverage.code_routes(self.root)), {"/api/a", "GET /api/b/{}"})

    def test_fails_on_a_missing_command(self):
        self.write("spec/app.blastospec", '{"GET": ["/health"], "note": "async"}')
        self.write("blasto/app.blasto", 'return ["sync"].includes(action);')
        code, output = self.check()
        self.assertEqual(code, 1, output)
        self.assertIn("CLI command 'sync' is not listed", output)

    def test_fails_on_a_missing_screen(self):
        self.write("blasto/billing_screen.blasto", "")
        code, output = self.check()
        self.assertEqual(code, 1, output)
        self.assertIn("Screen blasto/billing_screen.blasto is not listed", output)

    def test_fails_without_a_spec(self):
        (self.root / "spec/app.blastospec").unlink()
        code, output = self.check()
        self.assertEqual(code, 1, output)
        self.assertIn("error: No BlastoSpec file found", output)


class ThisRepository(unittest.TestCase):
    def test_settings_stay_required(self):
        saved = json.loads((REPO / coverage.SETTINGS_FILE).read_text(encoding="utf-8"))
        self.assertEqual({k: saved.get(k) for k in REQUIRED}, REQUIRED)

    def test_scans_the_gateway(self):
        found = coverage.code_routes(REPO)
        expected = {"/health", "/v1/moderate", "/openai/v1/*", "/auth/*", "/api/events", "/api/nodes/{}/claim", "/api/jobs/*"}
        self.assertLessEqual(expected, set(found))
        self.assertLessEqual({"bundle-status", "import-bundle", "sync"}, coverage.cli_commands(REPO))


if __name__ == "__main__":
    unittest.main()
