"""
Verifikasi otomatis pemetaan kelas dataset (kode_kelas) -> skala kesegaran UI.

Pemetaan ini adalah keputusan yang disetujui pengguna (0->5, 1->3, 2->1) dan
dipakai baik saat training (fitur -> label) maupun saat membaca meta. Tes ini
memastikan kode, meta model, dan label tetap konsisten.
"""

import json
from pathlib import Path

import pytest

from ml.meta import DEFAULT_META_PATH, KELAS_LABEL, KELAS_TO_SKALA, SKALA_TO_KELAS

# Pemetaan yang disetujui pengguna.
EXPECTED = {0: 5, 1: 3, 2: 1}


def test_kelas_to_skala_matches_agreement():
    assert KELAS_TO_SKALA == EXPECTED


def test_skala_to_kelas_is_inverse():
    assert SKALA_TO_KELAS == {v: k for k, v in EXPECTED.items()}


def test_labels_cover_every_class():
    assert set(KELAS_LABEL) == set(EXPECTED)
    assert KELAS_LABEL[0] == "Segar"
    assert KELAS_LABEL[1] == "Mulai Menurun"
    assert KELAS_LABEL[2] == "Basi"


def test_only_three_available_scales():
    """Dataset hanya punya 3 kelas; skala 2 dan 4 tidak pernah muncul."""
    assert sorted(EXPECTED.values()) == [1, 3, 5]
    assert 2 not in EXPECTED.values()
    assert 4 not in EXPECTED.values()


def test_meta_class_mapping_matches_code():
    """class_mapping di model_meta.json harus sama dengan pemetaan di kode."""
    path = Path(DEFAULT_META_PATH)
    if not path.exists():
        pytest.skip("model_meta.json belum ada (latih model dulu)")
    meta = json.loads(path.read_text(encoding="utf-8"))
    mapping = {int(k): v for k, v in meta["class_mapping"].items()}
    assert mapping == EXPECTED
    assert sorted(meta["labels"]) == sorted(EXPECTED.values())
