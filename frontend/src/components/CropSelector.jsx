// src/components/CropSelector.jsx
// Kotak seleksi yang bisa digeser dan diubah ukurannya di atas foto (koordinat 0-1).

import { useRef } from "react";

const MIN_SIZE = 0.08;
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

const HANDLES = [
  { mode: "nw", pos: "-left-3 -top-3 cursor-nwse-resize" },
  { mode: "ne", pos: "-right-3 -top-3 cursor-nesw-resize" },
  { mode: "sw", pos: "-bottom-3 -left-3 cursor-nesw-resize" },
  { mode: "se", pos: "-bottom-3 -right-3 cursor-nwse-resize" },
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
      let x1 = x;
      let y1 = y;
      let x2 = x + w;
      let y2 = y + h;
      if (d.mode.includes("w")) x1 = clamp(x1 + dx, 0, x2 - MIN_SIZE);
      if (d.mode.includes("e")) x2 = clamp(x2 + dx, x1 + MIN_SIZE, 1);
      if (d.mode.includes("n")) y1 = clamp(y1 + dy, 0, y2 - MIN_SIZE);
      if (d.mode.includes("s")) y2 = clamp(y2 + dy, y1 + MIN_SIZE, 1);
      x = x1;
      y = y1;
      w = x2 - x1;
      h = y2 - y1;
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
        alt="Foto area kertas indikator"
        draggable={false}
        className="block max-h-[55vh] w-auto max-w-full rounded-xl"
      />

      <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-xl">
        <div style={boxStyle} className="absolute border-2 border-[#FDFCF9] shadow-[0_0_0_9999px_rgba(16,22,19,0.52)]" />
      </div>

      <div
        style={boxStyle}
        onPointerDown={(e) => startDrag(e, "move")}
        className={`absolute ${readOnly ? "" : "cursor-move"}`}
      >
        <span className="absolute left-1 top-1 rounded-md bg-[var(--accent)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--accent-fg)]">
          Kertas indikator
        </span>
        {!readOnly &&
          HANDLES.map((h) => (
            <span
              key={h.mode}
              onPointerDown={(e) => startDrag(e, h.mode)}
              className={`absolute h-6 w-6 rounded-full border-2 border-[var(--accent)] bg-[#FDFCF9] ${h.pos}`}
            />
          ))}
      </div>
    </div>
  );
}
