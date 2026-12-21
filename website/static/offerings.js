import {$, make, request} from './ui.js';
import {openInbox} from './inbox.js';

const form = $('#offer-form');
const displayName = $('#offer-name');
const send = $('button[type=submit]', form);
const message = $('#offer-message');
const choices = $('#offer-choices');
const error = $('#offer-error');
const confirmation = $('#offer-confirmation');
const body = $('#offering-rows');
const offeringNames = new Map();
let snapshot, prefilled = '';

export function offeringName(id) {
  return offeringNames.get(Number(id)) || ('#' + id);
}

function prefillName() {
  if (displayName.value !== prefilled) return;
  try {
    prefilled = localStorage.getItem('onefold-visitor') || '';
    displayName.value = prefilled;
  } catch { /* Display names can also be entered manually. */ }
}
prefillName();
document.addEventListener('discussion-saved', prefillName);
document.addEventListener('visitor-changed', prefillName);

function showOfferings(rows) {
  const key = JSON.stringify(rows);
  if (snapshot === key || send.disabled) return;

  const count = $('#offering-count');
  count.textContent = rows.length;
  count.hidden = false;
  const selected = new Set(new FormData(form).getAll('offering'));
  const focused = document.activeElement;
  const items = [], options = [];
  offeringNames.clear();
  for (const {id, name, reason, status} of rows) {
    offeringNames.set(Number(id), name);
    const row = make('tr');
    const title = make('th', '', name);
    title.scope = 'row';
    const state = make('td');
    const badge = make('span', 'offering-status', status);
    badge.dataset.status = status.trim().toLowerCase();
    state.append(badge);
    row.append(title, make('td', '', reason), state);
    items.push(row);

    if (['fulfilled', 'closed'].includes(badge.dataset.status)) continue;
    const label = make('label');
    const input = make('input');
    input.type = 'checkbox';
    input.name = 'offering';
    input.value = String(id);
    input.checked = selected.has(input.value);
    label.append(input, name);
    options.push(label);
  }
  if (!rows.length) {
    const row = make('tr');
    const empty = make('td', 'empty', 'No resource requests yet. You can still choose Other.');
    empty.colSpan = 3;
    row.append(empty);
    items.push(row);
  }
  body.replaceChildren(...items);
  choices.replaceChildren($('legend', choices), ...options, $('#offer-other'));
  if (focused.name === 'offering') {
    const input = [...choices.querySelectorAll('input')].find(el => el.value === focused.value);
    (input || $('#offer-other input')).focus({preventScroll:true});
  }
  snapshot = key;
}

export async function loadOfferings() {
  try {
    const {value} = await request('/offerings');
    showOfferings(value);
    $('#offering-error').hidden = true;
  } catch {
    if (!snapshot) body.replaceChildren();
    $('#offering-error').hidden = false;
  }
}

form.oninput = () => { error.hidden = true; };
form.onsubmit = async event => {
  event.preventDefault();
  if (send.disabled) return;
  const selected = [...choices.querySelectorAll(':checked')].map(input => input.labels[0].textContent.trim());
  const user = displayName.value.trim(), text = message.value.trim();
  const invalidName = !user || user.toLowerCase() === 'maintainer';
  if (!selected.length || invalidName || !text) {
    error.textContent = !selected.length ? 'Select at least one offering.' :
      invalidName ? 'Enter your own display name.' : 'Enter a message.';
    error.hidden = false;
    (!selected.length ? $('input', choices) : invalidName ? displayName : message).focus();
    return;
  }
  error.hidden = true;
  send.disabled = choices.disabled = displayName.disabled = message.disabled = true;
  send.textContent = 'Sending…';
  try {
    await request('/offers', {
      method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({user_name:user, request:selected.join(', '), message:text}),
    });
    form.reset();
    prefilled = displayName.value = user;
    try { localStorage.setItem('onefold-visitor', user); } catch { /* Storage disabled. */ }
    $('#offer-inbox').onclick = () => openInbox(user);
    form.hidden = true;
    confirmation.hidden = false;
    $('h3', confirmation).focus();
  } catch (problem) {
    error.textContent = problem.message || 'Could not confirm the offer.';
    error.hidden = false;
  } finally {
    send.disabled = choices.disabled = displayName.disabled = message.disabled = false;
    send.textContent = 'Send offer';
  }
};
$('#edit-offer').onclick = () => {
  confirmation.hidden = true;
  form.hidden = false;
  $('input', choices).focus();
};
