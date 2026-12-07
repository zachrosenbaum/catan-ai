(() => {
  const root = document.documentElement;
  const system = matchMedia('(prefers-color-scheme: light)');
  let selected;
  try { selected = localStorage.getItem('hexLabTheme'); } catch {}
  if (selected !== 'light' && selected !== 'dark') selected = null;

  function apply() {
    const theme = selected || (system.matches ? 'light' : 'dark');
    root.dataset.theme = theme;
    const label = document.getElementById('theme-label');
    if (label) {
      const light = theme === 'light';
      label.textContent = light ? 'Dark mode' : 'Light mode';
      document.getElementById('theme-icon').textContent = light ? '☾' : '☀';
      document.getElementById('theme-toggle').setAttribute('aria-label',light ? 'Switch to dark mode' : 'Switch to light mode');
    }
    document.dispatchEvent(new Event('hex-theme-change'));
  }

  apply();
  system.addEventListener('change',() => { if (!selected) apply(); });
  document.addEventListener('DOMContentLoaded',() => {
    apply();
    document.getElementById('theme-toggle').addEventListener('click',() => {
      selected = root.dataset.theme === 'light' ? 'dark' : 'light';
      try { localStorage.setItem('hexLabTheme',selected); } catch {}
      apply();
    });
  });
})();
