"use client";

import { useEffect, useState } from "react";

type Mode = "auto" | "light" | "dark";
const NEXT: Record<Mode, Mode> = { auto: "light", light: "dark", dark: "auto" };

export default function ThemeToggle() {
  const [mode, setMode] = useState<Mode>("auto");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const saved = localStorage.getItem("mirtos-theme");
    if (saved === "light" || saved === "dark") setMode(saved);
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    if (mode === "auto") {
      document.documentElement.removeAttribute("data-theme");
      localStorage.removeItem("mirtos-theme");
    } else {
      document.documentElement.setAttribute("data-theme", mode);
      localStorage.setItem("mirtos-theme", mode);
    }
  }, [mode, ready]);

  return (
    <button
      className="plainbtn"
      onClick={() => setMode((m) => NEXT[m])}
      title="Follow the system, force light, or force dark"
      aria-label={`Theme: ${mode}. Click to change.`}
    >
      {mode === "auto" ? "theme / auto" : mode === "light" ? "theme / light" : "theme / dark"}
    </button>
  );
}
