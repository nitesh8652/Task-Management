// Applies the saved theme before the first paint, so the page never flashes the wrong one.
// A separate file because the server's content security policy blocks inline scripts.
try {
  const theme = localStorage.getItem('theme');
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
} catch { /* storage is blocked: follow the system */ }
