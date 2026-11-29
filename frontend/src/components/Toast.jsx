// src/components/Toast.jsx
export default function Toast({ toast }) {
  if (!toast) return null;
  const color = toast.type === "error" ? "bg-red-600" : "bg-slate-900 dark:bg-slate-100 dark:text-slate-900";
  return (
    <div
      role="status"
      className={`fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-xl px-4 py-3 text-sm font-medium text-white shadow-lg ${color}`}
    >
      {toast.message}
    </div>
  );
}