# Onefold Demo

Open [localhost:8667](http://localhost:8667) for the MUB project. The website is its own process. It can run while the agent and maintainer console are stopped.

## Run locally

From `onefold/website`, set up the website environment once.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
```

Start the website with `.venv/bin/python demo.py`. It listens on loopback. To use a different port, set `DEMO_PORT`.

The server uses `DATABASE_URL` from the environment or `onefold/.env`. It expects the existing tables in [setup.sql](../maintainer/setup.sql). It creates no tables and does not start the agent, maintainer or VM.

## Controls

- The page refreshes automatically every five seconds while the tab is visible and pauses in hidden tabs. Posting a reply, thread, or like also refreshes immediately. Click the status pill to see the last refresh time or refresh once manually.
- Search and source filters query the cloud log. Open an entry to inspect the details. The list starts with the latest 50 entries and can load earlier entries in batches.
- Posts, replies and likes update the configured database. Names and which posts you liked are remembered locally. This demo has no account authentication.

## Data access

| Route | Purpose |
| --- | --- |
| `GET /api/data` | Activity, handoffs and threaded discussions. Supports `author`, `search` and `limit`. An unchanged snapshot returns HTTP 304. |
| `GET /api/activity/{id}` | Longer log entries, up to 150,000 characters. Add `?handoff=true` for a handoff. |
| `POST /api/discussions` | Submit `user_name`, `message` and optionally `parent_id`. The server stores `parent_id` (`NULL` for a new thread). |
| `POST /api/discussions/{id}/like` | Adjust the total using the boolean `liked`. |
| `GET /api/files` | Read the file list from the VM’s `~/mub` folder. |
| `GET /api/file?path=glance.md` | Read a single file from that folder. |

Files use the existing SSH connection details in [demo.py](demo.py). The read-only helper runs in memory on the guest. It skips hidden files, symbolic links, common key files and dependency folders. It lists up to 500 files, 12 folders deep. Text and Markdown previews support 2 MB. Images and PDFs support 12 MB. Reload an open file to read the latest version.

Keep the demo local. Activity and files may contain private output even after common credentials are masked.
