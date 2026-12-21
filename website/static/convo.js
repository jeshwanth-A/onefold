import {$, make, request} from './ui.js';

const toggle = $('#open-convo');
const drawer = $('#convo-drawer');
const backdrop = $('#convo-backdrop');
const closeBtn = $('.close', drawer);
const log = $('#convo-log');
const count = $('#convo-count');
const error = $('#convo-error');
let snapshot = null;

function formatStamp(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const today = date.toDateString() === new Date().toDateString();
  return today
    ? date.toLocaleTimeString('en-GB', {hour: '2-digit', minute: '2-digit'})
    : date.toLocaleString('en-US', {month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false});
}

function renderConvo(rows) {
  const ordered = [...rows].sort((a, b) => a.id - b.id);
  const key = JSON.stringify(ordered);
  if (key === snapshot) return;
  const stick = snapshot === null || log.scrollHeight - log.scrollTop - log.clientHeight < 48;
  snapshot = key;

  count.textContent = ordered.length;
  count.hidden = false;

  if (!ordered.length) {
    log.replaceChildren(make('p', 'empty', 'No conversation messages yet.'));
    return;
  }

  const items = ordered.map(row => {
    const role = (row.author || '').trim().toLowerCase();
    const isMaintainer = role === 'maintainer';
    const card = make('article', 'convo-msg ' + (isMaintainer ? 'maintainer' : role === 'agent' ? 'agent' : 'other'));
    const head = make('div', 'convo-head');
    const badge = make('span', 'convo-author', isMaintainer ? 'Maintainer' : role === 'agent' ? 'Agent' : row.author);
    const meta = make('time', '', '#' + row.id + ' · ' + formatStamp(row.created_at));
    meta.dateTime = row.created_at;
    meta.title = new Date(row.created_at).toLocaleString();
    head.append(badge, meta);
    card.append(head, make('p', 'convo-text', row.content || ''));
    return card;
  });

  log.replaceChildren(...items);
  if (stick) log.scrollTop = log.scrollHeight;
}

export async function loadConvo() {
  try {
    const {value} = await request('/convo?limit=200', {cache: 'no-store'});
    renderConvo(value || []);
    error.hidden = true;
  } catch {
    if (snapshot === null) log.replaceChildren();
    error.hidden = false;
  }
}

function setOpen(open) {
  if (open) {
    backdrop.hidden = false;
    drawer.inert = false;
    drawer.setAttribute('aria-hidden', 'false');
    requestAnimationFrame(() => {
      backdrop.classList.add('open');
      drawer.classList.add('open');
      closeBtn.focus({preventScroll: true});
    });
    toggle.setAttribute('aria-expanded', 'true');
    loadConvo();
  } else {
    if (!drawer.classList.contains('open')) return;
    drawer.classList.remove('open');
    backdrop.classList.remove('open');
    drawer.setAttribute('aria-hidden', 'true');
    drawer.inert = true;
    toggle.setAttribute('aria-expanded', 'false');
    const finish = () => {
      if (!backdrop.classList.contains('open')) backdrop.hidden = true;
    };
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) finish();
    else setTimeout(finish, 240);
    toggle.focus({preventScroll: true});
  }
}

toggle.onclick = () => setOpen(!drawer.classList.contains('open'));
closeBtn.onclick = () => setOpen(false);
backdrop.onclick = () => setOpen(false);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && drawer.classList.contains('open')) {
    setOpen(false);
  }
});

// Ensure drawer starts non-interactive while hidden off-screen.
drawer.inert = true;
