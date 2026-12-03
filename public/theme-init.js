// Blocking theme init: runs before first paint to avoid a flash of the wrong theme.
// Storage keys must stay in sync with src/components/system/theme-provider.tsx.
(function () {
  try {
    var theme = localStorage.getItem("financetrack-theme");
    var dark =
      theme === "dark" ||
      ((!theme || theme === "system") &&
        window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.classList.toggle("dark", dark);
    var accent = localStorage.getItem("financetrack-accent");
    document.documentElement.classList.toggle("theme-emerald", accent === "emerald");
    document.documentElement.classList.toggle("theme-navy", accent === "navy");
    document.documentElement.classList.toggle("theme-violet", accent === "violet");
    document.documentElement.classList.toggle("theme-cyan", accent === "cyan");
    document.documentElement.classList.toggle("theme-rose", accent === "rose");
    document.documentElement.classList.toggle("theme-amber", accent === "amber");
  } catch (_error) {
    // localStorage may be unavailable; the stylesheet's light theme is the fallback.
  }
})();
