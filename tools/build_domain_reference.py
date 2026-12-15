#!/usr/bin/env python3
"""Build the compact runtime reference model from the latest food dataset."""

from __future__ import annotations

import argparse
import csv
import os

import numpy as np


DEFAULT_CSV = "backend/data/dataset_gabungan_ayam_sapi_cumi_ikan_udang_upgraded_v9.csv"
DEFAULT_OUT = "backend/v9_reference.npz"
FEATURES = ("R", "G", "B", "L_star", "a_star", "b_star", "H_deg", "S_norm", "V_norm")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--csv", default=DEFAULT_CSV)
    parser.add_argument("--out", default=DEFAULT_OUT)
    args = parser.parse_args()

    with open(args.csv, newline="", encoding="utf-8-sig") as source:
        rows = list(csv.DictReader(source))
    if not rows:
        raise SystemExit(f"Dataset kosong: {args.csv}")

    labels = np.array(sorted({row["label_kesegaran"].strip() for row in rows}))
    label_ids = {label: index for index, label in enumerate(labels)}
    features = np.asarray(
        [[float(row[column]) for column in FEATURES] for row in rows], dtype=np.float32
    )
    y_ids = np.asarray([label_ids[row["label_kesegaran"].strip()] for row in rows], dtype=np.uint8)
    labs = features[:, 3:6].astype(np.float64)

    # Leave-one-out nearest-neighbour distance distribution for the OOD guard.
    loo_distances = np.empty(len(labs), dtype=np.float64)
    for start in range(0, len(labs), 256):
        end = min(len(labs), start + 256)
        delta = labs[start:end, None, :] - labs[None, :, :]
        squared = np.sum(delta * delta, axis=-1)
        for row_index in range(start, end):
            squared[row_index - start, row_index] = np.inf
        loo_distances[start:end] = np.sqrt(np.min(squared, axis=1))

    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    np.savez_compressed(
        args.out,
        X_train=features,
        y_id=y_ids,
        labels=labels,
        loo_p95=np.asarray(np.percentile(loo_distances, 95)),
        loo_p99=np.asarray(np.percentile(loo_distances, 99)),
        loo_max=np.asarray(np.max(loo_distances)),
    )
    print(
        f"[saved] {args.out}: rows={len(rows)}, labels={list(labels)}, "
        f"LOO p95={np.percentile(loo_distances, 95):.3f}, "
        f"p99={np.percentile(loo_distances, 99):.3f}, max={np.max(loo_distances):.3f}"
    )


if __name__ == "__main__":
    main()
