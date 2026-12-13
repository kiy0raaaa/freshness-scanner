#!/usr/bin/env python3
"""Fase 6 - tools/make_marker_sheet.py

Menghasilkan lembar stiker/holder penanda cetak A4 (skala 100 %, 300 DPI) berisi:
- 4 penanda ArUco DICT_4X4_50 (ID 0=TL, 1=TR, 2=BR, 3=BL)
- Cincin putih 4 mm di sekeliling jendela kertas sebagai referensi white balance
- Jendela kertas indikator 24 x 24 mm di tengah holder (70 x 70 mm)

Pemakaian:
    python tools/make_marker_sheet.py
    python tools/make_marker_sheet.py --out-dir assets
"""

from __future__ import annotations

import argparse
import os
import sys

import cv2
import numpy as np

# Geometri fisik holder (mm) — harus sinkron dengan konstanta kanonik indicator_gate.py
CARD_MM = 70.0
MARKER_MM = 14.0
MARKER_MARGIN_MM = 3.0
WINDOW_MM = 24.0
RING_MM = 4.0

A4_W_MM = 210.0
A4_H_MM = 297.0
A4_W_PT = 595.2756
A4_H_PT = 841.8898
DEFAULT_DPI = 300


def _mm_to_px(mm: float, dpi: int) -> int:
    return int(round(mm * dpi / 25.4))


