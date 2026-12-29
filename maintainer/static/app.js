const REFRESH_MS = 5000;
const $ = selector => document.querySelector(selector);

const snapshots = { convo: null, handle: null, offers: null, users: null };
const contributor = $("#contrib-user");
const saveContribution = $('#form-contrib button[type="submit"]');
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
  renderMessages(list, rows, emptyText);
  if (stick) list.scrollTop = list.scrollHeight;
}

function renderMessages(list, rows, emptyText) {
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
}

const activityDialog = $("#activity-dialog");
const activityList = $("#list-activity");
const activityRefresh = $("#refresh-activity");
let activityRequest;

async function loadActivity() {
  activityRequest?.abort();
  activityRequest = new AbortController();
  const { signal } = activityRequest;
  const count = $("#count-activity");
  count.hidden = true;
  activityRefresh.disabled = true;
  activityList.replaceChildren(el("p", "empty", "Loading activity…"));
  try {
    const rows = await fetchJson("/activity", { signal });
    if (signal.aborted) return;
    renderMessages(activityList, rows, "No activity yet");
    activityList.scrollTop = 0;
    count.textContent = rows.length;
    count.hidden = false;
  } catch (error) {
    if (!signal.aborted) {
      activityList.replaceChildren(el("p", "empty err", `Couldn’t load activity (${error.message})`));
    }
  } finally {
    if (!signal.aborted) activityRefresh.disabled = false;
  }
}

$("#open-activity").addEventListener("click", () => {
  activityDialog.showModal();
  loadActivity();
});
activityRefresh.addEventListener("click", loadActivity);
activityDialog.addEventListener("close", () => {
  if (activityDialog.open) return;
  activityRequest?.abort();
  activityList.replaceChildren();
});

const approvalsDialog = $("#approvals-dialog");
const approvalTabs = [...approvalsDialog.querySelectorAll('[role="tab"]')];
const approvalList = $("#list-approvals");
const approvalCount = $("#count-approvals");
const approvalRefresh = $("#refresh-approvals");
let approvalView;

function approvalCard(view, row) {
  const card = el("article", "entry");
  card.dataset.id = row.id;
  const head = el("div", "entry-head");
  if (view.table === "discussions") {
    head.append(el("span", `author ${authorClass(row.user_name)}`, row.user_name));
    if (row.parent_id) head.append(el("span", "reply-to", `Reply to #${row.parent_id}`));
  } else {
    head.append(el("strong", "approval-title", row.name ?? row.heading));
  }
  head.append(el("span", "meta", `#${row.id} · ${formatTime(row.created_at)}`));
  card.append(head, el("p", "entry-body", row.message ?? row.reason ?? row.summary));

  if (view.table === "offerings") {
    const fields = el("dl", "offering-fields");
    for (const label of ["Needed", "Received", "Status"]) {
      fields.append(el("dt", "", label), el("dd", "entry-body", row[label.toLowerCase()]));
    }
    card.append(fields);
  } else if (view.table === "worksnaps") {
    card.append(el("pre", "entry-body worksnap-data", row.data));
  }

  const actions = el("div", "approval-actions");
  for (const [label, flag] of [["Pass", true], ["Fail", false]]) {
    const button = el("button", flag ? "btn pass" : "btn fail", label);
    button.type = "button";
    button.addEventListener("click", event => {
      if (event.detail <= 1) decideApproval(view, row, flag);
    });
    actions.append(button);
  }
  card.append(actions);
  return card;
}

function renderApprovals(view, rows) {
  // Keep unchanged cards in place so a poll preserves focus, selection and scrolling.
  const next = new Map(rows.map(row => [row.id, row]));
  if (!view.rows?.size) approvalList.replaceChildren();
  for (const card of [...approvalList.children]) {
    if (!next.has(Number(card.dataset.id))) card.remove();
  }
  rows.forEach((row, index) => {
    const previous = view.rows?.get(row.id);
    if (!previous) {
      approvalList.insertBefore(approvalCard(view, row), approvalList.children[index] ?? null);
    } else if (JSON.stringify(previous) !== JSON.stringify(row)) {
      const card = approvalCard(view, row);
      if (view.table !== "discussions") {
        card.querySelector(".entry-head").append(el("span", "updated", "Updated"));
      }
      approvalList.children[index].replaceWith(card);
    }
  });
  view.rows = next;
  approvalCount.hidden = false;
  approvalCount.textContent = rows.length;
  if (!rows.length) approvalList.replaceChildren(el("p", "empty", `No pending ${view.table}`));
}

