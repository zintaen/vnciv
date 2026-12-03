"""tools/perf_heap.py's GPU counter (its GPU init script), run in node on a stub WebGL2 context: storage chains, array
layers, compressed bytes, per-level uploads that replace, deletes, buffers, a lost context."""
import ast
import json
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TEST = r"""
class C { isContextLost() { return this.lost; } getExtension(n) { const gl = this; return { loseContext() { gl.lost = true; } }; } }
for (const k of ["activeTexture", "bindTexture", "bindBuffer", "bindRenderbuffer", "deleteTexture", "deleteBuffer", "deleteRenderbuffer",
  "texStorage2D", "texStorage3D", "texImage2D", "texImage3D", "compressedTexImage2D", "compressedTexImage3D", "generateMipmap",
  "bufferData", "renderbufferStorage", "renderbufferStorageMultisample"]) C.prototype[k] = function () {};
globalThis.WebGL2RenderingContext = C; globalThis.window = globalThis;
eval(GPU);
const MB = 1048576, gl = new C(), out = {};
const t1 = {}, t2 = {}, t3 = {}, b = {};
gl.bindTexture(0x0DE1, t1); gl.texStorage2D(0x0DE1, 11, 0x8058, 1024, 1024);          // 4 MB + mips
out.storage = gpuMB();                                                                // 5 (5.33)
gl.activeTexture(0x84C1); gl.bindTexture(0x8C1A, t2); gl.texStorage3D(0x8C1A, 1, 0x9278, 1024, 1024, 8);  // ETC2 RGBA: 1 B/texel × 8 layers
out.array = gpuMB();                                                                  // 13
gl.bindTexture(0x0DE1, t3); gl.texImage2D(0x0DE1, 0, 0x1908, 1024, 1024, 0, 0x1908, 0x1401, null);
gl.texImage2D(0x0DE1, 0, 0x1908, 1024, 1024, 0, 0x1908, 0x1401, null);                // a re-upload replaces
out.upload = gpuMB();                                                                 // 17
gl.compressedTexImage2D(0x0DE1, 0, 0x83F0, 1024, 1024, 0, new Uint8Array(MB));        // the same level, now 1 MB compressed
out.compressed = gpuMB();                                                             // 14
gl.bindBuffer(0x8892, b); gl.bufferData(0x8892, new Float32Array(MB / 2), 0x88E4);    // 2 MB
out.buffer = gpuMB();                                                                 // 16
gl.activeTexture(0x84C0); gl.deleteTexture(t1); gl.deleteBuffer(b);
out.deleted = gpuMB();                                                                // 9
gl.getExtension("WEBGL_lose_context").loseContext();
out.lost = gpuMB();                                                                   // 0
console.log(JSON.stringify(out));
"""


def gpu_script():
    tree = ast.parse((ROOT / "tools/perf_heap.py").read_text())
    return next(n.value.value for n in tree.body if isinstance(n, ast.Assign) and getattr(n.targets[0], "id", "") == "GPU")


class PerfHeapGPU(unittest.TestCase):
    def test_counter(self):
        js = f"const GPU = {json.dumps(gpu_script())};\n" + TEST
        r = subprocess.run(["node", "--input-type=module", "-e", js], capture_output=True, text=True, cwd=ROOT)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(json.loads(r.stdout), {"storage": 5, "array": 13, "upload": 17, "compressed": 14, "buffer": 16, "deleted": 9, "lost": 0})


if __name__ == "__main__":
    unittest.main()
