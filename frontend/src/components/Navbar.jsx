// src/components/Navbar.jsx
// Navigasi §8: bar atas + tab di desktop, tab bar bawah di mobile.
// Urutan: Pindai, Riwayat, Panduan, Pengaturan. Status server = titik + teks.

import Icon from "./Icon";

const TABS = [
  { id: "scan", label: "Pindai", icon: "scan" },
  { id: "history", label: "Riwayat", icon: "clock" },
  { id: "guide", label: "Panduan", icon: "book" },
  { id: "settings", label: "Pengaturan", icon: "settings" },
];

const STATUS_STYLE = {
  online: { dot: "bg-scale-5", text: "Server terhubung" },
  offline: { dot: "bg-scale-1", text: "Server terputus" },
  "no-model": { dot: "bg-scale-3", text: "Model belum dimuat" },
  checking: { dot: "bg-muted animate-pulse", text: "Memeriksa server..." },
};

export default function Navbar({ tab, onTabChange, historyCount, serverStatus, onRetryServer, isDark, onToggleTheme }) {
  const st = STATUS_STYLE[serverStatus] ?? STATUS_STYLE.checking;

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-border bg-surface">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-md bg-fg text-bg">
              <Icon name="scan" className="h-5 w-5" />
            </div>
            <div className="leading-tight">
              <p className="text-sm font-bold text-fg">FreshScan</p>
              <p className="hidden text-xs text-muted sm:block">Indikator antosianin</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onRetryServer}
              title="Klik untuk cek ulang koneksi"
              className="flex items-center gap-2 rounded-md border border-border px-3 py-1.5 text-xs font-medium text-muted hover:bg-surface-2"
            >
              <span className={`h-2 w-2 rounded-full ${st.dot}`} />
              <span className="hidden sm:inline">{st.text}</span>
            </button>
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="Ganti tema terang/gelap"
              className="rounded-md border border-border p-2 text-muted hover:bg-surface-2"
            >
              <Icon name={isDark ? "sun" : "moon"} className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Tab atas: hanya desktop */}
        <nav className="mx-auto hidden max-w-5xl gap-1 px-4 pb-2 sm:flex">
          {TABS.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onTabChange(t.id)}
                aria-current={active ? "page" : undefined}
                className={`flex items-center justify-center gap-2 rounded-md px-5 py-2 text-sm font-semibold transition-colors ${
                  active ? "bg-surface-2 text-fg" : "text-muted hover:bg-surface-2 hover:text-fg"
                }`}
              >
                <Icon name={t.icon} className="h-4 w-4" />
                {t.label}
                {t.id === "history" && historyCount > 0 && (
                  <span className="rounded-sm border border-border px-1.5 font-mono text-xs tabular-nums">
                    {historyCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Tab bar bawah: hanya mobile */}
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-surface pb-safe sm:hidden">
        <div className="flex">
          {TABS.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onTabChange(t.id)}
                aria-current={active ? "page" : undefined}
                className={`relative flex min-h-[52px] flex-1 flex-col items-center justify-center gap-0.5 px-1 py-2 text-[11px] font-medium ${
                  active ? "text-fg" : "text-muted"
                }`}
              >
                <Icon name={t.icon} className="h-5 w-5" />
                <span>{t.label}</span>
                {t.id === "history" && historyCount > 0 && (
                  <span className="absolute right-1/2 top-1.5 -mr-5 rounded-full bg-fg px-1.5 font-mono text-[10px] font-bold tabular-nums text-bg">
                    {historyCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
}