def render_single_holder(dpi: int = DEFAULT_DPI) -> np.ndarray:
    """Merender satu kartu holder 70x70 mm dalam BGR uint8 pada DPI tertentu."""
    side = _mm_to_px(CARD_MM, dpi)
    m_px = _mm_to_px(MARKER_MM, dpi)
    margin = _mm_to_px(MARKER_MARGIN_MM, dpi)
    win_px = _mm_to_px(WINDOW_MM, dpi)
    ring_px = _mm_to_px(RING_MM, dpi)

    card = np.full((side, side, 3), 255, dtype=np.uint8)
    aruco_dict = cv2.aruco.getPredefinedDictionary(cv2.aruco.DICT_4X4_50)

    positions = [
        (0, margin, margin),
        (1, side - margin - m_px, margin),
        (2, side - margin - m_px, side - margin - m_px),
        (3, margin, side - margin - m_px),
    ]
    for marker_id, x, y in positions:
        marker_gray = cv2.aruco.generateImageMarker(aruco_dict, marker_id, m_px)
        card[y:y + m_px, x:x + m_px] = cv2.cvtColor(marker_gray, cv2.COLOR_GRAY2BGR)

    # Cincin putih 4 mm + garis batas jendela kertas di tengah
    w0 = (side - win_px) // 2
    w1 = w0 + win_px
    r0 = max(0, w0 - ring_px)
    r1 = min(side, w1 + ring_px)
    cv2.rectangle(card, (r0, r0), (r1, r1), (225, 225, 225), 1)
    cv2.rectangle(card, (w0, w0), (w1, w1), (90, 90, 90), 2)

    # Garis potong luar holder
    cv2.rectangle(card, (0, 0), (side - 1, side - 1), (160, 160, 160), 2)

    font = cv2.FONT_HERSHEY_SIMPLEX
    scale = max(0.35, dpi / 550.0)
    cv2.putText(card, "POTONG JENDELA", (w0 + 8, (w0 + w1) // 2),
                font, scale, (140, 140, 140), 1, cv2.LINE_AA)
    cv2.putText(card, "janganBasi! holder 70x70mm", (margin + m_px + 6, margin + int(m_px * 0.6)),
                font, scale * 0.9, (60, 60, 60), 1, cv2.LINE_AA)
    return card


def build_a4_sheet(dpi: int = DEFAULT_DPI) -> np.ndarray:
    """Menyusun 6 holder (2x3) di atas lembar A4 300 DPI + penggaris verifikasi 50 mm."""
    w_px = _mm_to_px(A4_W_MM, dpi)
    h_px = _mm_to_px(A4_H_MM, dpi)
    sheet = np.full((h_px, w_px, 3), 255, dtype=np.uint8)

    holder = render_single_holder(dpi=dpi)
    hs = holder.shape[0]
    cols, rows = 2, 3
    gap_x = _mm_to_px(16.0, dpi)
    gap_y = _mm_to_px(14.0, dpi)
    start_x = (w_px - (cols * hs + (cols - 1) * gap_x)) // 2
    start_y = _mm_to_px(26.0, dpi)

    for r in range(rows):
        for c in range(cols):
            x = start_x + c * (hs + gap_x)
            y = start_y + r * (hs + gap_y)
            sheet[y:y + hs, x:x + hs] = holder

    # Header + penggaris kalibrasi cetak 50 mm
    font = cv2.FONT_HERSHEY_SIMPLEX
    cv2.putText(
        sheet,
        "janganBasi! Penanda ArUco (DICT_4X4_50, ID 0-3) - Cetak Skala 100% (A4)",
        (_mm_to_px(18.0, dpi), _mm_to_px(14.0, dpi)),
        font, 0.8, (20, 20, 20), 2, cv2.LINE_AA,
    )
    ruler_x = _mm_to_px(18.0, dpi)
    ruler_y = h_px - _mm_to_px(14.0, dpi)
    ruler_w = _mm_to_px(50.0, dpi)
    cv2.line(sheet, (ruler_x, ruler_y), (ruler_x + ruler_w, ruler_y), (0, 0, 0), 3)
    cv2.line(sheet, (ruler_x, ruler_y - 14), (ruler_x, ruler_y + 14), (0, 0, 0), 3)
    cv2.line(sheet, (ruler_x + ruler_w, ruler_y - 14), (ruler_x + ruler_w, ruler_y + 14), (0, 0, 0), 3)
    cv2.putText(
        sheet,
        "Cek skala cetak: garis ini harus tepat 50 mm",
        (ruler_x + ruler_w + _mm_to_px(5.0, dpi), ruler_y + 8),
        font, 0.65, (30, 30, 30), 2, cv2.LINE_AA,
    )
    return sheet


def write_a4_pdf(img_bgr: np.ndarray, pdf_path: str) -> None:
    """Menulis gambar A4 ke PDF skala 100 % (595.28 x 841.89 pt) tanpa dependensi eksternal."""
    ok, buf = cv2.imencode(".jpg", img_bgr, [int(cv2.IMWRITE_JPEG_QUALITY), 95])
    if not ok:
        raise RuntimeError("Gagal mengenkode gambar ke JPEG untuk PDF.")
    jpeg_bytes = buf.tobytes()
    h_px, w_px = img_bgr.shape[:2]

    content_stream = f"q {A4_W_PT:.4f} 0 0 {A4_H_PT:.4f} 0 0 cm /Im0 Do Q\n".encode("ascii")

    objs = [
        b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
        b"2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
        (
            f"3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {A4_W_PT:.4f} {A4_H_PT:.4f}] "
            f"/Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n"
        ).encode("ascii"),
        (
            f"4 0 obj\n<< /Type /XObject /Subtype /Image /Width {w_px} /Height {h_px} "
            f"/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode "
            f"/Length {len(jpeg_bytes)} >>\nstream\n"
        ).encode("ascii") + jpeg_bytes + b"\nendstream\nendobj\n",
        (
            f"5 0 obj\n<< /Length {len(content_stream)} >>\nstream\n".encode("ascii")
            + content_stream
            + b"endstream\nendobj\n"
        ),
    ]

    pdf = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets = []
    for obj in objs:
        offsets.append(len(pdf))
        pdf.extend(obj)

    xref_pos = len(pdf)
    pdf.extend(f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode("ascii"))
    for off in offsets:
        pdf.extend(f"{off:010d} 00000 n \n".encode("ascii"))
    pdf.extend(
        (
            f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\n"
            f"startxref\n{xref_pos}\n%%EOF\n"
        ).encode("ascii")
    )

    with open(pdf_path, "wb") as fh:
        fh.write(pdf)


def main() -> int:
    ap = argparse.ArgumentParser(description="Buat lembar penanda ArUco A4 (PNG + PDF) skala 100%.")
    ap.add_argument("--out-dir", default="assets", help="Direktori keluaran PNG & PDF")
    ap.add_argument("--dpi", type=int, default=DEFAULT_DPI)
    args = ap.parse_args()

    os.makedirs(args.out_dir, exist_ok=True)
    sheet = build_a4_sheet(dpi=args.dpi)
    png_path = os.path.join(args.out_dir, "marker_sheet_a4.png")
    pdf_path = os.path.join(args.out_dir, "marker_sheet_a4.pdf")
    if not cv2.imwrite(png_path, sheet):
        raise SystemExit(f"Gagal menulis {png_path}")
    write_a4_pdf(sheet, pdf_path)
    print(f"[ok] PNG: {png_path} ({sheet.shape[1]}x{sheet.shape[0]} px @ {args.dpi} DPI)")
    print(f"[ok] PDF: {pdf_path} (A4 100%)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