async function pendingRows(table, signal) {
  const rows = await fetchJson(`/approvals?tablename=${table}`, { signal });
  if (!Array.isArray(rows)) throw new Error(rows?.error || "Couldn’t load approvals");
  return rows;
}

async function loadApprovals(background = false) {
  const view = approvalView;
  if (!approvalsDialog.open || !view || view.request || view.saving) return;
  view.request = new AbortController();
  const { signal } = view.request;
  if (!background) approvalRefresh.disabled = true;
  try {
    const rows = await pendingRows(view.table, signal);
    if (signal.aborted) return;
    renderApprovals(view, rows);
    if (view.refreshFailed) setFeedback("#msg-approvals", "");
    view.refreshFailed = false;
  } catch (error) {
    if (signal.aborted) return;
    view.refreshFailed = true;
    if (!view.rows) approvalList.replaceChildren(el("p", "empty err", error.message));
    else setFeedback("#msg-approvals", `Refresh failed · ${error.message}`, "err");
  } finally {
    if (!signal.aborted) {
      view.request = null;
      approvalRefresh.disabled = false;
    }
  }
}

async function decideApproval(view, row, flag) {
  if (view !== approvalView || view.saving) return;
  view.saving = true;
  view.request?.abort();
  view.request = null;
  approvalRefresh.disabled = true;
  const buttons = approvalList.querySelectorAll("button");
  for (const button of buttons) button.disabled = true;
  setFeedback("#msg-approvals", `Saving #${row.id}…`);
  try {
    // The agent can edit offerings and worksnaps between polls.
    if (view.table !== "discussions") {
      const latest = await pendingRows(view.table);
      const current = latest.find(item => item.id === row.id);
      if (JSON.stringify(current) !== JSON.stringify(row)) {
        if (view !== approvalView) return;
        renderApprovals(view, latest);
        setFeedback("#msg-approvals", current
          ? `#${row.id} changed. Review it again.`
          : `#${row.id} is no longer pending.`, "err");
        return;
      }
    }
    const result = await fetchJson("/approval", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tablename: view.table, flag, id: row.id }),
    });
    if (view !== approvalView) return;
    const decision = flag ? "passed" : "failed";
    if (result !== null && result?.approval !== decision) {
      throw new Error(result?.error || "Unexpected approval response");
    }
    renderApprovals(view, [...view.rows.values()].filter(item => item.id !== row.id));
    if (result === null) setFeedback("#msg-approvals", `#${row.id} is no longer pending.`, "err");
    else setFeedback("#msg-approvals", `#${row.id} ${decision}`, flag ? "ok" : "err");
  } catch (error) {
    if (view === approvalView) setFeedback("#msg-approvals", `Couldn’t confirm #${row.id} · ${error.message}`, "err");
  } finally {
    view.saving = false;
    if (view === approvalView) {
      approvalRefresh.disabled = false;
      for (const button of buttons) button.disabled = false;
    }
  }
}

function selectApprovalTab(tab) {
  if (approvalView?.table === tab.dataset.table) return;
  approvalView?.request?.abort();
  approvalView = { table: tab.dataset.table, rows: null };
  for (const button of approvalTabs) {
    button.setAttribute("aria-selected", String(button === tab));
    button.tabIndex = button === tab ? 0 : -1;
  }
  tab.focus();
  approvalList.setAttribute("aria-labelledby", tab.id);
  approvalList.replaceChildren(el("p", "empty", `Loading ${approvalView.table}…`));
  approvalList.scrollTop = 0;
  approvalCount.hidden = true;
  setFeedback("#msg-approvals", "");
  loadApprovals();
}

