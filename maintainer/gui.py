"""Onefold maintainer console. Run with .venv/bin/python maintainer/gui.py."""

import json
import os
from pathlib import Path
import queue
import runpy
import signal
import subprocess
import sys
import threading
import time
import tkinter as tk
from tkinter import messagebox, ttk

import psycopg
from dotenv import load_dotenv

if __package__:
    from .main import sync_onefold
else:
    from main import sync_onefold


ROOT = Path(__file__).resolve().parents[1]
AGENT = ROOT / "agent" / "agent.py"
HUB = ROOT.parent / "workspace" / "tools" / "server-hub" / "hub.py"
REFRESH = 5
MAINTAINER = "Maintainer"
BG, PANEL, LINE = "#0e1116", "#161b22", "#2b333e"
TEXT, MUTED = "#e7edf4", "#9caabc"
MINT, BLUE, GOLD, RED = "#6ce1bc", "#93baff", "#efbf7c", "#ff928d"
LILAC = "#c5afff"
FONT, MONO = "Inter", "JetBrains Mono"


def proxy_worker(commands, events):
    """Check the shared CLIProxy service independently of cloud polling."""
    env = os.environ.copy()
    env.pop("DATABASE_URL", None)
    command = [sys.executable, "-B", str(HUB)]
    action = "status"
    while action:
        state, error = None, None
        try:
            if action != "status":
                result = subprocess.run(
                    [*command, action, "cli-proxy-api"], cwd=HUB.parent, env=env,
                    capture_output=True, text=True, timeout=60,
                )
                if result.returncode:
                    error = result.stderr.strip() or "Server-hub could not change CLIProxy."
            result = subprocess.run(
                [*command, "status", "cli-proxy-api", "--json"], cwd=HUB.parent, env=env,
                capture_output=True, text=True, timeout=5,
            )
            state = json.loads(result.stdout)["status"]
        except (OSError, subprocess.TimeoutExpired, ValueError, KeyError) as exc:
            error = error or f"Could not check CLIProxy via server-hub.\n{exc}"
        events.put(("proxy", (action, state, error)))
        try:
            action = commands.get(timeout=REFRESH)
        except queue.Empty:
            action = "status"


def order_discussions(rows):
    """Flatten parent_id threads depth-first so replies stay nested under their parent."""
    by_id = {row[0]: row for row in rows}
    children = {}
    for row in rows:
        parent_id = row[5]
        key = parent_id if parent_id in by_id else None
        children.setdefault(key, []).append(row)
    ordered, seen = [], set()

    def walk(parent_id, depth, root_id=None):
        replies = children.get(parent_id, ())
        for row in reversed(replies) if parent_id is None else replies:
            if row[0] in seen:
                continue
            seen.add(row[0])
            root = root_id or row[0]
            ordered.append((*row[:5], depth, root))
            walk(row[0], depth + 1, root)

    walk(None, 0)
    for row in rows:
        if row[0] not in seen:
            walk(row[0], 0)
    return ordered


def inbox_threads(rows):
    """One conversation per visitor, independent of their offers."""
    threads = {}
    for key, stamp, sender, recipient, message in rows:
        peer = recipient if sender == MAINTAINER else sender
        threads.setdefault(peer, []).append((key, stamp, sender, message))
    return threads


def read_feeds(db, cache):
    # Reuse unchanged log entries. A command's output can be very large.
    versions = db.execute(
        "SELECT id, xmin::text FROM activity ORDER BY id DESC LIMIT 200"
    ).fetchall()
    missing = [key[0] for key in versions if key not in cache]
    if missing:
        for row in db.execute(
            "SELECT id, xmin::text, created_at, author, content FROM activity WHERE id = ANY(%s)",
            (missing,),
        ):
            cache[row[:2]] = (row[0], *row[2:])
    cache = {key: cache[key] for key in reversed(versions) if key in cache}
    discussions = order_discussions(db.execute(
        "SELECT id, created_at, user_name, message, likes, parent_id "
        "FROM discussions ORDER BY id"
    ).fetchall())
    handoffs = db.execute(
        "SELECT id, created_at, content FROM handoff ORDER BY id DESC"
    ).fetchall()

    def optional(query, args=()):
        try:
            return db.execute(query, args).fetchall()
        except (psycopg.errors.UndefinedTable, psycopg.errors.UndefinedColumn):
            # Older local databases can still serve the other feeds.
            return None

    offerings = optional("SELECT id, created_at, name, reason, status FROM offerings ORDER BY id DESC")
    offers = optional("SELECT id, created_at, user_name, request, message FROM offers ORDER BY id DESC")
    inbox = optional(
        "SELECT id, created_at, from_user, to_user, message FROM inbox "
        "WHERE %s IN (from_user, to_user) ORDER BY id", (MAINTAINER,),
    )
    return cache, (list(cache.values()), discussions, handoffs, offerings, offers, inbox)


