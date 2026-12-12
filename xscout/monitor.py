"""Shared watchlist and read model for the X Monitor tab."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import re
from zoneinfo import ZoneInfo

from psycopg.rows import dict_row

from . import db

ET = ZoneInfo("America/New_York")
MAX_ACCOUNTS = 25


def normalize_handle(value):
    handle = value.strip().removeprefix("@") if isinstance(value, str) else ""
    if not re.fullmatch(r"[A-Za-z0-9_]{1,15}", handle):
        raise ValueError("Use an X handle with 1–15 letters, numbers or underscores.")
    return handle


def add_handle(value):
    handle = normalize_handle(value)
    with db.get_pool().connection() as conn:
        conn.execute("LOCK TABLE monitor_accounts IN SHARE ROW EXCLUSIVE MODE")
        if conn.execute("SELECT count(*) FROM monitor_accounts").fetchone()[0] >= MAX_ACCOUNTS:
            raise ValueError(f"Watch up to {MAX_ACCOUNTS} accounts.")
        row = conn.execute(
            "INSERT INTO monitor_accounts (handle) VALUES (%s) ON CONFLICT DO NOTHING RETURNING id",
            (handle,),
        ).fetchone()
        if not row:
            raise ValueError(f"Already watching @{handle}.")


def remove_handle(value):
    handle = normalize_handle(value)
    with db.get_pool().connection() as conn:
        conn.execute("DELETE FROM monitor_accounts WHERE lower(handle) = lower(%s)", (handle,))


def post_item(row):
    return {
        "id": row["post_id"],
        "handle": row["handle"],
        "createdAt": row["posted_at"].isoformat(),
        "text": row["excerpt"],
        "reason": row["reason"],
        "url": f"https://x.com/{row['handle']}/status/{row['post_id']}",
    }


def dashboard():
    now = datetime.now(timezone.utc)
    with db.get_pool().connection() as conn, conn.cursor(row_factory=dict_row) as cur:
        state = cur.execute("SELECT * FROM monitor_state").fetchone()
        accounts = cur.execute("SELECT handle, errors FROM monitor_accounts ORDER BY id").fetchall()
        alerts = cur.execute(
            """SELECT * FROM monitor_posts WHERE reason IS NOT NULL
               ORDER BY posted_at DESC, post_id DESC LIMIT 200"""
        ).fetchall()
        recaps = cur.execute(
            "SELECT day::text, summary, posts FROM monitor_recaps ORDER BY day DESC LIMIT 7"
        ).fetchall()
    heartbeat = state["heartbeat"]
    return {
        "accounts": accounts,
        "alerts": [post_item(row) for row in alerts],
        "recaps": recaps,
        "running": bool(heartbeat and now - heartbeat < timedelta(minutes=3)),
        "sources": state["sources"],
        "lastCheck": state["last_slot"].isoformat() if state["last_slot"] else None,
        "emailEnabled": state["email_enabled"],
        "emailFailed": state["email_failed"],
    }