for (const [index, tab] of approvalTabs.entries()) {
  tab.addEventListener("click", () => selectApprovalTab(tab));
  tab.addEventListener("keydown", event => {
    const last = approvalTabs.length - 1;
    const next = { ArrowLeft: index ? index - 1 : last, ArrowRight: index === last ? 0 : index + 1, Home: 0, End: last };
    if (!Object.hasOwn(next, event.key)) return;
    event.preventDefault();
    selectApprovalTab(approvalTabs[next[event.key]]);
  });
}
$("#open-approvals").addEventListener("click", () => {
  approvalsDialog.showModal();
  selectApprovalTab(approvalTabs.find(tab => tab.tabIndex === 0));
});
approvalRefresh.addEventListener("click", () => loadApprovals());
approvalsDialog.addEventListener("close", () => {
  if (approvalsDialog.open) return;
  approvalView?.request?.abort();
  approvalView = null;
  approvalList.replaceChildren();
});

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
  for (const row of rows) {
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
      if (contributor.disabled || !row.user_name) return;
      contributor.value = row.user_name;
      if (!contributor.value) {
        setFeedback("#msg-contrib", "Username unavailable. Refresh and try again.", "err");
        return;
      }
      const offering = $("#contrib-offering");
      (offering.value ? $("#contrib-content") : offering).focus();
      setFeedback("#msg-contrib", "");
    });
    fragment.append(btn);
  }
  list.replaceChildren(fragment);
}

function renderUsers(rows) {
  const names = rows?.map(row => row.user_name).filter(Boolean).sort((a, b) => a.localeCompare(b)) || [];
  const serialized = JSON.stringify(rows ? names : null);
  if (snapshots.users === serialized || $("#contrib-offering").disabled) return;
  snapshots.users = serialized;
  const selected = contributor.value;
  const placeholder = !rows ? "Can’t load users" : names.length ? "Select username" : "No users yet";
  contributor.replaceChildren(new Option(placeholder, ""), ...names.map(name => new Option(name, name)));
  if (names.includes(selected)) contributor.value = selected;
  contributor.disabled = saveContribution.disabled = !names.length;
}

function renderError(listId, key, message) {
  if (snapshots[key] !== null) return;
  $(listId).replaceChildren(el("p", "empty err", message));
}

async function refresh(background = false) {
  if (refreshing) return;
  refreshing = true;
  if (!background) $("#refresh").disabled = true;

  const [convo, handle, offers, users] = await Promise.allSettled([
    fetchJson("/convo"),
    fetchJson("/gethandle?limit=200"),
    fetchJson("/offers"),
    fetchJson("/users"),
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

  if (users.status === "rejected") failed += 1;
  renderUsers(users.value);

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
$("#form-contrib").addEventListener("input", () => setFeedback("#msg-contrib", ""));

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
  if (contributor.disabled) return;
  const contentInput = $("#contrib-content");

  const offerings_id = Number.parseInt(offeringInput.value, 10);
  const user_name = contributor.value;
  const content = contentInput.value.trim();

  if (!Number.isInteger(offerings_id) || offerings_id < 1 || !user_name || !content) {
    setFeedback("#msg-contrib", "Fill all fields", "err");
    return;
  }

  offeringInput.disabled = true;
  contributor.disabled = true;
  contentInput.disabled = true;
  saveContribution.disabled = true;
  setFeedback("#msg-contrib", "Saving…");
  try {
    await fetchJson("/contributions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ offerings_id, user_name, content }),
    });
    offeringInput.value = "";
    contributor.value = "";
    contentInput.value = "";
    setFeedback("#msg-contrib", "Saved", "ok");
  } catch (error) {
    setFeedback("#msg-contrib", error.message, "err");
  } finally {
    offeringInput.disabled = false;
    contributor.disabled = false;
    contentInput.disabled = false;
    saveContribution.disabled = false;
  }
});

$("#refresh").addEventListener("click", () => refresh());

function poll() {
  if (document.hidden) return;
  refresh(true);
  if (approvalsDialog.open) loadApprovals(true);
}

document.addEventListener("visibilitychange", poll);
poll();
setInterval(poll, REFRESH_MS);
