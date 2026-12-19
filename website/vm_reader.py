"""Sent over SSH in memory, run in isolated Python. Only stdout leaves the VM."""
import base64
import json
import os
import stat
import sys

TEXT_LIMIT = 2 * 1024 * 1024
MEDIA_LIMIT = 12 * 1024 * 1024
MEDIA = {b"\x89PNG\r\n\x1a\n": "image/png", b"\xff\xd8\xff": "image/jpeg",
         b"GIF87a": "image/gif", b"GIF89a": "image/gif", b"%PDF-": "application/pdf"}
MAX_FILES = 500
EXCLUDED = {"__pycache__", "node_modules", "venv", "id_rsa", "id_ed25519", "credentials.json"}
FOLDER = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW


def visible(name):
    return (name and not name.startswith(".") and "/" not in name
            and name not in EXCLUDED and name.isprintable()
            and not name.lower().endswith((".pem", ".key", ".p12", ".env", ".pfx")))


def listing(directory, prefix="", depth=0):
    for name in sorted(os.listdir(directory), key=str.casefold):
        if not visible(name):
            continue
        try:
            info = os.stat(name, dir_fd=directory, follow_symlinks=False)
            if stat.S_ISDIR(info.st_mode) and depth < 12:
                child = os.open(name, FOLDER, dir_fd=directory)
                try:
                    yield from listing(child, prefix + name + "/", depth + 1)
                finally:
                    os.close(child)
            elif stat.S_ISREG(info.st_mode):
                yield {"path": prefix + name, "size": info.st_size, "updated": info.st_mtime}
        except OSError:
            continue


def read(directory, path):
    # Resolve each path component relative to an open directory. Never follow links.
    parts = path.split("/")
    if len(parts) > 13 or not all(map(visible, parts)):
        raise FileNotFoundError
    for part in parts[:-1]:
        directory = os.open(part, FOLDER, dir_fd=directory)
    fd = os.open(parts[-1], os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)
    info = os.fstat(fd)
    if not stat.S_ISREG(info.st_mode):
        raise FileNotFoundError
    with os.fdopen(fd, "rb") as stream:
        head = stream.read(16)
        media = next((mime for magic, mime in MEDIA.items() if head.startswith(magic)), None)
        if head.startswith(b"RIFF") and head[8:12] == b"WEBP":
            media = "image/webp"
        limit = MEDIA_LIMIT if media else TEXT_LIMIT
        raw = head + stream.read(limit + 1 - len(head))
    if len(raw) > limit:
        return {"error": f"This file exceeds the {limit // 1024**2} MB preview limit."}
    if media:
        return {"media": media, "data": base64.b64encode(raw).decode("ascii")}
    if b"\0" in raw:
        return {"error": "No preview is available for this file type."}
    return {"path": path, "updated": info.st_mtime, "text": raw.decode("utf-8", "replace")}


def main():
    try:
        root = os.open(os.path.expanduser("~/mub"), FOLDER)
    except OSError:
        return {"error": "Project folder unavailable."}
    path = json.load(sys.stdin)
    if path is None:
        files = []
        for item in listing(root):
            if len(files) == MAX_FILES:
                return {"files": files, "more": True}
            files.append(item)
        return {"files": files, "more": False}
    try:
        return read(root, path)
    except (OSError, ValueError):
        return {"error": "File unavailable."}


if __name__ == "__main__":
    print(json.dumps(main()))
