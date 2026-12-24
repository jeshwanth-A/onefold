import {$} from "./ui.js";
import {openInbox} from "./inbox.js";

for (const dialog of document.querySelectorAll('dialog')) {
  for (const close of dialog.querySelectorAll('.close')) close.onclick=()=>dialog.close();
  dialog.addEventListener('click',event=>{
    if(event.target!==dialog||dialog.getAttribute("aria-busy")==="true")return;
    const rect=dialog.getBoundingClientRect();
    if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)dialog.close();
  });
}
$('#about').onclick=()=>$('#about-dialog').showModal();
for(const button of document.querySelectorAll('[data-member]')){
  button.onclick=()=>$('#member-dialog').showModal();
}
$('#member-inbox').onclick=()=>{
  $('#member-dialog').close();
  openInbox();
};

if (document.documentElement.dataset.page==='mub') {
  import('./mub.js').catch(error=>{
    console.error(error);
    for(const el of document.querySelectorAll('.sheet .empty')) el.textContent='Unable to load MUB. Reload the page to retry.';
  });
}
