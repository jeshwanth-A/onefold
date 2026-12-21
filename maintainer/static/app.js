const REFRESH_MS = 5000;
const $ = selector => document.querySelector(selector);

const snapshots = { convo: null, handle: null, offers: null };
let refreshing = false;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function formatTime(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(undefined, {
    day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false,
  });
}

function isNearBottom(container) {
  return container.scrollHeight - container.scrollTop - container.clientHeight < 48;
}

function authorClass(author) {
  const key = (author || "").trim().toLowerCase();
  if (key === "maintainer") return "maintainer";
  if (key === "handler") return "handler";
  if (key === "agent" || key === "onefold") return "agent";
  return "user";
}

function setFeedback(id, text, kind = "") {
  const node = $(id);
  node.textContent = text;
  node.className = kind ? `feedback ${kind}` : "feedback";
}

function setSync(state, label) {
  const node = $("#sync-status");
  node.dataset.state = state;
  $("#sync-label").textContent = label;
}

async function fetchJson(url, options) {
  const response = await fetch(url, { cache: "no-store", ...options });
  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    try {
      const data = await response.json();
      if (typeof data?.detail === "string") detail = data.detail;
      else if (Array.isArray(data?.detail) && data.detail[0]?.msg) detail = data.detail[0].msg;
    } catch { /* Keep status code when body is not JSON. */ }
    throw new Error(detail);
  }
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

function renderMessageFeed(listId, countId, key, rows, emptyText) {
  const serialized = JSON.stringify(rows);
  if (snapshots[key] === serialized) return;
  const first = snapshots[key] === null;
  snapshots[key] = serialized;

  const list = $(listId);
  const stick = first || isNearBottom(list);
  $(countId).textContent = rows.length;

  if (!rows.length) {
    list.replaceChildren(el("p", "empty", emptyText));
    return;
  }

  const fragment = document.createDocumentFragment();
  for (const row of rows) {
    const card = el("article", "entry");
    const head = el("div", "entry-head");
    const author = row.author || "unknown";
    head.append(
      el("span", `author ${authorClass(author)}`, author),
      el("span", "meta", `#${row.id} · ${formatTime(row.created_at)}`),
    );
    card.append(head, el("p", "entry-body", row.content || ""));
    fragment.append(card);
  }
  list.replaceChildren(fragment);
  if (stick) list.scrollTop = list.scrollHeight;
}

function renderOffers(rows) {
  const serialized = JSON.stringify(rows);
  if (snapshots.offers === serialized) return;
  snapshots.offers = serialized;

  const list = $("#list-offers");
  $("#count-offers").textContent = rows.length;
  if (!rows.length) {
    list.replaceChildren(el("p", "empty", "No offers yet"));
    return;
  }

  const fragment = document.createDocumentFragment();
  for (const row of [...rows].reverse()) {
    const btn = el("button", "entry offer-btn");
    btn.type = "button";
    btn.title = "Fill user in Contributions";
    const head = el("div", "entry-head");
    head.append(
      el("span", "author user", row.user_name || "unknown"),
      el("span", "meta", `#${row.id} · ${formatTime(row.created_at)}`),
    );
    btn.append(head);
    if (row.request) btn.append(el("span", "offer-request", row.request));
    btn.append(el("p", "entry-body", row.message || ""));
    btn.addEventListener("click", () => {
      $("#contrib-user").value = row.user_name || "";
      const offering = $("#contrib-offering");
      (offering.value ? $("#contrib-content") : offering).focus();
      setFeedback("#msg-contrib", `Selected ${row.user_name || "user"}`);
    });
    fragment.append(btn);
  }
  list.replaceChildren(fragment);
}

function renderError(listId, key, message) {
  if (snapshots[key] !== null) return;
  $(listId).replaceChildren(el("p", "empty err", message));
}

