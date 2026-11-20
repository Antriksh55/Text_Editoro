// Shared theme constants — separate file to avoid circular imports
export const THEMES = [
  { id: 'light',  label: 'Light',  color: '#f5f2ed' },
  { id: 'dark',   label: 'Dark',   color: '#1c1a18' },
  { id: 'sepia',  label: 'Sepia',  color: '#f4ede0' },
  { id: 'forest', label: 'Forest', color: '#eef4ee' },
];

export function getStoredTheme() {
  return localStorage.getItem('wr_theme') ?? 'light';
}

export function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('wr_theme', theme);
}
