import {$, make, request, icon, showIssue} from './ui.js';
import {openInbox, sendToMaintainer} from './inbox.js';
import {accountChanges, requireAccount, sessionExpired} from './user.js';

import {contributionList} from './contributors.js';

const dialog=$('#offer-dialog'), details=$('#resource-dialog');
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
let snapshot, owner, recipient;

export function offeringName(id) {
  return offeringNames.get(Number(id)) || ('#' + id);
}

accountChanges.addEventListener('change', () => {
  dialog.close();
  if (owner) drafts.set(owner, {message:message.value, choices:new FormData(form).getAll('offering')});
  owner = recipient = undefined;
  form.reset();
  showReceipt();
});

function populateOffer(user) {
  recipient = user.role === 'maintainer' ? {id:user.id, user_name:user.user_name} : null;
  if (owner === user.id) return;
  owner = user.id;
  const draft = drafts.get(owner);
  message.value = draft?.message || '';
  for (const input of choices.querySelectorAll('input')) input.checked = !!draft?.choices.includes(input.value);
  error.hidden = true;
  showReceipt();
}

function closed(row) {
  return ['fulfilled','closed'].includes(row.status.trim().toLowerCase());
}

function progress(row, item) {
  const {received,needed,status}=item;
  const target=make('span','target');
  const amount=/^(\d+(?:\.\d+)?)(?:\s+(.+))?$/;
  const have=received?.trim().match(amount), goal=needed?.trim().match(amount);
  const comparable=have && goal && Number(goal[1])>0 &&
    (have[2]===goal[2] || (have[1]==='1' && have[2]+'s'===goal[2]) ||
      (goal[1]==='1' && goal[2]+'s'===have[2]));
  if(!comparable) {
    target.append(make('span','', 'Received '+(received||'—')+' · Needed '+(needed||'—')),make('span','',status));
    row.append(target);
    return;
  }
  const amountLabel=make('span');
  amountLabel.append(make('b','',have[1]),' of '+needed);
  const ratio=+have[1]/+goal[1];
  const label=closed(item)?status:Math.round(ratio*100)+'%';
  const bar=make('progress',closed(item)?'track filled':'track');
  bar.max=+goal[1];bar.value=+have[1];
  bar.setAttribute('aria-hidden','true');
  target.append(amountLabel,make('span',closed(item)?'done':'',label));
  row.append(target,bar);
}

async function startOffer(id) {
  if(send.disabled)return;
  const user=await requireAccount('Sign in to make an offer.');
  if(!user || dialog.open)return;
  populateOffer(user);
  if(receipts.get(owner)?.delivered)receipts.delete(owner);
  showReceipt();
  if(!form.hidden){
    if(id!=null)for(const input of choices.querySelectorAll('input'))input.checked=String(id)===input.value;
    error.hidden=true;
  }
  dialog.showModal();
}

$('#offer').onclick=()=>startOffer();
function showDetails(item) {
  const area=$('#resource-info');
  $('#resource-title').textContent=offeringName(item.id);
  const summary=make('div');
  progress(summary,item);
  const actions=make('div','of-row offer-actions');
  const all=make('button','of-btn','All contributions');
  all.onclick=()=>{
    details.close();
    const mobile=$('[data-mobile=contributions]');
    (mobile.getClientRects().length?mobile:$('[data-resource=contributions]')).click();
  };
  actions.append(all);
  if(!closed(item)){
    const offer=make('button','of-btn primary right','Make an offer');
    offer.prepend(icon('plus'));
    offer.onclick=()=>{details.close();startOffer(item.id)};
    actions.append(offer);
  }
  area.replaceChildren(make('p','',item.reason),summary,make('h3','','Contributors'),contributionList(item.id),actions);
  details.showModal();
}

function resourceIcon(name) {
  if(/gpu|compute/i.test(name))return 'chip';
  if(/coding|code/i.test(name))return 'fileCode';
  if(/laptop/i.test(name))return 'laptop';
  if(/review/i.test(name))return 'review';
  if(/dataset/i.test(name))return 'table';
  return 'gift';
}

