// src/components/Toast.jsx
// Pesan singkat di bawah layar. Tanpa bayangan (§9) — pakai border 1px.
export default function Toast({ toast }) {
  if (!toast) return null;
  const color = toast.type === "error" ? "bg-scale-1 text-white" : "bg-fg text-bg";
  return (
    <div
      role="status"
      className={`fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-[10px] border border-border px-4 py-3 text-sm font-medium ${color}`}
    >
      {toast.message}
    </div>
  );
}
