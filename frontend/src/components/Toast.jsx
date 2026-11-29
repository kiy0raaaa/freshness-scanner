// src/components/Toast.jsx
// Notifikasi singkat dengan palet warna harmonis yang tidak menutup tab bar mobile.

export default function Toast({ toast }) {
  if (!toast) return null;
  const cls =
    toast.type === "error"
      ? "border-[var(--danger-border)] bg-[var(--danger)] text-white"
      : "border-[var(--border)] bg-[var(--band-bg)] text-[var(--band-text)]";
  return (
    <div
      role="status"
      aria-live="polite"
      style={{ boxShadow: "var(--shadow-float)" }}
      className={`fixed bottom-20 left-1/2 z-50 -translate-x-1/2 rounded-xl border px-4 py-2.5 text-xs font-semibold md:bottom-6 ${cls}`}
    >
      {toast.message}
    </div>
  );
}
