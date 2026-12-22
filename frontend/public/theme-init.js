(() => {
  const supportedThemes = new Set([
    "cloud",
    "midnight",
    "sunset",
    "emerald",
    "violet",
    "sand",
    "rose",
    "ocean",
    "forest",
    "lavender",
    "amber",
    "graphite",
    "ice",
    "cherry",
  ]);
  const storedTheme = window.localStorage.getItem("bizagent-theme");
  const theme = supportedThemes.has(storedTheme) ? storedTheme : "midnight";
  const storedMode = window.localStorage.getItem("bizagent-color-mode");
  const colorMode = storedMode === "light" ? "light" : "dark";

  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.colorMode = colorMode;
  window.localStorage.setItem("bizagent-theme", theme);
  window.localStorage.setItem("bizagent-color-mode", colorMode);
})();
