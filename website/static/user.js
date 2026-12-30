import {$, avatar, icon, make, request, toast} from './ui.js';

const profile = $('#profile'), menu = $('#accounts');
const signOut = $('#sign-out'), signOutEverywhere = $('#sign-out-everywhere');
const dialog = $('#sign-in'), title = $('#sign-in-title span'), reason = $('#sign-in-reason');
const googleStep = $('#google-step'), googleButton = $('#google-button'), retry = $('#google-retry');
const signup = $('#signup'), username = $('#username'), back = $('#change-google');
const status = $('#auth-status'), error = $('#auth-error');
const guestActions = $('#guest-actions'), signIn = $('#choose-sign-in'), signUp = $('#choose-sign-up');
export const accountChanges = new EventTarget();
let googleReady, credential, finishLogin, actionMessage, sessionRequest = 0;
const tabs = typeof BroadcastChannel === 'function' ? new BroadcastChannel('onefold-session') : null;

function closeMenu() {
  menu.hidden = true;
  profile.setAttribute('aria-expanded', 'false');
}

function renderAccount(user) {
  const identity = $('#account-identity');
  const changed = identity.textContent !== (user?.user_name || '');
  closeMenu();
  profile.hidden = !user;
  guestActions.hidden = !!user;
  for (const label of document.querySelectorAll('.current-user')) label.textContent = user?.user_name || '';
  identity.replaceChildren();
  profile.replaceChildren();
  if (user) {
    const down = icon('down');
    down.classList.add('down');
    profile.replaceChildren(avatar(user.user_name), make('span','account-label','Account'), down);
    profile.title = 'Account · ' + user.user_name;
    profile.setAttribute('aria-label', profile.title);
    identity.append(avatar(user.user_name), make('span','author',user.user_name));
  } else {
    profile.removeAttribute('aria-label');
    profile.removeAttribute('title');
  }
  if (changed) accountChanges.dispatchEvent(new Event('change'));
}

// Only the request number survives. A late response must not undo a logout.
async function checkSession() {
  const id = ++sessionRequest;
  try {
    const {value} = await request('/me', {cache:'no-store'});
    if (id !== sessionRequest) return;
    renderAccount(value);
    return value;
  } catch (problem) {
    if (id !== sessionRequest) return;
    if (problem.status !== 401) throw problem;
    renderAccount(null);
    return null;
  }
}

function loadHeader() {
  checkSession().catch(() => {});
}
loadHeader();
if (tabs) tabs.onmessage = () => { renderAccount(null); loadHeader(); };
window.addEventListener('pageshow', event => { if (event.persisted) loadHeader(); });

export async function requireAccount(message) {
  try {
    const user = await checkSession();
    if (user === null) return openAuth(false, message);
    return user;
  } catch {
    toast('Couldn’t check your session. Please try again.');
    return null;
  }
}

function openAuth(create = false, message = '') {
  if (dialog.open) return null;
  sessionRequest++;
  actionMessage = message;
  dialog.showModal();
  chooseMode(create);
  return new Promise(resolve => { finishLogin = resolve; });
}

dialog.addEventListener('close', () => {
  credential = null;
  signup.reset();
  finishLogin?.(null);
  finishLogin = null;
});

function chooseMode(create) {
  signIn.setAttribute('aria-pressed', !create);
  signUp.setAttribute('aria-pressed', create);
  reason.textContent = create ? 'Continue with Google, then choose a public username.' : actionMessage;
  reason.hidden = !reason.textContent;
  showGoogle();
}
$('#open-sign-in').onclick = () => openAuth();
$('#open-sign-up').onclick = () => openAuth(true);
signIn.onclick = () => chooseMode(false);
signUp.onclick = () => chooseMode(true);

export function sessionExpired(problem, interactive = true) {
  if (problem.status !== 401) return false;
  sessionRequest++;
  renderAccount(null);
  if (interactive) openAuth(false, 'Your session expired. Sign in again to continue.');
  return true;
}

profile.onclick = () => {
  if (!menu.hidden) return closeMenu();
  profile.setAttribute('aria-expanded','true');
  menu.hidden = false;
  menu.style.translate = '';
  const box = menu.getBoundingClientRect();
  menu.style.translate = Math.min(0, innerWidth - 8 - box.right) + 'px';
};
document.addEventListener('click', event => {
  if (!event.composedPath().includes(profile.parentElement)) closeMenu();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !menu.hidden) { closeMenu(); profile.focus(); }
});
window.addEventListener('resize', closeMenu);

signOut.onclick = () => logout(false);
signOutEverywhere.onclick = () => logout(true);

