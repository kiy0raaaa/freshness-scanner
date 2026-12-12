"""Pengujian kontrak endpoint /api/scan, /health, dan /api/meta."""

import main

PATCH = (80, 60, 240, 180)
HINT_DATA = {"hint_x": "0.2", "hint_y": "0.2", "hint_w": "0.6", "hint_h": "0.6"}
CROP_DATA = {"crop_x": "0.2", "crop_y": "0.2", "crop_w": "0.6", "crop_h": "0.6"}

REQUIRED_KEYS = {
    "skala", "label", "color_code", "description", "action_recommendation",
    "hue_val", "detected_color", "reference_color", "delta_e", "shelf_life",
    "roi_box", "roi_method", "quality", "paper_found", "paper_box",
    "model_version", "processing_ms",
}


def test_health_reports_model_version(client):
    r = client.get("/health")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok"
    assert body["model_loaded"] is True
    assert body["model_version"] == "test-20260101-000000"


def test_meta_endpoint(client):
    r = client.get("/api/meta")
    assert r.status_code == 200
    body = r.json()
    assert body["success"] is True
    d = body["data"]
    assert set(d["scales"]) == {"1", "2", "3", "4", "5"}
    for skala in d["scales"].values():
        assert skala["reference_color"]["hex"].startswith("#")
        assert skala["shelf_life"]["catatan"]
    assert d["model"]["feature_set"] == "all"
    assert "metrics" in d["model"]


def test_scan_success_contract(client, image_factory):
    data, ctype = image_factory(fg_rgb=(194, 24, 91), rect=PATCH)
    r = client.post("/api/scan", files={"file": ("foto.jpg", data, ctype)}, data=HINT_DATA)

    assert r.status_code == 200
    body = r.json()
    assert body["success"] is True

    d = body["data"]
    assert REQUIRED_KEYS <= set(d.keys())
    assert 1 <= d["skala"] <= 5
    assert d["color_code"].startswith("#")
    assert d["detected_color"]["hex"].startswith("#")
    assert isinstance(d["detected_color"]["name"], str)
    assert {"brightness", "glare_ratio", "warnings", "ok"} <= set(d["quality"])
    assert isinstance(d["paper_found"], bool)
    assert d["roi_method"] in {"auto", "hint", "fallback"}
    assert len(d["roi_box"]) == 4
    assert d["processing_ms"] >= 0
    assert "confidence" in d and "probabilities" in d


def test_scan_detected_color_matches_patch(client, image_factory):
    """Warna terdeteksi harus berasal dari piksel kertas, bukan tabel statis."""
    data, ctype = image_factory(fg_rgb=(194, 24, 91), rect=PATCH)
    r = client.post("/api/scan", files={"file": ("foto.jpg", data, ctype)}, data=HINT_DATA)
    rgb = r.json()["data"]["detected_color"]["rgb"]
    assert max(abs(a - b) for a, b in zip(rgb, (194, 24, 91))) <= 6


def test_scan_color_code_uses_dataset_reference(client, image_factory):
    data, ctype = image_factory(fg_rgb=(194, 24, 91), rect=PATCH)
    r = client.post("/api/scan", files={"file": ("foto.jpg", data, ctype)})
    d = r.json()["data"]
    assert d["reference_color"]["source"] == "dataset"
    assert d["color_code"] == d["reference_color"]["hex"]
    assert d["delta_e"] >= 0


def test_scan_honours_hint_box(client, image_factory):
    data, ctype = image_factory(fg_rgb=(194, 24, 91), rect=PATCH)
    r = client.post("/api/scan", files={"file": ("foto.jpg", data, ctype)}, data=HINT_DATA)
    assert r.json()["data"]["roi_method"] == "hint"


def test_scan_accepts_legacy_crop_fields(client, image_factory):
    data, ctype = image_factory(fg_rgb=(194, 24, 91), rect=PATCH)
    r = client.post("/api/scan", files={"file": ("foto.jpg", data, ctype)}, data=CROP_DATA)
    assert r.status_code == 200


def test_scan_accepts_png(client, image_factory):
    data, ctype = image_factory(fmt="png")
    r = client.post("/api/scan", files={"file": ("foto.png", data, ctype)})
    assert r.status_code == 200


def test_scan_detect_paper_disabled(client, image_factory):
    data, ctype = image_factory(fg_rgb=(194, 24, 91), rect=PATCH)
    r = client.post("/api/scan", files={"file": ("foto.jpg", data, ctype)},
                    data={**HINT_DATA, "detect_paper": "false"})
    assert r.status_code == 200
    assert r.json()["data"]["roi_method"] == "hint"


def test_scan_rejects_non_image_type(client):
    r = client.post("/api/scan", files={"file": ("catatan.txt", b"halo", "text/plain")})
    assert r.status_code == 400
    assert r.json()["error"]["code"] == 400


def test_scan_rejects_corrupt_image(client):
    r = client.post("/api/scan", files={"file": ("rusak.jpg", b"bukan-gambar", "image/jpeg")})
    assert r.status_code == 400


def test_scan_rejects_empty_file(client):
    r = client.post("/api/scan", files={"file": ("kosong.jpg", b"", "image/jpeg")})
    assert r.status_code == 400


def test_scan_rejects_missing_file(client):
    r = client.post("/api/scan")
    assert r.status_code == 400


def test_scan_rejects_incomplete_hint(client, image_factory):
    data, ctype = image_factory()
    r = client.post("/api/scan", files={"file": ("foto.jpg", data, ctype)},
                    data={"hint_x": "0.1", "hint_y": "0.1"})
    assert r.status_code == 400


def test_scan_rejects_out_of_range_hint(client, image_factory):
    data, ctype = image_factory()
    r = client.post("/api/scan", files={"file": ("foto.jpg", data, ctype)},
                    data={"hint_x": "0.5", "hint_y": "0.5", "hint_w": "0.8", "hint_h": "0.8"})
    assert r.status_code == 400


def test_scan_returns_500_when_model_missing(client, image_factory):
    data, ctype = image_factory()
    original = main.state["model"]
    main.state["model"] = None
    try:
        r = client.post("/api/scan", files={"file": ("foto.jpg", data, ctype)})
        assert r.status_code == 500
        assert r.json()["error"]["code"] == 500
    finally:
        main.state["model"] = original


def test_scan_exposes_uncertain_gating(client, image_factory):
    """Hasil harus punya flag gating `uncertain` + ambangnya, dan label tetap ada."""
    data, ctype = image_factory(fg_rgb=(194, 24, 91), rect=PATCH)
    r = client.post("/api/scan", files={"file": ("foto.jpg", data, ctype)}, data=HINT_DATA)
    assert r.status_code == 200
    d = r.json()["data"]
    assert isinstance(d["uncertain"], bool)
    assert 0.0 <= d["confidence_threshold"] <= 1.0
    # Label tetap dikirim (UI yang memutuskan menampilkannya atau tidak).
    assert 1 <= d["skala"] <= 5
    if d["uncertain"]:
        assert d["message"] == "Tidak yakin, ulangi foto"

