import {$, copyButton, icon} from './ui.js';
import {loadWorksnaps} from './worksnaps.js';
import {loadDiscussions} from './discussions.js';
import {loadOfferings,offeringName} from './offerings.js';
import {loadContributors} from './contributors.js';
import {loadFiles} from './files.js';
import {allWorksnapsText,downloadProject} from './export.js';

const frame=$('.frame'), expand=$('#expand');
const views={mobile:'worksnaps',resource:'offerings',community:'discussions'};
const resources=['offerings','contributions'], community=['discussions','files'];
function focusWorksnaps(value) {
  frame.classList.toggle('focused',value);
  expand.setAttribute('aria-pressed',value);
  expand.setAttribute('aria-label',expand.title=value?'Restore columns':'Expand worksnaps');
  expand.replaceChildren(icon(value?'collapse':'expand'));
}
export function selectView(name) {
  if(!['worksnaps',...resources,...community].includes(name))return;
  if(resources.includes(name))views.resource=name;
  if(community.includes(name))views.community=name;
  views.mobile=name;
  focusWorksnaps(false);
  for(const key of Object.keys(views)){
    for(const button of document.querySelectorAll('[data-'+key+']')){
      button.setAttribute('aria-pressed',button.dataset[key]===views[key]);
    }
  }
  $('#offering-rows').hidden=views.resource!=='offerings';
  $('#contribution-rows').hidden=views.resource!=='contributions';
  $('#discussion-rows').hidden=$('.new-thread').hidden=views.community!=='discussions';
  $('#file-rows').hidden=$('.find-file').hidden=views.community!=='files';
  $('.worksnaps').classList.toggle('front',name==='worksnaps');
  $('.resources').classList.toggle('front',resources.includes(name));
  $('.community').classList.toggle('front',community.includes(name));
}
for(const b of document.querySelectorAll('[data-mobile],[data-resource],[data-community]')){
  b.onclick=()=>selectView(b.dataset.mobile||b.dataset.resource||b.dataset.community);
}
$('#project').onclick=()=>$('#project-dialog').showModal();
$('#pdf-info').onclick=()=>$('#pdf-dialog').showModal();
$('#download-all').onclick=downloadProject;
copyButton($('#copy-all'),allWorksnapsText);
expand.onclick=()=>focusWorksnaps(!frame.classList.contains('focused'));
document.addEventListener('keydown',event=>{
  if($('dialog[open]'))return;
  if(event.key==='Escape'){
    if(event.target===$('#term')&&event.target.value)$('#clear-search').click();
    else if(frame.classList.contains('focused'))focusWorksnaps(false);
  }
  if(event.key==='/'&&!event.altKey&&!event.metaKey&&!event.ctrlKey&&!event.target.matches('input,textarea')){
    event.preventDefault();
    if(!$('#term').getClientRects().length)selectView('worksnaps');
    $('#term').focus();
  }
});
function followLink(){
  const name=location.hash.slice(1);
  selectView(name==='contributors'?'contributions':name);
}
window.addEventListener('hashchange',followLink);
followLink();

// Refresh independent panels separately, without overlapping requests on a slow connection.
function watch(refresh, interval=5000) {
  let timer, busy=false;
  async function tick(){
    clearTimeout(timer);
    if(document.hidden||busy)return;
    busy=true;
    try{await refresh()}catch(error){console.error(error)}
    finally{
      busy=false;
      if(!document.hidden)timer=setTimeout(tick,interval);
    }
  }
  document.addEventListener('visibilitychange',tick);
  tick();
}
watch(loadWorksnaps);
watch(loadDiscussions);
watch(async()=>{await loadOfferings();await loadContributors(offeringName)});
watch(loadFiles,30000);
