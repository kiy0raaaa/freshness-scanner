// src/components/Navbar.jsx
// Navigasi bergaya editorial modern: bar atas bersih di desktop + tab bar bawah di mobile.

import Icon from "./Icon";

const TABS = [
  { id: "scan", label: "Pindai", icon: "scan" },
  { id: "history", label: "Riwayat", icon: "clock" },
  { id: "dataset", label: "Dataset", icon: "database" },
  { id: "settings", label: "Pengaturan", icon: "settings" },
];

const STATUS_STYLE = {
  online: { dot: "bg-[#32523D] dark:bg-[#78AD8A]", text: "Terhubung" },
  offline: { dot: "bg-[#BF5236] dark:bg-[#EE957B]", text: "Server terputus" },
  "no-model": { dot: "bg-[#B5975C] dark:bg-[#DEC38A]", text: "Model belum dimuat" },
  checking: { dot: "bg-[var(--muted)] animate-pulse", text: "Memeriksa..." },
};

export default function Navbar({
  tab,
  onTabChange,
  devMode = false,
  historyCount,
  serverStatus,
  modelVersion,
  onRetryServer,
  dark,
  onToggleDark,
}) {
  const st = STATUS_STYLE[serverStatus] ?? STATUS_STYLE.checking;
  const visibleTabs = devMode ? TABS : TABS.filter((t) => t.id !== "dataset");

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-[var(--border)] bg-[var(--bg)]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
          {/* Logo gaya editorial mr thrifter */}
          <button
            type="button"
            onClick={() => onTabChange("scan")}
            className="flex items-center gap-3 text-left transition-opacity hover:opacity-85"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent)] text-sm font-extrabold tracking-tight text-[var(--accent-fg)]">
              fs
            </div>
            <div className="leading-none">
              <div className="flex items-center gap-1.5">
                <p className="text-sm font-bold tracking-tight text-[var(--text)]">
                  fresh<span className="font-medium text-[var(--accent)]">scan</span>
                </p>
                {devMode && (
                  <span className="rounded bg-[var(--warm-soft)] px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-[var(--warm)]">
                    DEV
                  </span>
                )}
              </div>
              <p className="mt-1 hidden text-[9px] font-bold uppercase tracking-[0.16em] text-[var(--muted)] sm:block">
                Indikator Antosianin
              </p>
            </div>
          </button>

          {/* Navigasi desktop terpusat (minimalis & bersih) */}
          <nav aria-label="Navigasi utama" className="hidden items-center gap-1 md:flex">
            {visibleTabs.map((t) => {
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onTabChange(t.id)}
                  aria-current={active ? "page" : undefined}
                  className={`flex min-h-[40px] items-center gap-2 rounded-lg px-3.5 py-1.5 text-[13px] font-semibold transition-colors ${
                    active
                      ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                      : "text-[var(--muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--text)]"
                  }`}
                >
                  <Icon name={t.icon} className="h-4 w-4" />
                  {t.label}
                  {t.id === "history" && historyCount > 0 && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                        active
                          ? "bg-[var(--accent)] text-[var(--accent-fg)]"
                          : "border border-[var(--border)] bg-[var(--card)] text-[var(--muted)]"
                      }`}
                    >
                      {historyCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Aksi kanan: status server + tema + tombol cepat */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onRetryServer}
              title={modelVersion ? `Model: ${modelVersion} — klik untuk cek ulang` : "Klik untuk cek ulang koneksi"}
              className="flex min-h-[40px] items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-xs font-medium text-[var(--muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)]"
            >
              <span className={`h-2 w-2 rounded-full ${st.dot}`} />
              <span className="hidden sm:inline">{st.text}</span>
            </button>

            <button
              type="button"
              onClick={onToggleDark}
              aria-label="Ganti tema terang atau gelap"
              title={dark ? "Pindah ke Mode Terang" : "Pindah ke Mode Gelap"}
              className="flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--card)] text-[var(--muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)]"
            >
              <Icon name={dark ? "sun" : "moon"} className="h-4 w-4" />
            </button>

            {tab !== "scan" && (
              <button
                type="button"
                onClick={() => onTabChange("scan")}
                className="hidden min-h-[40px] items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 text-xs font-semibold text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-hover)] sm:flex"
              >
                + Pindai Baru
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Tab bar bawah di mobile */}
      <nav
        aria-label="Navigasi mobile"
        className={`fixed inset-x-0 bottom-0 z-40 grid ${
          visibleTabs.length === 4 ? "grid-cols-4" : "grid-cols-3"
        } border-t border-[var(--border)] bg-[var(--card)] pb-[env(safe-area-inset-bottom)] md:hidden`}
      >
        {visibleTabs.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => onTabChange(t.id)}
              aria-current={active ? "page" : undefined}
              className={`relative flex min-h-[56px] flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-semibold ${
                active ? "text-[var(--accent)]" : "text-[var(--muted)]"
              }`}
            >
              <Icon name={t.icon} className="h-5 w-5" />
              <span>{t.label}</span>
              {t.id === "history" && historyCount > 0 && (
                <span className="absolute right-2.5 top-1.5 rounded-full bg-[var(--accent)] px-1.5 text-[10px] font-bold leading-tight text-[var(--accent-fg)]">
                  {historyCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>
    </>
  );
}
