import {$, make, request, identity, showIssue} from './ui.js';


const body=$('#contribution-rows');
let snapshot, contributions, unavailable=false;

function contribution(row, compact, offeringName) {
  const element=make('article',compact?'contributor':'gift-row');
  element.append(identity(row.user_name || 'User '+row.user_id,row.created_at),make('p','given',row.content));
  if(!compact)element.append(make('span','meta',offeringName(row.offerings_id)));
  return element;
}

function fillList(list,id) {
  if(!contributions){
    list.textContent=unavailable?'Contributions unavailable.':'Loading…';
    return;
  }
  const matching=contributions.filter(r=>Number(r.offerings_id)===id);
  list.replaceChildren(...matching.map(row=>contribution(row,true)));
  if(!matching.length)list.append(make('p','secondary','No contributions yet.'));
}
export function contributionList(id) {
  const list=make('div','contributors');
  list.dataset.offering=id;
  fillList(list,Number(id));
  return list;
}

export async function loadContributors(offeringName) {
  try{
    const {value}=await request('/contributions',{cache:'no-store'});
    const key=JSON.stringify(value.map(row=>[row,offeringName(row.offerings_id)]));
    showIssue(body,'');
    if(key===snapshot)return;
    contributions=value;
    unavailable=false;
    const items=value.map(row=>contribution(row,false,offeringName));
    body.replaceChildren(...(items.length?items:[make('p','empty','No contributions yet.')]));
    snapshot=key;
  }catch{
    unavailable=true;
    if(!snapshot)body.replaceChildren();
    showIssue(body,'Can’t refresh contributions. Retrying…');
  }
  const list=$('#resource-dialog[open] .contributors');
  if(list)fillList(list,Number(list.dataset.offering));
}
