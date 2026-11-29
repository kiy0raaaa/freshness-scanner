// src/components/Navbar.jsx
// Header: logo, status server, tombol tema, dan tab navigasi.

import Icon from "./Icon";

const TABS = [
  { id: "scan", label: "Pindai", icon: "scan" },
  { id: "history", label: "Riwayat", icon: "clock" },
  { id: "guide", label: "Panduan", icon: "book" },
];

const STATUS_STYLE = {
  online: { dot: "bg-emerald-500", text: "Server terhubung" },
  offline: { dot: "bg-red-500", text: "Server terputus" },
  "no-model": { dot: "bg-amber-500", text: "Model belum dimuat" },
  checking: { dot: "bg-slate-400 animate-pulse", text: "Memeriksa server..." },
};

export default function Navbar({ tab, onTabChange, historyCount, serverStatus, onRetryServer, dark, onToggleDark }) {
  const st = STATUS_STYLE[serverStatus] ?? STATUS_STYLE.checking;

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/80 backdrop-blur dark:border-slate-800 dark:bg-slate-900/80">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-600 text-white">
            <Icon name="scan" className="h-5 w-5" />
          </div>
          <div className="leading-tight">
            <p className="text-sm font-bold text-slate-900 dark:text-slate-100">FreshScan</p>
            <p className="hidden text-xs text-slate-500 sm:block dark:text-slate-400">Indikator antosianin</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onRetryServer}
            title="Klik untuk cek ulang koneksi"
            className="flex items-center gap-2 rounded-full border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <span className={`h-2 w-2 rounded-full ${st.dot}`} />
            <span className="hidden sm:inline">{st.text}</span>
          </button>
          <button
            type="button"
            onClick={onToggleDark}
            aria-label="Ganti tema"
            className="rounded-full border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <Icon name={dark ? "sun" : "moon"} className="h-4 w-4" />
          </button>
        </div>
      </div>

      <nav className="mx-auto flex max-w-5xl gap-1 px-4 pb-2">
        {TABS.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => onTabChange(t.id)}
              className={`flex flex-1 items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold transition-colors sm:flex-none sm:px-5 ${
                active
                  ? "bg-violet-600 text-white"
                  : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              }`}
            >
              <Icon name={t.icon} className="h-4 w-4" />
              {t.label}
              {t.id === "history" && historyCount > 0 && (
                <span className={`rounded-full px-1.5 text-xs ${active ? "bg-white/25" : "bg-slate-200 dark:bg-slate-700"}`}>
                  {historyCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>
    </header>
  );
}