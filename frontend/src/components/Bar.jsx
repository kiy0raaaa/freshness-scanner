// src/components/Bar.jsx
// Bilah atas janganBasi!: logo pisau+ikan, tombol tema, dan navigasi 5 tab.
import { useState } from "react";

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

function NavButton({ item, active, onClick }) {
  return (
    <button
      type="button"
      data-p={item.id}
      className={active ? "on" : ""}
      aria-current={active ? "page" : undefined}
      onClick={onClick}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        {item.extra}
        <path d={item.path} />
      </svg>
      {item.id === "scan" ? <span>{item.label}</span> : item.label}
    </button>
  );
}

export default function Bar({ tab, onTabChange, dark, onToggleTheme }) {
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <div className={`bar${menuOpen ? " nav-open" : ""}`}>
      <header>
        <h1>
          <Logo />
          <span>
            <span className="brand-name"><span>Jangan</span><span>Basi!</span></span>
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

      <button
        type="button"
        className="menu-toggle"
        aria-label={menuOpen ? "Tutup menu navigasi" : "Buka menu navigasi"}
        aria-expanded={menuOpen}
        onClick={() => setMenuOpen((open) => !open)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M3 6h18M3 12h18M3 18h18" />
        </svg>
      </button>

      <nav aria-label="Navigasi utama">
        <div className="nav-links">
          {NAV.filter((item) => item.id !== "scan").map((item) => (
            <NavButton key={item.id} item={item} active={tab === item.id} onClick={() => {
              onTabChange(item.id);
              setMenuOpen(false);
            }} />
          ))}
        </div>
        <div className="nav-scan">
          <NavButton item={NAV.find((item) => item.id === "scan")} active={tab === "scan"} onClick={() => {
            onTabChange("scan");
            setMenuOpen(false);
          }} />
        </div>
      </nav>
    </div>
  );
}
