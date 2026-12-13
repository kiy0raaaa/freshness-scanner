// src/components/SettingsPage.jsx
// Halaman Settings janganBasi!: tepat 4 tombol (Mode terang, Mode gelap, Ikuti perangkat, Hapus riwayat) + #note.

import { useState } from "react";

export default function SettingsPage({
  hidden = false,
  settings,
  onSettingChange,
  onClearHistory,
  notify,
}) {
  const [note, setNote] = useState("");

  function handleClearHistory() {
    onClearHistory?.();
    setNote("Riwayat sudah dihapus.");
    notify?.("Riwayat dihapus");
  }

  return (
    <section id="settings" hidden={hidden}>
      <h2>Settings</h2>

      <div className="set">
        <button
          type="button"
          data-t="light"
          className={settings.theme === "light" ? "on" : ""}
          onClick={() => onSettingChange("theme", "light")}
        >
          Mode terang
        </button>
        <button
          type="button"
          data-t="dark"
          className={settings.theme === "dark" ? "on" : ""}
          onClick={() => onSettingChange("theme", "dark")}
        >
          Mode gelap
        </button>
        <button
          type="button"
          data-t="system"
          className={settings.theme === "system" ? "on" : ""}
          onClick={() => onSettingChange("theme", "system")}
        >
          Ikuti perangkat
        </button>
        <button type="button" id="wipe" onClick={handleClearHistory}>
          Hapus riwayat
        </button>
      </div>

      <p id="note" role="status">
        {note}
      </p>
    </section>
  );
}
