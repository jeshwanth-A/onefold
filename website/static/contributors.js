import {$, make, request} from './ui.js';
import {offeringName} from './offerings.js';

const body = $('#contributor-rows');
const count = $('#contributor-count');
const error = $('#contributor-error');
let snapshot = null;

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-US', {
    month: 'short', day: 'numeric',
    year: date.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined,
  });
}

function showContributors(rows) {
  const mapped = rows.map(row => ({
    ...row,
    offering: offeringName(row.offerings_id),
  }));
  const key = JSON.stringify(mapped);
  if (snapshot === key) return;
  snapshot = key;

  count.textContent = mapped.length;
  count.hidden = false;

  if (!mapped.length) {
    const row = make('tr');
    const empty = make('td', 'empty', 'No contributions yet.');
    empty.colSpan = 3;
    row.append(empty);
    body.replaceChildren(row);
    return;
  }

  const items = mapped.map(item => {
    const row = make('tr');
    const user = make('th', 'contrib-user');
    user.scope = 'row';
    user.append(make('span', '', item.user_name));
    if (item.created_at) {
      const time = make('time', '', formatDate(item.created_at));
      time.dateTime = item.created_at;
      time.title = new Date(item.created_at).toLocaleString();
      user.append(time);
    }
    row.append(user, make('td', '', item.offering), make('td', '', item.content));
    return row;
  });

  body.replaceChildren(...items);
}

export async function loadContributors() {
  try {
    const {value} = await request('/contributions', {cache: 'no-store'});
    showContributors(value || []);
    error.hidden = true;
  } catch {
    if (snapshot === null) body.replaceChildren();
    error.hidden = false;
  }
}
