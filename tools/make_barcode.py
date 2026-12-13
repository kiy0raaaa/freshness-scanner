"""
tools/make_barcode.py
Generate barcode Code 128B siap cetak/scan untuk mengaktifkan scan warna kertas antosianin.
Output: assets/barcode_scan_antosianin.png
"""

import os
import cv2
import numpy as np

# Tabel pola modul Code 128 (kode 0..106)
CODE128_PATTERNS = [
    "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312",
    "132212", "221213", "221312", "231212", "112232", "122132", "122231", "113222",
    "123122", "123221", "223211", "221132", "221231", "213212", "223112", "312131",
    "311222", "321122", "321221", "312212", "322112", "322211", "212123", "212321",
    "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313",
    "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121",
    "313121", "211331", "231131", "213113", "213311", "213131", "311123", "311321",
    "331121", "312113", "312311", "332111", "314111", "221411", "431111", "111224",
    "111422", "121124", "121421", "141122", "141221", "112214", "112412", "122114",
    "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
    "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112",
    "421211", "212141", "214121", "412121", "111143", "111341", "131141", "114113",
    "114311", "411113", "411311", "113141", "114131", "311141", "411131",
    "211412",  # 103: Start A
    "211214",  # 104: Start B
    "211232",  # 105: Start C
    "2331112", # 106: Stop
]


def encode_code128b(text: str) -> list[int]:
    """Encode ASCII printable string (32..126) ke bar/space widths Code 128B."""
    codes = [104]  # Start B
    checksum = 104
    for idx, ch in enumerate(text, start=1):
        val = ord(ch) - 32
        if not (0 <= val <= 94):
            raise ValueError(f"Karakter tidak didukung Code 128B: {ch!r}")
        codes.append(val)
        checksum += idx * val
    codes.append(checksum % 103)
    codes.append(106)  # Stop

    modules: list[int] = []
    for code in codes:
        for ch in CODE128_PATTERNS[code]:
            modules.append(int(ch))
    return modules


def render_barcode_png(text: str, out_path: str, module_px: int = 4, bar_h: int = 140) -> None:
    modules = encode_code128b(text)
    total_units = sum(modules)
    quiet_px = 64  # >= 16 modul agar tetap terbaca walau dipotong dekat garis batas
    img_w = total_units * module_px + quiet_px * 2
    img_h = bar_h + 76

    img = np.full((img_h, img_w, 3), 255, dtype=np.uint8)

    x = quiet_px
    is_bar = True
    for w in modules:
        px_w = w * module_px
        if is_bar:
            img[22 : 22 + bar_h, x : x + px_w] = 0
        x += px_w
        is_bar = not is_bar

    # Garis pandu potong tipis di luar quiet zone (tidak mengganggu pembacaan)
    guide_color = (200, 200, 200)
    cv2.rectangle(img, (4, 4), (img_w - 5, img_h - 5), guide_color, 1)

    font = cv2.FONT_HERSHEY_SIMPLEX
    label_size, _ = cv2.getTextSize(text, font, 0.75, 2)
    tx = max(10, (img_w - label_size[0]) // 2)
    ty = 22 + bar_h + 36
    cv2.putText(img, text, (tx, ty), font, 0.75, (0, 0, 0), 2, cv2.LINE_AA)

    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    cv2.imwrite(out_path, img)


if __name__ == "__main__":
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    out = os.path.join(root, "assets", "barcode_scan_antosianin.png")
    render_barcode_png("JB-SCAN-ANTOSIANIN", out)
    print(f"Saved: {out}")
