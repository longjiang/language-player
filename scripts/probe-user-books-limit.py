"""
Seed a shelf to the free limit and check /books/init refuses the next item.

Runs in its own file so the shell probe cannot be swallowed by a heredoc.
Seeds direct SQL rows (a probe must not upload four real books) and removes
them again, whatever happens.
Prints one line: "LIMIT <status> <code> <count> <limit>".
"""

import base64
import json
import os
import sys
import urllib.error
import urllib.request

import psycopg2

api, token, l2 = sys.argv[1:4]
KIND = "ebook"
SEED = ["%064x" % (0xB00C0000 + n) for n in range(3)]
NEXT = "%064x" % 0xB00C00FF


def load_env(path):
    env = {}
    for line in open(path, encoding="utf-8"):
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        env[key.strip()] = value.strip().strip('"').strip("'")
    return env


def call(path, method="GET", body=None):
    req = urllib.request.Request(
        api + path,
        method=method,
        data=json.dumps(body).encode() if body is not None else None,
        headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=120) as res:
            return res.status, json.loads(res.read() or b"{}")
    except urllib.error.HTTPError as exc:
        return exc.code, json.loads(exc.read() or b"{}")


sub = json.loads(base64.urlsafe_b64decode(token.split(".")[1] + "=="))["sub"]
here = os.path.dirname(os.path.abspath(__file__))
env = load_env(os.path.join(here, "..", "zerotohero-python-server", ".env"))
conn = psycopg2.connect(env["SUPABASE_DB_URL"], connect_timeout=15)
conn.autocommit = True
try:
    with conn.cursor() as cur:
        for sha in SEED:
            cur.execute(
                """
                insert into public.user_book_files
                  (user_id, kind, sha256, file_id, l2, byte_size, mime, added_at, updated_at)
                values (%s, %s, %s, %s, %s, 10, 'application/epub+zip', 1, 1)
                on conflict (user_id, kind, sha256) do nothing
                """,
                (sub, KIND, sha, sha, l2),
            )
    status, body = call(
        "/books/init",
        method="POST",
        body={"kind": KIND, "sha256": NEXT, "l2": l2, "byteSize": 10, "addedAt": 1},
    )
    print("LIMIT %s %s %s %s" % (status, body.get("code"), body.get("count"), body.get("limit")))
finally:
    with conn.cursor() as cur:
        cur.execute(
            "delete from public.user_book_files where user_id = %s and sha256 = any(%s)",
            (sub, SEED),
        )
    conn.close()