def write_message(db, action, value):
    if action == "save":
        result = db.execute(
            "INSERT INTO activity (author, content) VALUES ('maintainer', %s) RETURNING id",
            (value,),
        )
    elif action == "discussion":
        parent, text = value
        result = db.execute(
            "INSERT INTO discussions (parent_id, user_name, message) "
            "SELECT %s, %s, %s WHERE %s::bigint IS NULL OR EXISTS "
            "(SELECT 1 FROM discussions WHERE id = %s) RETURNING id",
            (parent, MAINTAINER, text, parent, parent),
        )
    elif action == "like":
        result = db.execute(
            "UPDATE discussions SET likes = likes + 1 WHERE id = %s RETURNING id", (value,)
        )
    elif action == "inbox":
        peer, text = value
        if not peer.strip() or peer.casefold() == MAINTAINER.casefold():
            raise ValueError("Choose a visitor to message.")
        result = db.execute(
            "INSERT INTO inbox (from_user, to_user, message) VALUES (%s, %s, %s) RETURNING id",
            (MAINTAINER, peer, text),
        )
    else:
        raise ValueError("Unknown action")
    row = result.fetchone()
    if row is None:
        raise ValueError("This conversation is no longer available.")
    return row[0]


def database(outbox, events):
    """One connection, owned by this worker. Only the main thread touches Tk."""
    db, cache, deadline = None, {}, 0
    while True:
        try:
            action, value = outbox.get(timeout=max(0, deadline - time.monotonic()))
        except queue.Empty:
            action, value = "refresh", None
        if action == "close":
            if db is not None:
                db.close()
            return

        writing = action != "refresh"
        deadline = time.monotonic() + REFRESH
        try:
            if db is None:
                db = psycopg.connect(os.environ["DATABASE_URL"], autocommit=True,
                                     connect_timeout=5, options="-c statement_timeout=8000")
            if writing:
                key = write_message(db, action, value)
                events.put(("saved", (action, key)))
                writing = False
            cache, feeds = read_feeds(db, cache)
            events.put(("feeds", feeds))
        except Exception as exc:
            if db:
                db.close()
            db = None
            events.put(("error", (action if writing else None, str(exc).splitlines()[0])))
            deadline = time.monotonic() + REFRESH


def label(parent, text, size=14, color=TEXT, bold=False, **kw):
    return tk.Label(parent, text=text, fg=color, bg=parent["bg"], padx=0, pady=0,
                    font=(FONT, -size, "bold" if bold else "normal"), **kw)


def button(parent, text, command):
    return tk.Button(parent, text=text, command=command, cursor="hand2", relief="flat",
                     bd=0, highlightthickness=0, padx=17, pady=9, bg=MINT, fg=BG,
                     activebackground="#9ef4d7", activeforeground=BG, disabledforeground=LINE,
                     font=(FONT, -14, "bold"))


def secondary_button(parent, text, command):
    control = button(parent, text, command)
    control.config(bg=LINE, fg=TEXT, activebackground="#3a4656",
                   activeforeground=TEXT, disabledforeground=MUTED, padx=13)
    return control


def header_button(count, text, command):
    control = secondary_button(count.master, text, command)
    control.config(font=(FONT, -13, "bold"), padx=9, pady=3)
    control.pack(side="right", before=count, padx=(10, 0))
    return control


def message_editor(frame, command):
    editor = tk.Text(frame, height=1, width=1, bg=BG, fg=TEXT, font=(FONT, -15),
                     insertbackground=MINT, selectbackground="#345576", wrap="word",
                     undo=True, bd=0, highlightthickness=1, highlightbackground=LINE,
                     highlightcolor=MINT, padx=12, pady=10, spacing2=3)
    editor.bind("<Control-Return>", command)
    return editor


def panel(parent, row, column, title, color):
    frame = tk.Frame(parent, bg=PANEL, highlightthickness=1, highlightbackground=LINE,
                     highlightcolor=LINE)
    frame.grid(row=row, column=column, sticky="nsew", padx=6, pady=6)
    head = tk.Frame(frame, bg=PANEL)
    head.pack(fill="x", padx=18, pady=13)
    tk.Frame(head, bg=color, width=3, height=16).pack(side="left", padx=(0, 10))
    label(head, title, 16, bold=True).pack(side="left")
    count = label(head, "", 13, MUTED)
    count.pack(side="right")
    tk.Frame(frame, bg=LINE, height=1).pack(fill="x")
    return frame, count


