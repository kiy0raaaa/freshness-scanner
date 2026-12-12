// src/components/Bar.jsx
// Bilah atas janganBasi!: logo pisau+ikan, tombol tema, dan navigasi 5 tab.

const NAV = [
  {
    id: "home",
    label: "Beranda",
    path: "M3 11l9-8 9 8v10H3z",
  },
  {
    id: "scan",
    label: "Scan",
    path: "M3 8V3h5M16 3h5v5M21 16v5h-5M8 21H3v-5M6 12h12",
  },
  {
    id: "hist",
    label: "Riwayat",
    path: "M12 3a9 9 0 109 9M12 7v5l4 2",
    extra: <circle cx="12" cy="12" r="9" />,
  },
  {
    id: "tutorial",
    label: "Tutorial",
    path: "M4 5h7v15H4zM13 5h7v15h-7z",
  },
  {
    id: "settings",
    label: "Settings",
    path: "M4 7h16M4 17h16M9 4v6M15 14v6",
  },
];

const DATASET = {
  id: "dataset",
  label: "Dataset",
  path: "M12 3c4.4 0 8 1.3 8 3v12c0 1.7-3.6 3-8 3s-8-1.3-8-3V6c0-1.7 3.6-3 8-3zM4 8c0 1.7 3.6 3 8 3s8-1.3 8-3",
};

function Logo() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <g transform="rotate(45 12 12)">
        <path d="M1 12c3-4.5 13-4.5 17 0-4 4.5-14 4.5-17 0zM18 12l5-3.5v7zM5 11.3h.1" />
      </g>
      <g transform="rotate(-45 12 12)">
        <path d="M13 12H4M4 12a1.6 1.6 0 11-2-1.8M4 12a1.6 1.6 0 10-2 1.8" />
        <path style={{ fill: "var(--bg)" }} d="M13 12c0-6 10-6 10 0s-10 6-10 6z" />
      </g>
    </svg>
  );
}

export default function Bar({ tab, onTabChange, dark, onToggleTheme, devMode = false }) {
  const items = devMode ? [...NAV, DATASET] : NAV;

  return (
    <div className="bar">
      <header>
        <h1>
          <Logo />
          <span>
            janganBasi!
            <small>kertas indikator antosianin</small>
          </span>
        </h1>
        <button
          id="theme"
          type="button"
          onClick={onToggleTheme}
          aria-label="Ganti mode terang atau gelap"
          title={dark ? "Pindah ke mode terang" : "Pindah ke mode gelap"}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="8" />
            <path d="M12 4a8 8 0 010 16z" style={{ fill: "currentColor" }} />
          </svg>
        </button>
      </header>

      <nav aria-label="Navigasi utama">
        {items.map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              data-p={item.id}
              className={active ? "on" : ""}
              aria-current={active ? "page" : undefined}
              onClick={() => onTabChange(item.id)}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                {item.extra}
                <path d={item.path} />
              </svg>
              {item.label}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
