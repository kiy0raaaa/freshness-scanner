"""Fase 5 - Uji parity konversi CIELAB D65 & hue unwrapping antara JS dan Python (§7)."""

import json
import os
import shutil
import subprocess
import sys

import numpy as np
import pytest

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROOT_DIR = os.path.dirname(BACKEND_DIR)
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from indicator_gate import bgr_to_lab, lab_hue, unwrap_hue  # noqa: E402

JS_MODULE = os.path.join(ROOT_DIR, "frontend", "src", "utils", "imageQuality.js")

# Fixture emas RGB (§7): palet antosianin 5-1, kulit Monk 1-10, batas linearisasi, netral, + acak
GOLDEN_RGB = [
    [216, 27, 96],    # Skala 5 (#D81B60)
    [138, 43, 226],   # Skala 4 (#8A2BE2)
    [30, 136, 229],   # Skala 3 (#1E88E5)
    [0, 137, 123],    # Skala 2 (#00897B)
    [46, 125, 50],    # Skala 1 (#2E7D32)
    [246, 236, 228],  # Kulit Monk 1
    [215, 184, 142],  # Kulit Monk 5
    [58, 49, 36],     # Kulit Monk 9
    [0, 0, 0],
    [255, 255, 255],
    [10, 10, 10],     # Di bawah batas linearisasi sRGB 0.04045
    [11, 11, 11],     # Di atas batas linearisasi sRGB 0.04045
    [255, 0, 0],
    [0, 255, 0],
    [0, 0, 255],
]


def test_js_python_cielab_parity():
    """Selisih (a*, b*) antara JS rgbToLab dan Python bgr_to_lab harus <= 1.5 pada semua fixture emas."""
    node_bin = shutil.which("node")
    assert node_bin is not None, "Node.js wajib tersedia untuk uji parity JS <-> Python"

    rng = np.random.default_rng(2026)
    samples = list(GOLDEN_RGB) + rng.integers(0, 256, size=(50, 3)).tolist()

    js_url = "file:///" + JS_MODULE.replace("\\", "/")
    script = (
        f"import {{ rgbToLab, labHue, unwrapHue }} from {json.dumps(js_url)};"
        "const input = JSON.parse(process.argv[1]);"
        "const out = input.map(([r,g,b]) => {"
        "  const lab = rgbToLab(r,g,b);"
        "  const h = labHue(lab.a, lab.b);"
        "  return { L: lab.L, a: lab.a, b: lab.b, h, u: unwrapHue(h) };"
        "});"
        "process.stdout.write(JSON.stringify(out));"
    )
    proc = subprocess.run(
        [node_bin, "--input-type=module", "-e", script, json.dumps(samples)],
        capture_output=True,
        text=True,
        check=True,
    )
    js_results = json.loads(proc.stdout)

    max_da = 0.0
    max_db = 0.0
    max_du = 0.0
    for (r, g, b), js_res in zip(samples, js_results):
        bgr = np.array([[[b, g, r]]], dtype=np.uint8)
        L_py, a_py, b_py = [float(v) for v in bgr_to_lab(bgr)[0, 0]]
        h_py = lab_hue(a_py, b_py)
        u_py = unwrap_hue(h_py)

        da = abs(js_res["a"] - a_py)
        db = abs(js_res["b"] - b_py)
        max_da = max(max_da, da)
        max_db = max(max_db, db)
        # Abaikan hue untuk piksel akromatik murni (C* < 1e-6)
        if (a_py ** 2 + b_py ** 2) ** 0.5 > 1e-3:
            max_du = max(max_du, abs(js_res["u"] - u_py))

        assert abs(js_res["L"] - L_py) <= 0.1
        assert da <= 1.5, f"Parity a* gagal pada RGB=({r},{g},{b}): {da}"
        assert db <= 1.5, f"Parity b* gagal pada RGB=({r},{g},{b}): {db}"

    assert max_da < 1e-6
    assert max_db < 1e-6
    assert max_du < 1e-6