async function logout(everywhere) {
  profile.disabled = signOut.disabled = signOutEverywhere.disabled = true;
  try {
    await request('/logout?flag=' + everywhere, {method:'POST'});
  } catch (problem) {
    if (problem.status !== 401) {
      toast('Couldn’t log out. Please try again.');
      return;
    }
    if (everywhere) toast('Session expired. Sign in again to log out everywhere.');
  } finally {
    profile.disabled = signOut.disabled = signOutEverywhere.disabled = false;
  }
  sessionRequest++;
  renderAccount(null);
  tabs?.postMessage('changed');
  window.google?.accounts.id.disableAutoSelect?.();
  $('#open-sign-in').focus();
}

function feedback(message = '', problem = '') {
  status.textContent = message;
  status.hidden = !message;
  error.textContent = problem;
  error.hidden = !problem;
}

function busy(active) {
  dialog.setAttribute('aria-busy', String(active));
  for (const button of dialog.querySelectorAll('button,input')) button.disabled = active;
  googleButton.inert = active;
}
dialog.addEventListener('cancel', event => {
  if (dialog.getAttribute('aria-busy') === 'true') event.preventDefault();
});

function loadGoogle() {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    const timeout = setTimeout(() => script.onerror(), 15000);
    script.onerror = () => {
      clearTimeout(timeout);
      script.remove();
      reject(new Error('Google Sign-In couldn’t load. Check your connection and try again.'));
    };
    script.onload = () => {
      clearTimeout(timeout);
      try {
        const google = window.google.accounts.id;
        google.initialize({
          client_id: $('meta[name="google-client-id"]').content,
          auto_select: false,
          callback: result => {
            if (!dialog.open || googleStep.hidden || googleButton.inert) return;
            credential = result.credential;
            login();
          },
        });
        resolve(google);
      } catch {
        reject(new Error('Google Sign-In is unavailable. Please try again.'));
      }
    };
    document.head.append(script);
  });
}

async function showGoogle() {
  credential = null;
  title.textContent = 'Onefold';
  signup.hidden = retry.hidden = true;
  googleStep.hidden = false;
  googleButton.hidden = true;
  feedback('Loading Google Sign-In…');
  try {
    googleReady ||= loadGoogle();
    const google = await googleReady;
    if (!dialog.open || googleStep.hidden) return;
    googleButton.hidden = false;
    renderGoogleButton(google);
    feedback();
  } catch (problem) {
    googleReady = null;
    retry.hidden = false;
    feedback('', problem.message);
  }
}
back.onclick = retry.onclick = showGoogle;

function renderGoogleButton(google) {
  const width = Math.min(400, googleButton.clientWidth);
  googleButton.replaceChildren();
  googleButton.dataset.width = width;
  google.renderButton(googleButton, {
    type:'standard', theme:'outline', size:'large', width,
    text:signUp.getAttribute('aria-pressed') === 'true' ? 'signup_with' : 'signin_with',
  });
}
new ResizeObserver(() => {
  const width = Math.min(400, googleButton.clientWidth);
  if (width && width !== Number(googleButton.dataset.width) && googleButton.childElementCount) {
    renderGoogleButton(window.google.accounts.id);
  }
}).observe(googleButton);

function preview() {
  feedback();
  $('#username-preview').replaceChildren(avatar(username.value.trim() || 'Onefold'));
}
username.oninput = preview;
signup.onsubmit = event => {
  event.preventDefault();
  const name = username.value.trim();
  if (name) login(name);
  else { feedback('', 'Enter a username.'); username.focus(); }
};

async function login(name) {
  busy(true);
  feedback(name ? 'Checking username…' : 'Signing in…');
  const query = name ? '?' + new URLSearchParams({user_name:name}) : '';
  try {
    if (name) {
      await request('/usernamecheck' + query, {cache:'no-store'});
      feedback('Creating account…');
    }
    const {value} = await request('/login' + query, {
      method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({credential}),
    });
    if (value.response === 'signup') {
      title.textContent = 'Choose a username';
      googleStep.hidden = true;
      signup.hidden = false;
      preview();
      return;
    }
    credential = null;
    const user = await checkSession().catch(() => null);
    if (!user) {
      await showGoogle();
      feedback('', 'Couldn’t confirm your session. Allow cookies and try again.');
      return;
    }
    tabs?.postMessage('changed');
    dialog.close();
    finishLogin?.(user);
  } catch (problem) {
    if (problem.status === 401) await showGoogle();
    feedback('', problem.status === 401 ? 'Please sign in with Google again.' : problem.message);
  } finally {
    busy(false);
    if (!signup.hidden && dialog.open) username.focus();
  }
}