class Feed:
    def __init__(self, parent, row, column, title, color, on_action=None):
        heading = "Maintainer" if title == "Offers" else title
        frame, self.count = panel(parent, row, column, heading, color)
        self.frame, self.threads = frame, {}
        self.title, self.rows = title, None
        bar = ttk.Scrollbar(frame, orient="vertical")
        box = self.box = tk.Text(
            frame, bg=PANEL, fg=TEXT, font=(FONT, -15), wrap="word", cursor="xterm",
            padx=18, pady=10, bd=0, highlightthickness=0, width=1, height=1,
            state="disabled", selectbackground="#345576", exportselection=False,
            yscrollcommand=bar.set, spacing2=3,
        )
        bar.configure(command=box.yview)
        bar.pack(side="right", fill="y")
        box.pack(expand=True, fill="both")
        for name, ink in [("agent", MINT), ("onefold", BLUE), ("maintainer", GOLD),
                          ("user", TEXT), ("task", GOLD), ("offering", LILAC)]:
            box.tag_configure(name, foreground=ink, font=(FONT, -14, "bold"))
        box.tag_configure("meta", foreground=MUTED, font=(MONO, -12))
        box.tag_configure("body", spacing1=4, spacing3=13)
        box.tag_configure("code", font=(MONO, -14))
        box.tag_configure("empty", foreground=MUTED, spacing1=8)
        if on_action:
            box.tag_configure("action", foreground=BLUE, font=(FONT, -13, "bold"))
            box.tag_bind("action", "<Enter>", lambda e: box.config(cursor="hand2"))
            box.tag_bind("action", "<Leave>", lambda e: box.config(cursor="xterm"))

            def click(event):
                for tag in box.tag_names(f"@{event.x},{event.y}"):
                    if tag.startswith("link:"):
                        _, command, key = tag.split(":")
                        on_action(command, int(key))
                        return "break"

            box.tag_bind("action", "<Button-1>", click)
        for depth in range(6):
            box.tag_configure(str(depth), lmargin1=18 * depth, lmargin2=18 * depth)

    def update(self, rows):
        if rows is not None and rows == self.rows:
            return
        box = self.box
        activity = self.title == "Activity"
        follow = (activity or self.title == "Messages") and (
            not self.rows or box.dlineinfo("end-1c") is not None)
        top = box.index("@0,0")
        self.rows = rows
        box.config(state="normal")
        box.delete("1.0", "end")
        for mark in box.mark_names():
            if mark.startswith("row:"):
                box.mark_unset(mark)
        if rows is None:
            self.threads.clear()
            self.count.config(text="Unavailable")
            box.insert("end", f"Check the {self.title.lower()} table against setup.sql.", "empty")
            box.config(state="disabled")
            return
        if self.title == "Inbox":
            self.threads = inbox_threads(rows)
            rows = sorted([(*messages[-1], peer) for peer, messages in self.threads.items()],
                          reverse=True)
        count = str(len(rows))
        if self.title == "Offers":
            count += " offer" if len(rows) == 1 else " offers"
        self.count.config(text="Latest 200" if activity and len(rows) == 200 else count)
        if not rows:
            what = "conversations" if self.title == "Inbox" else self.title.lower()
            box.insert("end", f"No {what} yet", "empty")
        for key, stamp, *fields in rows:
            indent = "0"
            when = stamp.astimezone().strftime("%d %b  %H:%M:%S")
            meta = f"   #{key}   {when}"
            if self.title == "Handoffs":
                name, tag, body, meta = f"Request #{key}", "task", fields[0], f"   {when}"
            elif self.title == "Offerings":
                name, body, status = fields
                tag, meta = "offering", f"   {status}   ·   #{key}   {when[:-3]}"
            elif self.title == "Offers":
                name, request, body = fields
                tag, meta = "user", f"   {when[:-3]}"
            elif self.title == "Inbox":
                sender, message, name = fields
                tag, meta = "user", f"   {when[:-3]}"
                preview = " ".join(message.split())
                if len(preview) > 110:
                    preview = preview[:109] + "…"
                body = ("You · " if sender == MAINTAINER else "") + preview
            else:
                name, body = fields[:2]
                tag = name.lower() if name.lower() in ("onefold", "agent", "maintainer") else "user"
                if self.title == "Discussions":
                    indent = str(min(5, fields[3]))
                    meta = f"   #{key}   {when[:-3]}"
                elif self.title == "Messages":
                    meta = f"   {when}"
            if self.title == "Discussions":
                box.mark_set(f"row:{key}", "end-1c")
                box.mark_gravity(f"row:{key}", "left")
            box.insert("end", name, (indent, tag))
            box.insert("end", meta, (indent, "meta"))
            if self.title == "Discussions":
                box.insert("end", f"    ♥ {fields[2]}", (indent, "action", f"link:like:{key}"))
                box.insert("end", "    Reply", (indent, "action", f"link:reply:{key}"))
            elif self.title == "Offers":
                box.insert("end", "    Message", ("action", f"link:offer:{key}"))
                box.insert("end", "\n" + request, "offering")
            elif self.title == "Inbox":
                box.insert("end", "    Reply", ("action", f"link:inbox:{key}"))
            box.insert("end", "\n", (indent, "meta"))
            tags = (indent, "body")
            if activity and tag in ("agent", "onefold"):
                tags += ("code",)
            box.insert("end", body + "\n", tags)
        box.config(state="disabled")
        if follow:
            box.yview_moveto(1.0)
        else:
            box.yview(top)


