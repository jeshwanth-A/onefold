import {$, make, request, showIssue, stamp} from './ui.js';

const list = $('#worksnap-rows'), search = $('#term');
const pageSize = 50;
let limit = pageSize, pending = 0, rows = [], snapshot, more = false;

function worksnap({id, heading, summary, created_at}) {
  const item = make('article', 'worksnap');
  item.dataset.id = id;
  const header = make('div', 'worksnap-head');
  header.append(make('h3', '', heading));
  if (created_at) header.append(stamp(created_at));
  item.append(header, make('p', 'summary', summary));
  return item;
}

function render(reset = false) {
  const query = search.value.trim().toLowerCase();
  const matches = rows.filter(({heading, summary}) =>
    !query || heading.toLowerCase().includes(query) || summary.toLowerCase().includes(query));
  const items = matches.map(worksnap);
  if (!items.length) items.push(make('p', 'empty', query ? 'No matching worksnaps.' : 'No worksnaps yet.'));
  if (more) {
    const earlier = make('button', 'more', 'Load earlier worksnaps');
    earlier.onclick = async () => {
      earlier.disabled = true;
      await loadWorksnaps(limit + pageSize);
      earlier.disabled = false;
    };
    items.push(earlier);
  }

  // Keep the same paragraph in view when new work arrives above it.
  const top = list.getBoundingClientRect().top;
  const anchor = !reset && list.scrollTop > 0 &&
    [...list.querySelectorAll('.worksnap')].find(item => item.getBoundingClientRect().bottom > top);
  const before = anchor && anchor.getBoundingClientRect().top;
  const replacement = anchor && items.find(item => item.dataset.id === anchor.dataset.id);
  list.replaceChildren(...items);
  if (reset) list.scrollTop = 0;
  else if (replacement) list.scrollTop += replacement.getBoundingClientRect().top - before;
}

export async function loadWorksnaps(count = limit) {
  // A background refresh must not supersede a request for older entries.
  if (pending >= count) return;
  pending = count;
  try {
    // Request one extra row so an exact page never shows a dead load button.
    const {value} = await request('/worksnaps?limit=' + (count + 1), {cache:'no-store'});
    if (pending !== count) return;
    const next = value.slice(0, count).map(({id, heading, summary, created_at}) => ({id, heading, summary, created_at}));
    const key = JSON.stringify([next, value.length > count]);
    limit = count;
    showIssue(list, '');
    if (snapshot === key) return;
    rows = next;
    more = value.length > count;
    render();
    snapshot = key;
  } catch {
    if (pending !== count) return;
    if (!snapshot) list.replaceChildren();
    showIssue(list, 'Can’t refresh worksnaps. Retrying…');
  } finally {
    if (pending === count) pending = 0;
  }
}

search.oninput = () => {
  $('#clear-search').hidden = !search.value;
  $('.quick-search kbd').hidden = !!search.value;
  render(true);
};
$('#clear-search').onclick = () => {
  search.value = '';
  search.oninput();
  search.focus();
};
