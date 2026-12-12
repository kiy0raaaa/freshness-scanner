"""
conftest.py
Fixture bersama untuk pengujian backend.

Menaruh berkas ini di akar `backend/` membuat pytest menambahkan folder ini
ke sys.path, sehingga `import main` dan `import ml` bisa dipakai.
"""

import cv2
import numpy as np
import pytest

import main
from ml.features import color_report, feature_names, feature_vector

# Warna RGB sintetis per skala (hanya untuk pengujian; bukan warna referensi asli).
CLASS_RGB = {
    1: (155, 190, 194),
    2: (162, 186, 190),
    3: (163, 182, 189),
    4: (147, 126, 146),
    5: (131, 70, 103),
}


def _build_model():
    """Model mini yang cepat dilatih, hanya untuk menguji kontrak API."""
    from sklearn.ensemble import RandomForestClassifier

    rng = np.random.default_rng(0)
    X, y = [], []
    for skala, rgb in CLASS_RGB.items():
        for _ in range(40):
            noisy = tuple(min(255, max(0, c + rng.normal(0, 4))) for c in rgb)
            X.append(feature_vector(noisy, "all"))
            y.append(skala)
    clf = RandomForestClassifier(n_estimators=30, random_state=0)
    clf.fit(np.array(X), np.array(y))
    return clf


def _build_meta():
    ref = {
        str(skala): {**color_report(rgb), "n": 40, "kelas": None,
                     "kelas_label": None, "sumber": "dataset"}
        for skala, rgb in CLASS_RGB.items()
    }
    return {
        "version": "test-20260101-000000",
        "feature_set": "all",
        "feature_names": feature_names("all"),
        "model_name": "Random Forest (uji)",
        "labels": [1, 3, 5],
        "class_mapping": {"0": 5, "1": 3, "2": 1},
        "n_samples": 120,
        "n_samples_per_scale": {"1": 40, "3": 40, "5": 40},
        "metrics": {"group_aware": {"accuracy": 0.8, "macro_f1": 0.78}},
        "reference_colors": ref,
        "shelf_life": {},
        "scale_info": {},
        "dataset_file": "dummy.csv",
        "caveats": [],
    }


@pytest.fixture
def model():
    return _build_model()


@pytest.fixture
def meta():
    """Meta model tiruan, termasuk warna referensi dataset tiap skala."""
    return _build_meta()


@pytest.fixture
def client(model, meta):
    """TestClient dengan model + meta uji yang sudah dipasang."""
    from fastapi.testclient import TestClient

    def _install():
        main.state["model"] = model
        main.state["model_version"] = "test-20260101-000000"
        main.state["meta"] = meta

    _install()
    with TestClient(main.app) as c:
        # lifespan bisa menimpa state saat startup; pasang ulang agar pasti nilai uji
        _install()
        yield c


def _rgb_to_bgr(rgb):
    r, g, b = rgb
    return (b, g, r)


def _compose(bg_rgb, fg_rgb, rect, size):
    """Background warna tertentu + satu persegi warna lain di dalamnya."""
    w, h = size
    img = np.zeros((h, w, 3), np.uint8)
    img[:] = _rgb_to_bgr(bg_rgb)
    if rect is not None:
        x, y, bw, bh = rect
        img[y:y + bh, x:x + bw] = _rgb_to_bgr(fg_rgb)
    else:
        img[:] = _rgb_to_bgr(fg_rgb)
    return img


@pytest.fixture
def image_factory():
    """
    Pabrik gambar uji -> (bytes, content_type).
    make(bg_rgb, fg_rgb, rect=(x,y,w,h) | None, size=(w,h), fmt="jpg"|"png")
    """
    def make(bg_rgb=(128, 128, 128), fg_rgb=(216, 27, 96), rect=None,
             size=(400, 300), fmt="jpg"):
        img = _compose(bg_rgb, fg_rgb, rect, size)
        if fmt == "jpg":
            ok, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, 85])
            content_type = "image/jpeg"
        else:
            ok, buf = cv2.imencode(".png", img)
            content_type = "image/png"
        assert ok
        return buf.tobytes(), content_type

    return make