class Conversation:
    """The editor belongs to one public thread or one inbox conversation."""

    def __init__(self, console, *, post=None, peer=None):
        self.console, self.peer = console, peer
        self.thread_id = post[-1] if post else None
        self.parent_id = post[0] if post else None
        self.available = True
        self.reveal = self.parent_id
        win = self.win = tk.Toplevel(console.root, bg=BG)
        win.transient(console.root)
        win.title("Onefold · " + ("Inbox" if peer else "Public discussion"))
        win.protocol("WM_DELETE_WINDOW", self.close)
        win.bind("<Escape>", self.close)
        title = f"Conversation with {peer}" if peer else (
            "Public discussion" if post else "New public thread")
        label(win, title, 18, bold=True, anchor="w", wraplength=560).pack(
            fill="x", padx=18, pady=(16, 6))
        self.history = None
        if peer or post:
            area = tk.Frame(win, bg=BG)
            area.pack(expand=True, fill="both", padx=8)
            area.columnconfigure(0, weight=1)
            area.rowconfigure(0, weight=1)
            self.history = Feed(area, 0, 0, "Messages" if peer else "Discussions",
                                MINT if peer else BLUE, self.act)
        self.target = label(win, "", 14, MUTED, anchor="w")
        self.target.pack(fill="x", padx=18, pady=(8, 0))
        self.editor = message_editor(win, self.submit)
        self.editor.config(height=4 if self.history else 6)
        self.editor.pack(fill="both", expand=not self.history, padx=16, pady=10)
        footer = tk.Frame(win, bg=BG)
        footer.pack(fill="x", padx=16, pady=(0, 16))
        self.note = label(footer, "Ctrl + Enter", 13, MUTED)
        self.note.pack(side="left")
        self.send = button(footer, "Send message" if peer else (
            "Post reply" if post else "Post thread"), self.submit)
        self.send.pack(side="right")
        secondary_button(footer, "Close", self.close).pack(side="right", padx=10)
        self.editor.insert("1.0", console.drafts.get(self.draft_key, ""))
        self.update()
        w = min(680, win.winfo_screenwidth() - 40)
        h = min(690 if self.history else 325, win.winfo_screenheight() - 90)
        root = console.root
        x = max(0, min(root.winfo_rootx() + (root.winfo_width()-w)//2, win.winfo_screenwidth()-w))
        y = max(0, min(root.winfo_rooty() + (root.winfo_height()-h)//2, win.winfo_screenheight()-h-50))
        win.geometry(f"{w}x{h}+{x}+{y}")
        win.minsize(460, 380 if self.history else 280)
        win.grab_set()
        self.editor.focus_set()

    @property
    def draft_key(self):
        return ("inbox", self.peer) if self.peer else ("discussion", self.parent_id)

    def act(self, command, key):
        if self.console.sending:
            return
        if command == "like":
            self.console.like(key)
        elif command == "reply" and key != self.parent_id:
            self.console.drafts[self.draft_key] = self.editor.get("1.0", "end-1c")
            self.parent_id = key
            self.editor.delete("1.0", "end")
            self.editor.insert("1.0", self.console.drafts.get(self.draft_key, ""))
            self.editor.edit_reset()
            self.note.config(text="Ctrl + Enter", fg=MUTED)
            self.update()
            self.editor.focus_set()

    def update(self):
        if self.peer:
            self.available = self.console.inbox.rows is not None
            self.history.update(self.console.inbox.threads.get(self.peer, []))
            self.target.config(text=f"Maintainer → {self.peer}")
        elif self.thread_id:
            rows = [r for r in self.console.discussions.rows if r[-1] == self.thread_id]
            self.history.update(rows)
            post = next((r for r in rows if r[0] == self.parent_id), None)
            self.available = post is not None
            if post:
                self.target.config(text=f"Replying as Maintainer to {post[2]}  ·  #{post[0]}")
            if self.reveal and any(r[0] == self.reveal for r in rows):
                self.history.box.see(f"row:{self.reveal}")
                self.reveal = None
        else:
            self.target.config(text="Posting as Maintainer")
        if not self.available:
            self.target.config(text="This conversation is no longer available.")
        self.send.config(state="normal" if self.available and not self.console.sending else "disabled")

    def submit(self, event=None):
        text = self.editor.get("1.0", "end-1c").strip()
        if self.console.sending or not self.available:
            return "break"
        if not text or len(text) > 4000:
            self.note.config(text="Enter 1–4,000 characters.", fg=RED)
            return "break"
        self.editor.config(state="disabled")
        self.send.config(state="disabled")
        self.note.config(text="Sending…", fg=MUTED)
        if self.peer:
            self.console.write("inbox", (self.peer, text))
        else:
            self.console.write("discussion", (self.parent_id, text))
        return "break"

    def finish(self, key):
        self.editor.config(state="normal")
        self.send.config(state="normal" if self.available else "disabled")
        if key is None:
            self.note.config(text="Check before retrying", fg=RED)
            return
        self.editor.delete("1.0", "end")
        self.editor.edit_reset()
        self.console.drafts.pop(self.draft_key, None)
        if self.history is None:
            self.close()
            return
        self.note.config(text="Sent" if self.peer else "Posted", fg=MINT)
        if self.peer:
            self.history.box.yview_moveto(1)
        else:
            self.reveal = key
        self.editor.focus_set()

    def close(self, event=None):
        if self.console.sending:
            return
        self.console.drafts[self.draft_key] = self.editor.get("1.0", "end-1c")
        self.console.dialog = None
        self.win.destroy()


class Console:
    def __init__(self, root, *, agent=None):
        self.root = root
        self.agent = agent
        self.sending = False
        self.dialog = None
        self.drafts = {}
        self.liked = set()
        self.show_post = None
        self.syncing_vm = False
        self.proxy_state = self.proxy_error = None
        self.proxy_busy = False
        self.proxy_commands = queue.Queue()
        self.last_sync = ""
        self.outbox, self.events = queue.Queue(), queue.Queue()
        root.title("Onefold · Maintainer")
        root.configure(bg=BG)
        if not hasattr(root, "console"):
            root.geometry(f"{min(1440, root.winfo_screenwidth()-60)}x{min(900, root.winfo_screenheight()-110)}")
            root.protocol("WM_DELETE_WINDOW", lambda: root.console.close())
        root.console = self
        root.minsize(860, 540)
        style = ttk.Style(root)
        style.theme_use("clam")
        style.configure("Recipient.TCombobox", fieldbackground=BG, background=LINE,
                        foreground=TEXT, arrowcolor=MINT, insertcolor=TEXT,
                        bordercolor=LINE, lightcolor=LINE, darkcolor=LINE, padding=5)
        style.map("Recipient.TCombobox", bordercolor=[("focus", MINT)])
        root.option_add("*TCombobox*Listbox.background", PANEL)
        root.option_add("*TCombobox*Listbox.foreground", TEXT)
        root.option_add("*TCombobox*Listbox.selectBackground", LINE)
        root.option_add("*TCombobox*Listbox.selectForeground", MINT)
        style.configure("Vertical.TScrollbar", background="#3a4656", troughcolor=PANEL,
                        bordercolor=PANEL, lightcolor=PANEL, darkcolor=PANEL,
                        borderwidth=0, arrowsize=10, gripcount=0, relief="flat")
        style.layout("Vertical.TScrollbar", [("Vertical.Scrollbar.trough", {
            "sticky": "ns", "children": [("Vertical.Scrollbar.thumb", {"expand": 1, "sticky": "nsew"})]
        })])
        style.map("Vertical.TScrollbar", background=[("disabled", PANEL), ("active", "#54657b")])

        header = tk.Frame(root, bg=BG)
        header.pack(fill="x", padx=20, pady=(17, 10))
        header.columnconfigure(0, weight=1)
        brand = tk.Frame(header, bg=BG)
        brand.grid(row=0, column=0, sticky="ew")
        head = tk.Frame(header, bg=BG)
        head.grid(row=0, column=1, sticky="ew")
        logo = tk.Canvas(brand, width=30, height=30, bg=BG, highlightthickness=0)
        logo.pack(side="left", padx=(0, 10))
        logo.create_polygon(1, 7, 15, 1, 29, 7, 15, 13, fill=MINT)
        logo.create_polygon(1, 7, 15, 13, 15, 29, 1, 23, fill="#36957f")
        logo.create_polygon(15, 13, 29, 7, 29, 15, 15, 21, fill="#59c5a8")
        label(brand, "Onefold", 21, bold=True).pack(side="left")
        label(brand, "Maintainer", 16, MUTED).pack(side="left", padx=10)
        self.proxy_button = secondary_button(brand, "CLIProxy …", self.toggle_proxy)
        self.proxy_button.config(state="disabled")
        self.proxy_button.pack(side="right", padx=(8, 14))
        self.restart_button = secondary_button(brand, "Restart GUI", self.restart_gui)
        self.restart_button.pack(side="right")

        def fit_header(event):
            compact = event.width < 1210
            brand.grid_configure(columnspan=2 if compact else 1, pady=(0, 8 if compact else 0))
            head.grid_configure(row=int(compact), column=int(not compact),
                                columnspan=2 if compact else 1)
            self.proxy_button.pack_configure(padx=(8, 0 if compact else 14))

        header.bind("<Configure>", fit_header)
        self.run = button(head, "▶   Run Agent", self.toggle_agent)
        self.run.pack(side="right")
        self.status = label(head, "Agent idle", color=MUTED, wraplength=104)
        self.status.pack(side="right", padx=12)
        self.git_button = secondary_button(head, "Sync Git to VM", self.confirm_sync)
        self.git_button.pack(side="right")
        self.sync = label(head, "Connecting…", color=MUTED)
        self.sync.pack(side="right", padx=(0, 12))

        grid = tk.Frame(root, bg=BG)
        grid.pack(expand=True, fill="both", padx=13, pady=(0, 13))
        grid.columnconfigure(0, weight=55, uniform="col")
        grid.columnconfigure(1, weight=45, uniform="col")
        grid.rowconfigure(0, weight=4, minsize=200)
        grid.rowconfigure(1, weight=1, minsize=210)
        lower = tk.Frame(grid, bg=BG)
        lower.grid(row=1, column=0, columnspan=2, sticky="nsew")
        lower.rowconfigure(0, weight=1)
        for column, weight in enumerate((19, 22, 25, 34)):
            lower.columnconfigure(column, weight=weight, uniform="lower")
        self.discussions = Feed(grid, 0, 1, "Discussions", BLUE, self.open_message)
        header_button(self.discussions.count, "+ New thread", self.open_message)
        self.inbox = Feed(lower, 0, 2, "Inbox", BLUE, self.open_message)
        header_button(self.inbox.count, "+ New", self.new_message)
        self.offers = Feed(lower, 0, 3, "Offers", MINT, self.open_message)
        self.feeds = [Feed(grid, 0, 0, "Activity", MINT), self.discussions,
                      Feed(lower, 0, 0, "Handoffs", GOLD), Feed(lower, 0, 1, "Offerings", LILAC),
                      self.offers, self.inbox]
        frame, self.note = panel(lower, 0, 3, "Query", MINT)
        self.query_panel = frame
        header_button(self.offers.count, "Query", lambda: self.switch_query(True))
        self.back_to_offers = header_button(self.note, "Offers", lambda: self.switch_query(False))
        self.note.config(text=MAINTAINER)
        footer = tk.Frame(frame, bg=PANEL)
        footer.pack(side="bottom", fill="x", padx=16, pady=(0, 13))
        self.send = button(footer, "Add to activity", self.submit)
        self.send.pack(side="right")
        label(footer, "Ctrl + Enter", 13, MUTED).pack(side="right", padx=8)
        self.editor = message_editor(frame, self.submit)
        self.editor.pack(expand=True, fill="both", padx=16, pady=13)
        self.switch_query(False)
        if self.agent is not None:
            self.show_running()
        threading.Thread(target=database, args=(self.outbox, self.events), daemon=True).start()
        threading.Thread(target=proxy_worker, args=(self.proxy_commands, self.events), daemon=True).start()
        self.poll()

    def switch_query(self, show):
        self.query_open = show
        if show:
            self.offers.frame.grid_remove()
            self.query_panel.grid()
            self.editor.focus_set()
        else:
            self.query_panel.grid_remove()
            self.offers.frame.grid()
            self.offers.box.focus_set()

    def new_message(self):
        if self.sending or self.dialog:
            return
        win = tk.Toplevel(self.root, bg=PANEL)
        win.title("Onefold · New message")
        win.transient(self.root)
        label(win, "Message a visitor", 17, bold=True).pack(anchor="w", padx=18, pady=(17, 12))
        names = set(self.inbox.threads)
        names.update(row[2] for row in self.offers.rows or ())
        names.update(row[2] for row in self.discussions.rows or ()
                     if row[2].casefold() not in {"maintainer", "onefold", "agent"})
        recipient = ttk.Combobox(win, style="Recipient.TCombobox",
                                 values=sorted(names, key=str.casefold), width=34,
                                 font=(FONT, -15))
        recipient.pack(fill="x", padx=18, pady=4, ipady=4)
        hint = label(win, "Choose or type a display name.", 13, MUTED)
        hint.pack(anchor="w", padx=18, pady=5)

        def start(event=None):
            name = recipient.get().strip()
            if not name or name.casefold() == MAINTAINER.casefold():
                hint.config(text="Choose a visitor to message.", fg=RED)
                return
            win.destroy()
            self.open_inbox(name)

        button(win, "Open conversation", start).pack(anchor="e", padx=18, pady=(6, 16))
        win.bind("<Return>", start)
        win.bind("<Escape>", lambda e: win.destroy())
        win.update_idletasks()
        x = self.root.winfo_rootx() + (self.root.winfo_width()-win.winfo_reqwidth())//2
        y = self.root.winfo_rooty() + (self.root.winfo_height()-win.winfo_reqheight())//2
        win.geometry(f"+{max(x, 0)}+{max(y, 0)}")
        win.grab_set()
        recipient.focus_set()

    def open_inbox(self, peer):
        if not peer.strip() or peer.casefold() == MAINTAINER.casefold():
            messagebox.showerror("Inbox", "Choose a visitor to message.", parent=self.root)
            return
        self.dialog = Conversation(self, peer=peer)

    def open_message(self, action="new", key=None):
        if self.sending or self.dialog:
            return
        if action == "like":
            self.like(key)
        elif action == "offer":
            offer = next((row for row in self.offers.rows if row[0] == key), None)
            if offer:
                self.open_inbox(offer[2])
        elif action == "inbox":
            for peer, messages in self.inbox.threads.items():
                if messages[-1][0] == key:
                    self.open_inbox(peer)
                    break
        elif action == "reply":
            post = next((r for r in self.discussions.rows if r[0] == key), None)
            if post:
                self.dialog = Conversation(self, post=post)
        elif action == "new":
            self.dialog = Conversation(self)

    def like(self, key):
        if key not in self.liked and not self.sending:
            self.write("like", key)

    def write(self, action, value):
        self.sending = True
        self.outbox.put((action, value))

    def toggle_proxy(self):
        if self.proxy_busy:
            return
        if self.proxy_state not in ("ON", "OFF"):
            messagebox.showerror("CLIProxy", self.proxy_error or "Service status unavailable.",
                                 parent=self.root)
            return
        stopping = self.proxy_state == "ON"
        if stopping and not messagebox.askyesno(
            "Stop CLIProxy?", "Stop the shared CLIProxy service?",
            detail="This can interrupt Onefold and other apps using the proxy.",
            default="no", parent=self.root,
        ):
            return
        self.proxy_busy = True
        self.proxy_button.config(text="Stopping…" if stopping else "Starting…", state="disabled")
        self.proxy_commands.put("stop" if stopping else "start")

    def restart_gui(self):
        if self.busy():
            return
        # Load the new code before tearing down the controls. The agent process
        # stays attached to the same Python process and the same Tk window.
        try:
            name = f"{__package__}.gui" if __package__ else "gui"
            console = runpy.run_path(str(Path(__file__).resolve()), run_name=name)["Console"]
            load_dotenv(ROOT / ".env", override=True)
        except Exception as exc:
            messagebox.showerror("Could not reload gui.py", str(exc), parent=self.root)
            return
        draft = self.editor.get("1.0", "end-1c")
        self.stop_workers()
        for child in self.root.winfo_children():
            child.destroy()
        fresh = console(self.root, agent=self.agent)
        fresh.editor.insert("1.0", draft)
        fresh.drafts, fresh.liked = self.drafts, self.liked
        fresh.switch_query(self.query_open)
        for view, old in zip(fresh.feeds, self.feeds):
            if view.title == old.title and old.rows is not None and view.rows is None:
                view.update(old.rows)

    def submit(self, event=None):
        message = self.editor.get("1.0", "end-1c").strip()
        if message and not self.sending:
            self.note.config(text="Saving…", fg=MUTED)
            self.editor.config(state="disabled")
            self.send.config(state="disabled")
            self.write("save", message)
        return "break"

    def confirm_sync(self):
        if self.syncing_vm or not messagebox.askyesno(
            "Sync Git to VM",
            "Replace ~/onefold on the VM with GitHub’s main branch?",
            detail="This discards local edits and removes untracked and ignored files "
                   "in that VM folder. Files in ~/mub are unaffected.",
            default="no", parent=self.root,
        ):
            return
        self.syncing_vm = True
        self.git_button.config(text="Syncing…", state="disabled")
        threading.Thread(target=self.sync_vm, daemon=True).start()

    def sync_vm(self):
        # Run the same function as option 2 without blocking the Tk event loop.
        error = None
        try:
            sync_onefold()
        except subprocess.CalledProcessError as exc:
            error = (exc.stderr or "").strip() or f"SSH exited with code {exc.returncode}."
        except psycopg.Error as exc:
            error = f"The VM synced, but the activity log could not be updated.\n\n{exc}"
        except Exception as exc:
            error = str(exc) or type(exc).__name__
        self.events.put(("vm_sync", error))

    def poll(self):
        while not self.events.empty():
            kind, data = self.events.get_nowait()
            if kind == "proxy":
                action, state, error = data
                if action == "status" and self.proxy_busy:
                    continue
                self.proxy_busy = False
                self.proxy_state, self.proxy_error = state, error
                text, color = {"ON": ("●  CLIProxy On", MINT), "OFF": ("○  CLIProxy Off", MUTED),
                               "…": ("CLIProxy …", GOLD)}.get(state, ("CLIProxy ?", GOLD))
                self.proxy_button.config(text=text, fg=color,
                                         state="disabled" if state == "…" else "normal")
                if error and action != "status":
                    messagebox.showerror("CLIProxy", error, parent=self.root)
                continue
            if kind == "vm_sync":
                self.syncing_vm = False
                self.git_button.config(text="Sync Git to VM", state="normal")
                if data:
                    messagebox.showerror("VM sync issue", data, parent=self.root)
                else:
                    self.outbox.put(("refresh", None))
                    messagebox.showinfo("Sync Git to VM", "VM synced to GitHub’s main branch.",
                                        parent=self.root)
                continue
            if kind == "feeds":
                for feed, rows in zip(self.feeds, data):
                    feed.update(rows)
                self.back_to_offers.config(text=f"Offers  {len(self.offers.rows or ())}")
                if self.dialog:
                    self.dialog.update()
                if self.show_post and any(r[0] == self.show_post for r in self.discussions.rows):
                    self.discussions.box.see(f"row:{self.show_post}")
                    self.show_post = None
                self.last_sync = time.strftime("%H:%M:%S")
                self.sync.config(text=f"● Cloud  {self.last_sync}  ·  {REFRESH}s", fg=MINT)
                continue
            if kind == "error":
                action, error = data
                self.sync.config(text="Cloud error  ·  Retrying", fg=RED)
                print(error, file=sys.stderr)
                if not action:
                    continue
                key = None
                messagebox.showerror("Could not confirm save", error,
                                     parent=self.dialog.win if self.dialog else self.root)
            else:
                action, key = data
            self.sending = False
            if action == "like":
                if key:
                    self.liked.add(key)
                if self.dialog:
                    self.dialog.update()
            elif action in ("discussion", "inbox"):
                if action == "discussion":
                    self.show_post = key
                self.dialog.finish(key)
            elif action == "save":
                self.editor.config(state="normal")
                self.send.config(state="normal")
                if key:
                    self.editor.delete("1.0", "end")
                    self.editor.edit_reset()
                    self.note.config(text=f"Saved  #{key}", fg=MINT)
                else:
                    self.note.config(text="Check activity", fg=RED)
                if self.query_open:
                    self.editor.focus_set()
        if self.agent is not None and self.agent.poll() is not None:
            code = self.agent.returncode
            self.agent = None
            self.run.config(text="▶   Run Agent", bg=MINT, state="normal")
            if code in (0, -signal.SIGTERM):
                self.status.config(text="Agent stopped" if code else "Agent finished", fg=MUTED)
            else:
                self.status.config(text=f"Agent exited ({code}) · See terminal", fg=RED)
        self.poll_timer = self.root.after(120, self.poll)

    def toggle_agent(self):
        if self.agent is not None:
            self.stop()
            return
        try:
            # Importing agent.py would run talky() inside the GUI process.
            self.agent = subprocess.Popen([sys.executable, "-u", str(AGENT)], cwd=ROOT,
                                          start_new_session=True)
        except OSError as exc:
            messagebox.showerror("Could not run agent", str(exc))
            return
        self.show_running()

    def show_running(self):
        self.status.config(text="Agent running", fg=MINT)
        self.run.config(text="■   Stop Agent", bg=RED)

    def stop(self):
        self.run.config(state="disabled")
        try:
            os.killpg(self.agent.pid, signal.SIGTERM)
        except ProcessLookupError:
            pass

    def busy(self):
        if self.syncing_vm or self.sending or self.proxy_busy:
            messagebox.showinfo("Onefold", "Wait for the current action to finish.", parent=self.root)
            return True
        return False

    def stop_workers(self):
        self.root.after_cancel(self.poll_timer)
        self.proxy_commands.put(None)
        self.outbox.put(("close", None))

    def close(self):
        if self.busy():
            return
        if self.agent is not None and self.agent.poll() is None:
            if not messagebox.askokcancel("Agent running", "Stop the agent and close Onefold?"):
                return
            if self.agent is not None:
                self.stop()
        self.stop_workers()
        self.root.destroy()


if __name__ == "__main__":
    load_dotenv(ROOT / ".env", override=True)
    window = tk.Tk()
    if not os.environ.get("DATABASE_URL"):
        window.withdraw()
        messagebox.showerror("Onefold", "Set DATABASE_URL in onefold/.env.")
        window.destroy()
    else:
        Console(window)
        window.mainloop()
