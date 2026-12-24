import {$, make, request, copyButton, icon, showIssue} from './ui.js';

const list=$('#activity-rows'), detail=$('#detail'), search=$('#term');
const names={agent:'Agent', system:'System', onefold:'System', handler:'Handler', maintainer:'Maintainer'};
const filters={handler:'handoffs', maintainer:'convo'};
let filter='all', limit=50, serial=0, snapshot, loaded=[], more=false;
const chronological=()=>filter in filters;
const nearBottom=()=>list.scrollHeight-list.scrollTop-list.clientHeight<50;

function decodeOutput(text) {
  // The agent logs stdout and stderr as the Python representation of bytes.
  // Decode the common escapes as text, without evaluating any logged input.
  const bytes = text.match(/^b(['"])([\s\S]*)\1$/);
  if (!bytes) return text;
  const chars = bytes[2].replace(/\\(x[0-9a-f]{2}|[nrt'"\\])/gi, (_, key) =>
    key.length === 3 ? String.fromCharCode(parseInt(key.slice(1),16)) :
    ({n:'\n',r:'\r',t:'\t'}[key] ?? key));
  return new TextDecoder().decode(Uint8Array.from(chars,c=>c.charCodeAt(0)));
}


function message(row) {
  const {content}=row;
  if(row.source!=='activity')return {summary:content, readable:content};
  if(row.role==='agent'){
    let event;
    try { event=JSON.parse(content); } catch { /* Preserve non-JSON records. */ }
    const readable=event?.command || event?.task || event?.message || event?.text;
    return {summary:content,readable:typeof readable==='string'?readable:content};
  }
  const output=content.match(/^returncode:(-?\d+)\nstdout:([\s\S]*)/);
  if(output){
    const lines=output[2].split('\nstderr:').map(decodeOutput).filter(Boolean);
    const summary=lines.join('\n').trim()||'No output';
    return {summary,readable:'Exit code '+output[1]+'\n\n'+summary};
  }
  return {summary:content==='[]'?'No rows returned.':content,readable:content};
}

function openEntry(row,readable) {
  $('#detail-title').textContent=row.name+' #'+row.id;
  $('.event-meta',detail).textContent=new Date(row.created_at).toLocaleString();
  const toggle=$('#raw'), pre=$('#event-text');
  function display(raw) {
    pre.textContent=raw?row.content:readable;
    toggle.textContent=raw?'Preview':'Raw';
    toggle.onclick=()=>display(!raw);
    pre.scrollTop=0;
  }
  toggle.hidden=readable===row.content;
  display(row.role==='agent'&&row.source==='activity');
  detail.showModal();
}
copyButton($('#copy'),()=>$('#event-text').textContent);

function entry(row) {
  const chat=row.source!=='activity', {summary,readable}=message(row);
  const element=make('article',chat?'entry chat-event':'entry');
  element.dataset.key=row.source+'-'+row.id;
  const button=make('button','entry-open');
  button.setAttribute('aria-haspopup','dialog');
  button.onclick=()=>openEntry(row,readable);
  const head=make('span','meta-line'), date=new Date(row.created_at);
  const today=date.toDateString()===new Date().toDateString();
  const day=today?'':date.toLocaleDateString('en-GB',{day:'numeric',month:'short'})+' · ';
  const time=make('time','',day+date.toLocaleTimeString('en-GB'));
  time.dateTime=row.created_at;
  time.title=date.toLocaleString();
  head.append(make('span','author',row.name),time);
  button.append(head,make('span',chat?'message':'message snippet',summary));
  const copy=make('button','icon-btn');
  copy.title='Copy message';
  copy.setAttribute('aria-label','Copy message from '+row.name+' #'+row.id);
  copy.append(icon('copy'));
  copyButton(copy,()=>row.content);
  element.append(button,copy);
  return element;
}

function render(reset=false) {
  const chat=chronological(), stick=chat&&(reset||nearBottom());
  const anchor=!reset && [...list.querySelectorAll('.entry')].find(el=>el.getBoundingClientRect().bottom>list.getBoundingClientRect().top);
  const top=anchor && anchor.getBoundingClientRect().top;
  const focused=document.activeElement.closest('.entry')?.dataset.key;
  const focusSelector=document.activeElement.matches('.icon-btn')?'.icon-btn':'.entry-open';
  const query=search.value.trim().toLowerCase();
  let rows=loaded.filter(r=>!query||[r.name,r.content,r.id].join(' ').toLowerCase().includes(query));
  if(filter==='all'){
    // Each agent handoff/response is also stored in the corresponding conversation.
    const actions=rows.filter(r=>r.role==='agent'&&r.source==='activity').map(r=>{
      try{return {action:JSON.parse(r.content),time:Date.parse(r.created_at)}}catch{return null}
    }).filter(Boolean);
    rows=rows.filter(r=>r.source==='activity'||r.role!=='agent'||!actions.some(({action,time})=>
      action?.type===(r.source==='handoffs'?'handoff':'respond')&&
      (action.message||action.task)===r.content&&Math.abs(Date.parse(r.created_at)-time)<15000));
  }
  const nodes=rows.map(entry);
  if(!nodes.length)nodes.push(make('p','empty',query?'No matching activity.':'No messages yet.'));
  if(more){
    const earlier=make('button','more','Load earlier messages');
    earlier.onclick=()=>{limit+=50;earlier.disabled=true;loadActivity().finally(()=>{earlier.disabled=false})};
    if(chat)nodes.unshift(earlier);else nodes.push(earlier);
  }
  list.replaceChildren(...nodes);
  if(stick)list.scrollTop=list.scrollHeight;
  else if(reset)list.scrollTop=0;
  else if(anchor){
    const next=nodes.find(node=>node.dataset.key===anchor.dataset.key);
    if(next)list.scrollTop+=next.getBoundingClientRect().top-top;
  }
  if(focused)nodes.find(node=>node.dataset.key===focused)?.querySelector(focusSelector)?.focus({preventScroll:true});
}

// The API matches authors case-sensitively. Keep old and new system records together.
export async function loadActivity() {
  const current=++serial;
  const pageSize=filter==='system'?limit*2:limit;
  const sources=chronological()?[[filters[filter]]]:filter==='all'?[['activity'],['handoffs'],['convo']]:
    filter==='agent'?[['activity','agent']]:[['activity']];
  const results=await Promise.allSettled(sources.map(async ([source,author])=>{
    const params=new URLSearchParams({limit:pageSize});
    if(author)params.set('author',author);
    const {value}=await request('/'+source+'?'+params,{cache:'no-store'});
    return value.map(row=>{
      const role=row.author.trim().toLowerCase();
      return {...row,role,name:names[role]||row.author,source};
    });
  }));
  if(current!==serial)return;
  const ok=results.filter(r=>r.status==='fulfilled').map(r=>r.value);
  if(ok.length){
    const order=chronological()?1:-1;
    const data=ok.flat().filter(row=>filter!=='system'||row.role==='onefold'||row.role==='system')
      .sort((a,b)=>order*(Date.parse(a.created_at)-Date.parse(b.created_at)||a.id-b.id));
    more=ok.some(rows=>rows.length===pageSize);
    const key=JSON.stringify([filter,more,data]);
    if(snapshot!==key){
      loaded=data;
      render(snapshot===undefined);
      snapshot=key;
    }
  }else if(snapshot===undefined)list.replaceChildren();
  showIssue(list,ok.length===results.length?'':'Some activity could not be loaded. Retrying…');
}

for(const button of document.querySelectorAll('[data-filter]')){
  button.onclick=()=>{
    if(filter===button.dataset.filter)return;
    filter=button.dataset.filter;
    for(const b of document.querySelectorAll('[data-filter]'))b.setAttribute('aria-pressed',b===button);
    limit=50;snapshot=undefined;loaded=[];more=false;
    list.replaceChildren(make('p','empty','Loading…'));
    loadActivity();
  };
}
search.oninput=()=>{
  $('#clear-search').hidden=!search.value;
  $('.quick-search kbd').hidden=!!search.value;
  render(true);
};
$('#clear-search').onclick=()=>{search.value='';search.oninput();search.focus()};
export function followChat(){
  if(chronological())list.scrollTop=list.scrollHeight;
}
