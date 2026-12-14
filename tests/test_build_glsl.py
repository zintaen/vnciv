"""Tests for tools/build.py: GLSL comment stripping in template literals and chunk-safe worker URL rewriting."""
import shutil
import tempfile
import unittest
from pathlib import Path

from tools import build as B


class BuildGlslAndWorkerTest(unittest.TestCase):
    def test_strip_glsl_comments_preserves_Directives_urls_and_js(self):
        src = (
            '// JS top comment with backtick `stay`\n'
            'const re = /[`"\']/;\n'
            'const plain = `just text // keep this comment and https://example.com`;\n'
            'const shader = `#include <common>\n'
            '  // strip this shader comment\n'
            'uniform float uTime; // inline glsl comment\n'
            '#define USE_FOO 1\n'
            'void main() {\n'
            '  float x = ${1.0 + /* keep expr */ 2.0}; // trailing note\n'
            '  // note https://example.com inside shader stays after protocol\n'
            '  gl_FragColor = vec4(x, 0.0, 0.0, 1.0);\n'
            '}`;\n'
        )
        out = B.strip_glsl_comments(src)
        self.assertIn("// JS top comment with backtick `stay`", out)
        self.assertIn("const plain = `just text // keep this comment and https://example.com`;", out)
        self.assertNotIn("strip this shader comment", out)
        self.assertNotIn("inline glsl comment", out)
        self.assertNotIn("trailing note", out)
        self.assertIn("#include <common>\nuniform float uTime;\n#define USE_FOO 1\n", out)
        self.assertIn("${1.0 + /* keep expr */ 2.0};", out)
        self.assertIn("gl_FragColor = vec4(x, 0.0, 0.0, 1.0);", out)

    def test_strip_glsl_nested_template_in_expr(self):
        src = (
            "const s = (flag) => `\n"
            "#include <common>\n"
            "// outer note\n"
            "${flag ? `#include <roughnessmap_fragment>\n// inner glsl note\nroughnessFactor *= 0.8;\nuniform float uR;` : ''}\n"
            "uniform float uBase;\n"
            "`;\n"
        )
        out = B.strip_glsl_comments(src)
        self.assertNotIn("outer note", out)
        self.assertNotIn("inner glsl note", out)
        self.assertIn("roughnessFactor *= 0.8;\nuniform float uR;", out)
        self.assertIn("uniform float uBase;", out)

    def test_rewrite_worker_urls_normalizes_and_dedups(self):
        tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, tmp)
        (tmp / "core").mkdir(parents=True)
        (tmp / "ext/world").mkdir(parents=True)
        (tmp / "ext/game/detail").mkdir(parents=True)
        (tmp / "core/simworker.js").write_text("self.onmessage = () => {};\n")
        (tmp / "ext/game/detail/worker.js").write_text("self.onmessage = () => {};\n")
        (tmp / "ext/world/index.js").write_text(
            'export const w = () => new Worker(new URL("../../core/simworker.js", import.meta.url), { type: "module" });\n'
        )
        (tmp / "ext/game/index.js").write_text(
            'const a = () => new Worker(new URL("../../core/simworker.js", import.meta.url), { type: "module" });\n'
            'const b = () => new Worker(new URL("./detail/worker.js", import.meta.url), { type: "module" });\n'
        )
        workers = B.rewrite_worker_urls(tmp, js_out="js")
        self.assertEqual(workers, ["core/simworker.js", "ext/game/detail/worker.js"])
        self.assertIn('new Worker(new URL("js/core/simworker.js", document.baseURI)', (tmp / "ext/world/index.js").read_text())
        self.assertIn('new Worker(new URL("js/ext/game/detail/worker.js", document.baseURI)', (tmp / "ext/game/index.js").read_text())


if __name__ == "__main__":
    unittest.main()
