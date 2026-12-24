import {$, make, icon, request, toast, identity, showIssue} from './ui.js';
import {accountChanges, requireAccount, sessionExpired} from './user.js';

const dialog=$('#discussion'),list=$('#discussion-rows'),composer=$('#composer'),message=$('#message');
let posts=[],byId=new Map(),childrenByParent=new Map(),roots=[],snapshot,version=0;
const expanded=new Set(),drafts=new Map(),pending=new Set();
let activeReply=null, authorId;
const isRoot = post => post.parent_id == null || !byId.has(post.parent_id);
function flattenReplies(root) {
  const result = [];
  const seen = new Set([root.id]);
  const walk = (parentId, depth) => {
    const kids = (childrenByParent.get(parentId) || [])
      .slice()
      .sort((a,b) => Date.parse(a.created_at)-Date.parse(b.created_at) || a.id-b.id);
    for (const child of kids) {
      if (seen.has(child.id)) continue;
      seen.add(child.id);
      result.push({post:child, depth});
      walk(child.id, depth + 1);
    }
  };
  walk(root.id, 1);
  return result;
}
const likeKey = post => 'onefold-like-' + post.id + '-' + post.created_at + '-' + authorId;
const remember = (key, value) => {
  try { localStorage.setItem(key, value); } catch { /* Storage disabled */ }
};
const saved = key => {
  try { return localStorage.getItem(key); } catch { return ''; }
};
const postComment = data => request('/discuss', {
  method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data),
});
const likeComment = id => request('/discussions/like?' + new URLSearchParams({target_id:id}), {
  method:'POST',
});

function applyLike(post) {
  const liked = !!authorId && saved(likeKey(post)) === '1';
  for (const button of document.querySelectorAll('[data-like="' + post.id + '"]')) {
    button.classList.toggle('liked', liked);
    button.setAttribute('aria-pressed',liked);
    button.setAttribute('aria-label',(liked ? 'Liked ' : 'Like ') + post.user_name + ' · ' + post.likes);
    button.replaceChildren(icon('heart'),String(post.likes));
    button.disabled = pending.has(post.id) || liked;
  }
}

async function like(post) {
  const user = await requireAccount('Sign in to like this post.');
  if (!user) return;
  authorId = user.id;
  const key = likeKey(post);
  if (pending.has(post.id) || saved(key) === '1') return;
  pending.add(post.id);
  applyLike(post);
  try {
    const {value} = await likeComment(post.id);
    remember(key,'1');
    post.likes = value.likes;
    loadDiscussions();
  } catch (error) {
    if (!sessionExpired(error)) toast(error.message);
  } finally {
    pending.delete(post.id);
    applyLike(post);
  }
}


function renderPost(post, root, depth, count=0) {
  const item=make('article',depth?'comment':'thread');
  item.dataset.post=post.id;
  item.style.setProperty('--level',Math.min(2,depth-1));
  const heading=identity(post.user_name,post.created_at);
  const controls=make('div','reactions of-row');
  const reply=make('button','right','Reply');
  reply.setAttribute('aria-expanded','false');
  reply.dataset.reply=post.id;
  reply.onclick=async()=>{
    const user=await requireAccount('Sign in to join the discussion.');
    if(!user)return;
    authorId=user.id;
    // Signing in or refreshing the feed may have replaced the original button.
    const current=$('[data-reply="'+post.id+'"]',list);
    if(current)respond(byId.get(post.id),root,current);
  };
  if (!depth) {
    const open=make(count?'button':'div','thread-open');
    open.append(heading,make('span','teaser',post.message));
    const replies=make('button','reply-count');
    replies.setAttribute('aria-label',count+' replies');
    replies.append(icon('message'),String(count));
    for(const button of count?[open,replies]:[replies]){
      button.setAttribute('aria-expanded',expanded.has(post.id));
      button.onclick=()=>{
        if(!count)return reply.click();
        if(expanded.has(post.id))expanded.delete(post.id);
        else expanded.add(post.id);
        if(activeReply?.root===root.id&&activeReply.id!==post.id)activeReply=null;
        render();
        const target=$('[data-post="'+post.id+'"] .'+button.className,list);
        target?.focus({preventScroll:true});
      };
    }
    item.append(open);
    controls.append(replies);
  } else {
    const body=make('p');
    const parent=byId.get(post.parent_id);
    if(depth>1&&parent)body.append(make('span','reply-name','@'+parent.user_name+' '));
    body.append(post.message);
    item.append(heading,body);
  }
  const heart=make('button','like');
  heart.dataset.like=post.id;
  heart.onclick=()=>like(post);
  controls.append(heart,reply);
  item.append(controls);
  if(activeReply?.id===post.id){
    reply.setAttribute('aria-expanded','true');
    item.append(activeReply.form);
  }
  return item;
}

function render() {
  const field=activeReply?.form.elements.message;
  const focused=field&&field===document.activeElement;
  const offset=list.scrollTop;
  const items=roots.map(root=>{
    const children=flattenReplies(root);
    const item=renderPost(root,root,0,children.length);
    if(expanded.has(root.id)){
      for(const {post,depth} of children)item.append(renderPost(post,root,depth));
    }
    return item;
  });
  list.replaceChildren(...(items.length?items:[make('p','empty','No discussions yet.')]));
  list.scrollTop=offset;
  for (const post of posts) applyLike(post);
  if(focused)field.focus({preventScroll:true});
}

