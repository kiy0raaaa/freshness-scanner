// src/components/CropSelector.jsx
// Kotak seleksi yang bisa digeser dan diubah ukurannya di atas foto,
// untuk menandai posisi kertas indikator. Koordinat berupa pecahan 0-1.

import { useRef } from "react";

const MIN_SIZE = 0.08;
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

const HANDLES = [
  { mode: "nw", pos: "-left-2.5 -top-2.5 cursor-nwse-resize" },
  { mode: "ne", pos: "-right-2.5 -top-2.5 cursor-nesw-resize" },
  { mode: "sw", pos: "-bottom-2.5 -left-2.5 cursor-nesw-resize" },
  { mode: "se", pos: "-bottom-2.5 -right-2.5 cursor-nwse-resize" },
];

export default function CropSelector({ src, rect, onChange, readOnly = false }) {
  const containerRef = useRef(null);
  const drag = useRef(null);

  function startDrag(e, mode) {
    if (readOnly) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      mode,
      startX: e.clientX,
      startY: e.clientY,
      rect: { ...rect },
      bounds: containerRef.current.getBoundingClientRect(),
    };
  }

  function handleMove(e) {
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.startX) / d.bounds.width;
    const dy = (e.clientY - d.startY) / d.bounds.height;
    let { x, y, w, h } = d.rect;

    if (d.mode === "move") {
      x = clamp(x + dx, 0, 1 - w);
      y = clamp(y + dy, 0, 1 - h);
    } else {
      let x1 = x, y1 = y, x2 = x + w, y2 = y + h;
      if (d.mode.includes("w")) x1 = clamp(x1 + dx, 0, x2 - MIN_SIZE);
      if (d.mode.includes("e")) x2 = clamp(x2 + dx, x1 + MIN_SIZE, 1);
      if (d.mode.includes("n")) y1 = clamp(y1 + dy, 0, y2 - MIN_SIZE);
      if (d.mode.includes("s")) y2 = clamp(y2 + dy, y1 + MIN_SIZE, 1);
      x = x1; y = y1; w = x2 - x1; h = y2 - y1;
    }
    onChange({ x, y, w, h });
  }

  function endDrag() {
    drag.current = null;
  }

  const boxStyle = {
    left: `${rect.x * 100}%`,
    top: `${rect.y * 100}%`,
    width: `${rect.w * 100}%`,
    height: `${rect.h * 100}%`,
  };

  return (
    <div
      ref={containerRef}
      className="relative inline-block max-w-full touch-none select-none"
      onPointerMove={handleMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
    >
      <img
        src={src}
        alt="Foto yang akan dipindai"
        draggable={false}
        className="block max-h-[60vh] w-auto max-w-full rounded-xl"
      />

      {/* Lapisan gelap di luar kotak (hanya visual) */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-xl">
        <div
          style={boxStyle}
          className="absolute border-2 border-white shadow-[0_0_0_9999px_rgba(0,0,0,0.5)]"
        />
      </div>

      {/* Lapisan interaktif: geser + 4 pegangan sudut */}
      <div
        style={boxStyle}
        onPointerDown={(e) => startDrag(e, "move")}
        className={`absolute ${readOnly ? "" : "cursor-move"}`}
      >
        <span className="absolute left-1 top-1 rounded bg-violet-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
          Kertas indikator
        </span>
        {!readOnly &&
          HANDLES.map((h) => (
            <span
              key={h.mode}
              onPointerDown={(e) => startDrag(e, h.mode)}
              className={`absolute h-5 w-5 rounded-full border-2 border-violet-600 bg-white shadow ${h.pos}`}
            />
          ))}
      </div>
    </div>
  );
}