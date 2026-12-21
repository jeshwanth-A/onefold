import {$} from './ui.js';

export const userSelect = $('#user-select');
export const maintainer = 'Maintainer';
export const visitors = new Set([...userSelect.options].map(option => option.value));
visitors.delete(maintainer);

export function addVisitor(name) {
  if (!name?.trim() || name.trim().toLowerCase() === 'maintainer' || visitors.has(name)) return;
  visitors.add(name);
  userSelect.add(new Option(name, name));
}

try {
  const saved = localStorage.getItem('onefold-visitor');
  addVisitor(saved);
  if (saved === maintainer || visitors.has(saved)) userSelect.value = saved;
} catch { /* The picker also works without storage. */ }

function showUser() {
  for (const label of document.querySelectorAll('.current-user')) label.textContent = userSelect.value;
  userSelect.title = userSelect.value;
}
showUser();
userSelect.addEventListener('change', () => {
  showUser();
  try { localStorage.setItem('onefold-visitor', userSelect.value); } catch { /* Storage disabled. */ }
});
