import {$, make, request} from './ui.js';
import {openInbox, sendToMaintainer} from './inbox.js';
import {userSelect, maintainer} from './user.js';

const form = $('#offer-form');
const send = $('button[type=submit]', form);
const message = $('#offer-message');
const choices = $('#offer-choices');
const error = $('#offer-error');
const confirmation = $('#offer-confirmation');
const retry = $('#retry-inbox');
const another = $('#edit-offer');
const body = $('#offering-rows');
const offeringNames = new Map();
const drafts = new Map();
const receipts = new Map();
let snapshot, owner = userSelect.value;

export function offeringName(id) {
  return offeringNames.get(Number(id)) || ('#' + id);
}

userSelect.addEventListener('change', () => {
  drafts.set(owner, {message:message.value, choices:new FormData(form).getAll('offering')});
  owner = userSelect.value;
  const draft = drafts.get(owner);
  message.value = draft?.message || '';
  for (const input of choices.querySelectorAll('input')) input.checked = !!draft?.choices.includes(input.value);
  error.hidden = true;
  showReceipt();
});

function progressCell(received, needed) {
  const cell = make('td', 'offering-progress');
  // Amounts are free text. Only compare numbers expressed in the same unit.
  const amount = /^(\d+(?:\.\d+)?)(?:\s+(.+))?$/;
  const have = received?.trim().match(amount);
  const goal = needed?.trim().match(amount);
  const sameUnit = have && goal && (have[2] === goal[2] ||
    (have[1] === '1' && have[2] + 's' === goal[2]) ||
    (goal[1] === '1' && goal[2] + 's' === have[2]));
  if (!sameUnit || !Number.isFinite(+have[1]) || !Number.isFinite(+goal[1])) {
    cell.textContent = 'Received ' + (received || '—') + '\nNeeded ' + (needed || '—');
    return cell;
  }
  cell.textContent = have[1] + ' of ' + needed;
  if (Number(goal[1]) > 0) {
    const bar = make('progress');
    bar.max = Number(goal[1]);
    bar.value = Number(have[1]);
    bar.setAttribute('aria-hidden', 'true');
    cell.append(bar);
  }
  return cell;
}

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
  for (const {id, name, reason, received, needed, status} of rows) {
    offeringNames.set(Number(id), name);
    const row = make('tr');
    const title = make('th', '', name);
    title.scope = 'row';
    title.append(make('span', 'offering-reason', reason));
    const state = make('td');
    const badge = make('span', 'offering-status', status);
    badge.dataset.status = status.trim().toLowerCase();
    state.append(badge);
    row.append(title, progressCell(received, needed), state);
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

function showReceipt() {
  const receipt = receipts.get(userSelect.value);
  form.hidden = !!receipt;
  confirmation.hidden = !receipt;
  if (!receipt) return;
  $('h3', confirmation).textContent = receipt.delivered ? 'Offer sent to the maintainer’s inbox.' : 'Offer saved.';
  $('p', confirmation).hidden = retry.hidden = receipt.delivered;
}

// Once /offers succeeds, a retry must only send the inbox message.
async function deliverOffer(user, text) {
  userSelect.disabled = retry.disabled = another.disabled = true;
  retry.textContent = 'Sending…';
  try {
    await sendToMaintainer(user, text);
    receipts.set(user, {delivered:true});
  } catch {
    receipts.set(user, {delivered:false, text});
  } finally {
    retry.textContent = 'Retry inbox delivery';
    userSelect.disabled = retry.disabled = another.disabled = false;
  }
  showReceipt();
  $('h3', confirmation).focus();
}

retry.onclick = () => deliverOffer(userSelect.value, receipts.get(userSelect.value).text);
$('#offer-inbox').onclick = () => openInbox(maintainer);
form.oninput = () => { error.hidden = true; };
form.onsubmit = async event => {
  event.preventDefault();
  if (send.disabled) return;
  const selected = [...choices.querySelectorAll(':checked')].map(input => input.labels[0].textContent.trim());
  const user = userSelect.value, text = message.value.trim();
  if (!selected.length || !text) {
    error.textContent = !selected.length ? 'Select at least one offering.' : 'Enter a message.';
    error.hidden = false;
    (!selected.length ? $('input', choices) : message).focus();
    return;
  }
  error.hidden = true;
  send.disabled = choices.disabled = userSelect.disabled = message.disabled = true;
  send.textContent = 'Sending…';
  const items = selected.join(', ');
  try {
    await request('/offers', {
      method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({user_name:user, request:items, message:text}),
    });
    form.reset();
    await deliverOffer(user, 'Offer · ' + items + '\n\n' + text);
  } catch (problem) {
    error.textContent = problem.message || 'Could not confirm the offer.';
    error.hidden = false;
  } finally {
    send.disabled = choices.disabled = userSelect.disabled = message.disabled = false;
    send.textContent = 'Send offer';
  }
};
another.onclick = () => {
  receipts.delete(userSelect.value);
  showReceipt();
  $('input', choices).focus();
};