function showOfferings(rows) {
  const key=JSON.stringify(rows);
  if(key===snapshot||send.disabled)return;
  const selected=new Set(new FormData(form).getAll('offering'));
  const focused=document.activeElement;
  const items=[],options=[];
  offeringNames.clear();
  for(const item of rows){
    const {id,name,reason}=item, label=name.replace(/^Demo\s*·\s*/i,'');
    offeringNames.set(Number(id),label);
    const row=make('button','request');
    row.setAttribute('aria-haspopup','dialog');
    row.setAttribute('aria-label',label+' · '+item.status+' · Contributors');
    const title=make('span','request-name of-row'), arrow=icon('right');
    arrow.classList.add('right','go');
    title.append(icon(resourceIcon(label)),make('span','',label),arrow);
    row.append(title,make('span','request-copy',reason));
    progress(row,item);
    row.onclick=()=>showDetails(item);
    items.push(row);
    if(closed(item))continue;
    const choice=make('label','choice of-row'), input=make('input');
    input.type='checkbox';input.name='offering';input.value=String(id);
    input.checked=selected.has(input.value);
    input.dataset.request=name;
    choice.append(input,label);
    options.push(choice);
  }
  body.replaceChildren(...(items.length?items:[make('p','empty','No resource requests yet.')]));
  choices.replaceChildren($('legend',choices),...options,$('#offer-other'));
  if(focused.name==='offering'){
    const input=[...choices.querySelectorAll('input')].find(el=>el.value===focused.value);
    (input||$('#offer-other input')).focus({preventScroll:true});
  }
  snapshot=key;
}

export async function loadOfferings() {
  try{
    const {value}=await request('/offerings',{cache:'no-store'});
    showOfferings(value);
    showIssue(body,'');
  }catch{
    if(!snapshot)body.replaceChildren();
    showIssue(body,'Can’t refresh offerings. Retrying…');
  }
}

function showReceipt() {
  const receipt = receipts.get(owner);
  form.hidden = !!receipt;
  confirmation.hidden = !receipt;
  if (!receipt) return;
  $('h3', confirmation).textContent = receipt.delivered
    ? 'Offer saved and sent as a message to the maintainer’s inbox.'
    : 'Offer saved.';
  const note = $('p', confirmation);
  note.textContent = receipt.status === 503
    ? 'Offer was not sent to the maintainer’s inbox due to an issue, but it’s saved and will still be seen.'
    : 'Couldn’t confirm the message reached the maintainer’s inbox due to an issue. Your offer is saved and will still be seen — check your inbox before retrying.';
  note.hidden = retry.hidden = receipt.delivered;
}

// Once /offers succeeds, a retry must only send the inbox message.
async function deliverOffer(user, text) {
  retry.disabled = another.disabled = true;
  retry.textContent = 'Sending…';
  try {
    if (owner !== user) return;
    await sendToMaintainer(recipient, text);
    receipts.set(user, {delivered:true});
  } catch (problem) {
    receipts.set(user, {delivered:false, text, status:problem.status});
    if (owner === user) sessionExpired(problem);
  } finally {
    retry.textContent = 'Retry inbox delivery';
    retry.disabled = another.disabled = false;
  }
  showReceipt();
  $('h3', confirmation).focus();
}

retry.onclick = () => deliverOffer(owner, receipts.get(owner).text);
$('#offer-inbox').onclick = () => {dialog.close();openInbox(true)};
form.oninput = () => { error.hidden = true; };
form.onsubmit = async event => {
  event.preventDefault();
  if (send.disabled) return;
  const selected = [...choices.querySelectorAll(':checked')].map(input => input.dataset.request || input.labels[0].textContent.trim());
  const user = owner, text = message.value.trim();
  if (!user) return;
  if (!selected.length || !text) {
    error.textContent = !selected.length ? 'Select at least one offering.' : 'Enter a message.';
    error.hidden = false;
    (!selected.length ? $('input', choices) : message).focus();
    return;
  }
  error.hidden = true;
  send.disabled = choices.disabled = message.disabled = true;
  send.textContent = 'Sending…';
  const items = selected.join(', ');
  try {
    await request('/offers', {
      method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({request:items, message:text}),
    });
    if (owner !== user) return;
    form.reset();
    drafts.delete(user);
    await deliverOffer(user, 'Offer · ' + items + '\n\n' + text);
  } catch (problem) {
    if (owner !== user || sessionExpired(problem)) return;
    error.textContent = problem.message || 'Could not confirm the offer.';
    error.hidden = false;
  } finally {
    send.disabled = choices.disabled = message.disabled = false;
    send.textContent = 'Send offer';
  }
};
another.onclick = () => {
  receipts.delete(owner);
  showReceipt();
  $('input', choices).focus();
};