async function refresh() {
  if (refreshing) return;
  refreshing = true;
  $("#refresh").disabled = true;

  const [convo, handle, offers] = await Promise.allSettled([
    fetchJson("/convo"),
    fetchJson("/gethandle?limit=200"),
    fetchJson("/offers"),
  ]);

  let failed = 0;
  if (convo.status === "fulfilled") {
    renderMessageFeed("#list-convo", "#count-convo", "convo", convo.value || [], "No messages yet");
  } else {
    failed += 1;
    renderError("#list-convo", "convo", convo.reason.message);
  }

  if (handle.status === "fulfilled") {
    const rows = [...(handle.value || [])].reverse();
    renderMessageFeed("#list-handle", "#count-handle", "handle", rows, "No handoffs yet");
  } else {
    failed += 1;
    renderError("#list-handle", "handle", handle.reason.message);
  }

  if (offers.status === "fulfilled") {
    renderOffers(offers.value || []);
  } else {
    failed += 1;
    renderError("#list-offers", "offers", offers.reason.message);
  }

  const stamp = new Date().toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
  if (failed) setSync("error", `Error · ${stamp}`);
  else setSync("live", stamp);

  refreshing = false;
  $("#refresh").disabled = false;
}

function bindCtrlEnter(inputId, formId) {
  $(inputId).addEventListener("keydown", event => {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      $(formId).requestSubmit();
    }
  });
}

function bindQueryComposer({ formId, inputId, msgId, url, param }) {
  const form = $(formId);
  const input = $(inputId);
  const button = form.querySelector('button[type="submit"]');

  form.addEventListener("submit", async event => {
    event.preventDefault();
    const value = input.value.trim();
    if (!value) {
      setFeedback(msgId, "Enter a message", "err");
      input.focus();
      return;
    }
    input.disabled = true;
    button.disabled = true;
    setFeedback(msgId, "Sending…");
    try {
      const saved = await fetchJson(`${url}?${new URLSearchParams({ [param]: value })}`, {
        method: "POST",
      });
      input.value = "";
      setFeedback(msgId, saved?.id ? `Sent #${saved.id}` : "Sent", "ok");
      await refresh();
    } catch (error) {
      setFeedback(msgId, error.message, "err");
    } finally {
      input.disabled = false;
      button.disabled = false;
      input.focus();
    }
  });
}

bindCtrlEnter("#input-convo", "#form-convo");
bindCtrlEnter("#input-handle", "#form-handle");
bindCtrlEnter("#contrib-content", "#form-contrib");

bindQueryComposer({
  formId: "#form-convo",
  inputId: "#input-convo",
  msgId: "#msg-convo",
  url: "/query",
  param: "query",
});

bindQueryComposer({
  formId: "#form-handle",
  inputId: "#input-handle",
  msgId: "#msg-handle",
  url: "/posthandle",
  param: "content",
});

$("#form-contrib").addEventListener("submit", async event => {
  event.preventDefault();
  const offeringInput = $("#contrib-offering");
  const userInput = $("#contrib-user");
  const contentInput = $("#contrib-content");
  const button = event.currentTarget.querySelector('button[type="submit"]');

  const offerings_id = Number.parseInt(offeringInput.value, 10);
  const user_name = userInput.value.trim();
  const content = contentInput.value.trim();

  if (!Number.isInteger(offerings_id) || offerings_id < 1 || !user_name || !content) {
    setFeedback("#msg-contrib", "Fill all fields", "err");
    return;
  }

  offeringInput.disabled = true;
  userInput.disabled = true;
  contentInput.disabled = true;
  button.disabled = true;
  setFeedback("#msg-contrib", "Saving…");
  try {
    await fetchJson("/contributions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ offerings_id, user_name, content }),
    });
    offeringInput.value = "";
    userInput.value = "";
    contentInput.value = "";
    setFeedback("#msg-contrib", "Saved", "ok");
  } catch (error) {
    setFeedback("#msg-contrib", error.message, "err");
  } finally {
    offeringInput.disabled = false;
    userInput.disabled = false;
    contentInput.disabled = false;
    button.disabled = false;
  }
});

$("#refresh").addEventListener("click", refresh);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) refresh();
});

refresh();
setInterval(() => {
  if (!document.hidden) refresh();
}, REFRESH_MS);
