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
BG, PANEL, LINE = "#0e1116", "#161b22", "#2b333e"
TEXT, MUTED = "#e7edf4", "#9caabc"
MINT, BLUE, GOLD, RED = "#6ce1bc", "#93baff", "#efbf7c", "#ff928d"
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

    def walk(parent_id, depth):
        for row in children.get(parent_id, ()):
            if row[0] in seen:
                continue
            seen.add(row[0])
            ordered.append((*row[:5], depth))
            walk(row[0], depth + 1)

    walk(None, 0)
    for row in rows:
        if row[0] not in seen:
            walk(row[0], 0)
    return ordered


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
    return cache, (list(cache.values()), discussions, handoffs)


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

        message = value if action == "save" else None
        deadline = time.monotonic() + REFRESH
        try:
            if db is None:
                db = psycopg.connect(os.environ["DATABASE_URL"], autocommit=True,
                                     connect_timeout=5, options="-c statement_timeout=8000")
            if message:
                row = db.execute(
                    "INSERT INTO activity (author, content) VALUES ('maintainer', %s) RETURNING id",
                    (message,),
                ).fetchone()
                events.put(("saved", row[0]))
                message = None
            cache, feeds = read_feeds(db, cache)
            events.put(("feeds", feeds))
        except Exception as exc:
            if db:
                db.close()
            db = None
            events.put(("error", (bool(message), str(exc).splitlines()[0])))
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
    def __init__(self, parent, row, column, title, color):
        frame, self.count = panel(parent, row, column, title, color)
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
                          ("user", TEXT), ("task", GOLD)]:
            box.tag_configure(name, foreground=ink, font=(FONT, -14, "bold"))
        box.tag_configure("meta", foreground=MUTED, font=(MONO, -12))
        box.tag_configure("body", spacing1=4, spacing3=13)
        box.tag_configure("code", font=(MONO, -14))
        box.tag_configure("empty", foreground=MUTED, spacing1=8)
        for depth in range(6):
            box.tag_configure(str(depth), lmargin1=18 * depth, lmargin2=18 * depth)

    def update(self, rows):
        if rows == self.rows:
            return
        box = self.box
        activity = self.title == "Activity"
        follow = activity and (not self.rows or box.dlineinfo("end-1c") is not None)
        top = box.index("@0,0")
        self.rows = rows
        self.count.config(text="Latest 200" if activity and len(rows) == 200 else str(len(rows)))
        box.config(state="normal")
        box.delete("1.0", "end")
        if not rows:
            box.insert("end", f"No {self.title.lower()} yet", "empty")
        for key, stamp, *fields in rows:
            indent = "0"
            when = stamp.astimezone().strftime("%d %b  %H:%M:%S")
            meta = f"   #{key}   {when}"
            if self.title == "Handoffs":
                name, tag, body, meta = f"Request #{key}", "task", fields[0], f"   {when}"
            else:
                name, body = fields[:2]
                tag = name if name in ("onefold", "agent", "maintainer") else "user"
                if not activity:
                    indent = str(min(5, fields[3]))
                    meta = f"   #{key}   {when[:-3]}   ♥ {fields[2]}"
            box.insert("end", name, (indent, tag))
            box.insert("end", meta + "\n", (indent, "meta"))
            tags = (indent, "body")
            if activity and tag in ("agent", "onefold"):
                tags += ("code",)
            box.insert("end", body + "\n", tags)
        box.config(state="disabled")
        if follow:
            box.yview_moveto(1.0)
        else:
            box.yview(top)


class Console:
    def __init__(self, root, *, agent=None):
        self.root = root
        self.agent = agent
        self.sending = False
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
        grid.rowconfigure(0, weight=4, minsize=230)
        grid.rowconfigure(1, weight=1, minsize=210)
        self.feeds = [Feed(grid, 0, 0, "Activity", MINT), Feed(grid, 0, 1, "Discussions", BLUE),
                      Feed(grid, 1, 0, "Handoffs", GOLD)]
        frame, self.note = panel(grid, 1, 1, "Query", MINT)
        self.note.config(text="maintainer")
        footer = tk.Frame(frame, bg=PANEL)
        footer.pack(side="bottom", fill="x", padx=16, pady=(0, 13))
        self.send = button(footer, "Add to activity", self.submit)
        self.send.pack(side="right")
        label(footer, "Ctrl + Enter", 13, MUTED).pack(side="right", padx=14)
        self.editor = tk.Text(frame, height=1, width=1, bg=BG, fg=TEXT, font=(FONT, -15),
                              insertbackground=MINT, selectbackground="#345576", wrap="word",
                              undo=True, bd=0, highlightthickness=1, highlightbackground=LINE,
                              highlightcolor=MINT, padx=12, pady=10, spacing2=3)
        self.editor.pack(expand=True, fill="both", padx=16, pady=13)
        self.editor.bind("<Control-Return>", self.submit)
        self.editor.focus_set()
        if self.agent is not None:
            self.show_running()
        threading.Thread(target=database, args=(self.outbox, self.events), daemon=True).start()
        threading.Thread(target=proxy_worker, args=(self.proxy_commands, self.events), daemon=True).start()
        self.poll()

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
        for view, old in zip(fresh.feeds, self.feeds):
            if old.rows is not None and view.rows is None:
                view.update(old.rows)

    def submit(self, event=None):
        message = self.editor.get("1.0", "end-1c").strip()
        if message and not self.sending:
            self.sending = True
            self.note.config(text="Saving…", fg=MUTED)
            self.editor.config(state="disabled")
            self.send.config(state="disabled")
            self.outbox.put(("save", message))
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
                self.last_sync = time.strftime("%H:%M:%S")
                self.sync.config(text=f"● Cloud  {self.last_sync}  ·  {REFRESH}s", fg=MINT)
                continue
            if kind == "error":
                writing, error = data
                self.sync.config(text="Cloud error  ·  Retrying", fg=RED)
                print(error, file=sys.stderr)
                if not writing:
                    continue
                self.note.config(text="Save failed · Check activity", fg=RED)
                messagebox.showerror("Could not confirm save", error)
            self.sending = False
            self.editor.config(state="normal")
            self.send.config(state="normal")
            if kind == "saved":
                self.editor.delete("1.0", "end")
                self.editor.edit_reset()
                self.note.config(text=f"Saved to activity  #{data}", fg=MINT)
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