function setPosts(rows) {
  posts=rows;
  byId=new Map(rows.map(post=>[post.id,post]));
  roots=rows.filter(isRoot).sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at)||b.id-a.id);
  childrenByParent=new Map();
  for(const post of rows){
    if(isRoot(post))continue;
    if(!childrenByParent.has(post.parent_id))childrenByParent.set(post.parent_id,[]);
    childrenByParent.get(post.parent_id).push(post);
  }
  if(activeReply&&!byId.has(activeReply.id))activeReply=null;
  render();
}
export async function loadDiscussions() {
  const current=++version;
  try{
    const {value}=await request('/discussions',{cache:'no-store'});
    if(current!==version)return;
    const key=JSON.stringify(value);
    if(snapshot!==key){
      setPosts(value.map(post=>({...post,user_name:post.user_name || 'User '+post.user_id})));
      snapshot=key;
    }
    showIssue(list,'');
  }catch{
    if(current!==version)return;
    if(!snapshot)list.replaceChildren();
    showIssue(list,'Can’t refresh discussions. Retrying…');
  }
}

function draftKey(id) {
  return JSON.stringify([authorId,id]);
}
function closeReply() {
  if(!activeReply)return;
  activeReply.form.previousElementSibling?.querySelector('[data-reply]')?.setAttribute('aria-expanded','false');
  activeReply.form.remove();
  activeReply=null;
}
function respond(post,root,button) {
  const same=activeReply?.id===post.id;
  closeReply();
  if(same)return;
  const form=make('form','inline-reply'), field=make('textarea'), actions=make('div','of-row');
  const cancel=make('button','cancel','Cancel'), submit=make('button','of-btn primary','Post reply');
  const error=make('p');
  error.setAttribute('role','alert');error.hidden=true;
  field.name='message';field.required=true;field.rows=2;field.maxLength=4000;
  field.placeholder='Reply to '+post.user_name+'…';
  field.setAttribute('aria-label',field.placeholder);
  const key=draftKey(post.id);
  field.value=drafts.get(key)||'';
  field.oninput=()=>{drafts.set(key,field.value);error.hidden=true};
  cancel.type='button';
  cancel.onclick=()=>{
    if(submit.disabled)return;
    drafts.delete(key);closeReply();button.focus({preventScroll:true});
  };
  actions.append(cancel,submit);form.append(field,actions,error);
  button.setAttribute('aria-expanded','true');
  button.parentElement.after(form);
  activeReply={form,id:post.id,root:root.id};
  form.onsubmit=event=>{event.preventDefault();send(form,field,error,post.id,root.id)};
  field.onkeydown=event=>{if(event.key==='Escape')cancel.click()};
  field.focus({preventScroll:true});form.scrollIntoView({block:'nearest'});
}

async function send(form,field,error,parent,root) {
  const text=field.value.trim(),owner=authorId,key=draftKey(parent);
  if(!owner||!text||field.disabled)return;
  const submit=$('button.primary',form);
  const label=submit.textContent;
  field.disabled=submit.disabled=true;submit.textContent='Posting…';error.hidden=true;
  try{
    const {value}=await postComment({message:text,parent_id:parent});
    if(owner!==authorId)return;
    version++;
    snapshot=undefined;
    drafts.delete(key);
    if(parent==null){
      field.value='';
      dialog.close();
    }else{
      expanded.add(root);
      if(activeReply?.form===form)closeReply();
    }
    setPosts([value,...posts.filter(p=>p.id!==value.id)]);
    if(!parent)list.scrollTop=0;
    else $('[data-post="'+value.id+'"]',list)?.scrollIntoView({block:'nearest'});
    loadDiscussions();
  }catch(problem){
    if(owner!==authorId||sessionExpired(problem))return;
    error.textContent=problem.message;
    error.hidden=false;
    if(!form.isConnected)toast(problem.message);
  }finally{
    field.disabled=submit.disabled=false;submit.textContent=label;
  }
}

accountChanges.addEventListener('change',()=>{
  authorId=undefined;
  closeReply();
  dialog.close();
  message.value='';
  if(snapshot!==undefined)render();
});
$('#new-thread').onclick=async()=>{
  const user=await requireAccount('Sign in to start a discussion.');
  if(!user)return;
  authorId=user.id;
  message.value=drafts.get(draftKey(null))||'';
  $('#form-error').hidden=true;
  dialog.showModal();message.focus();
};
message.oninput=()=>{drafts.set(draftKey(null),message.value);$('#form-error').hidden=true};
composer.onsubmit=event=>{event.preventDefault();send(composer,message,$('#form-error'),null,null)};
document.addEventListener('keydown',event=>{
  if(event.key==='Enter'&&(event.ctrlKey||event.metaKey)&&event.target.matches('.inline-reply textarea,#message')){
    event.preventDefault();event.target.form.requestSubmit();
  }
});
