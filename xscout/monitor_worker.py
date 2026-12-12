"""Run with `python -m xscout.monitor_worker` independently of web workers."""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
import logging
import os
import re
import smtplib
import ssl
import time

import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from . import db, monitor_sources
from .monitor import ET, post_item

LOGGER = logging.getLogger(__name__)
WORKER_LOCK = 5_472_983_120_557_312
SIGNALS = {
    "Watchlist": r"\b(?:watch\s*list|tickers? to watch|watching\s+\$|on my radar)",
    "Deadline": r"\b(?:deadline|last chance|expires? (?:at|on|today|tomorrow)|ends? (?:at|today|tonight))\b",
    "Alert": r"\b(?:trade alert|price alert|alert(?:[:!]|\s+\$)|breaking[:!])",
    "Drop": r"\b(?:new drop|just dropped|drop(?:s|ping)? (?:at|today|tomorrow|in \d)|drop[:!])",
    "Trade call": (
        r"\b(?:buy|buying|bought|sell|selling|sold|short|shorting|shorted|long|adding|added|"
        r"trimming|trimmed|exiting|exited|entering|entered|opening|closing|calls|puts)\b"
    ),
}


def classify(text):
    """Conservative rules: trade verbs need a market context; a ticker alone is quiet."""
    text = re.sub(r"https?://\S+", "", text)
    text = re.sub(r"\b(?:short (?:interest|term|squeeze)|long term|earnings calls?)\b", "", text, flags=re.I)
    for reason, pattern in SIGNALS.items():
        match = re.search(pattern, text, re.I)
        if not match:
            continue
        if reason == "Trade call":
            if re.search(r"\b(?:not|never|don['’]t|won['’]t|avoid)\s+$", text[:match.start()], re.I):
                continue
            if not (
                re.search(r"\$[A-Za-z]{1,6}\b", text)
                or re.search(r"\b(?:shares|position|buy signal|sell signal|short signal)\b", text, re.I)
                or re.match(r"\s+[A-Z]{2,5}\b", text[match.end():])
            ):
                continue
        return reason
    if len(set(re.findall(r"\$[A-Z]{1,6}\b", text.upper()))) >= 3:
        return "Watchlist"
    return None


def excerpt(text, limit=160):
    line = " ".join(text.split())
    return line if len(line) <= limit else line[:limit - 1].rstrip() + "…"


def collect(accounts, sources, now):
    """Keep separate watermarks so a failed feed can catch up on its next run."""
    results = []
    for account in accounts:
        errors = []
        posts = []
        checked = {key: account[f"{key}_checked"] for key in ("public", "subscriber")}
        for source, fetch in sources.items():
            previous = checked[source]
            start = (
                max(previous - timedelta(minutes=2), now - timedelta(days=7))
                if previous else now.replace(hour=0, minute=0, second=0, microsecond=0)
            )
            try:
                batch = []
                for post in fetch(account["handle"], start, now):
                    if start <= post.created_at < now:
                        reason = "Subscriber" if source == "subscriber" else classify(post.text)
                        batch.append((post.id, account["handle"], post.created_at, excerpt(post.text), reason))
                posts.extend(batch)
                checked[source] = now
            except Exception as exc:
                # HTTP exceptions can contain private feed URLs. Log only the type.
                LOGGER.warning("%s check failed for @%s: %s", source, account["handle"], type(exc).__name__)
                errors.append(f"{source.capitalize()} check failed")
        results.append((account["id"], checked, errors, posts))
    return results


def save_batch(conn, results):
    alerts = []
    for account_id, checked, errors, posts in results:
        updated = conn.execute(
            """UPDATE monitor_accounts SET public_checked = %s, subscriber_checked = %s,
               errors = %s WHERE id = %s""",
            (checked["public"], checked["subscriber"], errors, account_id),
        )
        if not updated.rowcount:  # Removed during a network call
            continue
        for post in posts:
            saved = conn.execute(
                """INSERT INTO monitor_posts (post_id, handle, posted_at, excerpt, reason)
                   VALUES (%s, %s, %s, %s, %s) ON CONFLICT DO NOTHING RETURNING *""",
                post,
            ).fetchone()
            if saved and saved["reason"]:
                item = post_item(saved)
                alerts.append(f"@{item['handle']} · {item['text']} {item['url']}")
    return alerts


def recap(conn, now, partial):
    rows = conn.execute(
        """SELECT * FROM monitor_posts WHERE posted_at >= %s AND posted_at < %s
           ORDER BY posted_at DESC, post_id DESC""",
        (now.replace(hour=0, minute=0, second=0, microsecond=0), now),
    ).fetchall()
    posts = [post_item(row) for row in rows]
    by_author = defaultdict(list)
    for post in posts:
        by_author[post["handle"]].append(post)
    lines = []
    if partial:
        lines.append("Partial recap · Some accounts could not be checked.")
    for author, items in by_author.items():
        highlight = next((item for item in items if item["reason"]), items[0])
        count = len(items)
        lines.append(f"@{author} · {count} post{'s' if count != 1 else ''} · {excerpt(highlight['text'], 90)}")
    summary = "\n".join(lines) or "No posts today."
    saved = conn.execute(
        """INSERT INTO monitor_recaps (day, summary, posts) VALUES (%s, %s, %s)
           ON CONFLICT DO NOTHING""",
        (now.date(), summary, Jsonb(posts)),
    )
    if saved.rowcount:
        return f"Daily recap · {now.date()} ET\n{summary}"
    return None


def send_email(lines):
    message = EmailMessage()
    message["From"] = os.environ["MONITOR_EMAIL_FROM"]
    message["To"] = os.environ["MONITOR_EMAIL_TO"]
    message["Subject"] = "xscout · X Monitor"
    message.set_content("\n\n".join(lines))
    with smtplib.SMTP_SSL(
        os.environ["MONITOR_SMTP_HOST"], int(os.getenv("MONITOR_SMTP_PORT", "465")),
        timeout=15, context=ssl.create_default_context(),
    ) as smtp:
        if os.getenv("MONITOR_SMTP_USER"):
            smtp.login(os.environ["MONITOR_SMTP_USER"], os.environ["MONITOR_SMTP_PASSWORD"])
        smtp.send_message(message)


def tick(now):
    now = now.astimezone(ET)
    slot = now.replace(minute=0, second=0, microsecond=0)
    sources = monitor_sources.configured_sources()
    email = bool(os.getenv("MONITOR_EMAIL_TO"))
    # A dedicated connection releases this session lock even on error. Don't hold
    # an open transaction during HTTP calls, or tie up Flask's connection pool.
    with psycopg.connect(db.get_database_url(), autocommit=True, row_factory=dict_row) as conn:
        if not conn.execute("SELECT pg_try_advisory_lock(%s) AS acquired", (WORKER_LOCK,)).fetchone()["acquired"]:
            return
        state = conn.execute(
            """UPDATE monitor_state SET heartbeat = %s, sources = %s, email_enabled = %s
               RETURNING last_slot""", (now, list(sources), email),
        ).fetchone()
        if not sources or not 8 <= now.hour <= 22:
            return
        if state["last_slot"] and state["last_slot"] >= slot:
            return
        accounts = conn.execute("SELECT * FROM monitor_accounts ORDER BY id").fetchall()
        results = collect(accounts, sources, now)
        with conn.transaction():
            messages = save_batch(conn, results)
            if now.hour >= 21 and accounts:
                summary = recap(conn, now, any(errors for _, _, errors, _ in results))
                if summary:
                    messages.append(summary)
            conn.execute("DELETE FROM monitor_posts WHERE posted_at < %s", (now - timedelta(days=7),))
            conn.execute("DELETE FROM monitor_recaps WHERE day <= %s", (now.date() - timedelta(days=7),))
            conn.execute("UPDATE monitor_state SET last_slot = %s", (now,))
        if messages and email:
            try:
                send_email(messages)
                failed = False
            except Exception as exc:
                LOGGER.warning("Monitor email delivery failed: %s", type(exc).__name__)
                failed = True
            conn.execute("UPDATE monitor_state SET email_failed = %s", (failed,))


if __name__ == "__main__":
    if not db.is_configured():
        raise SystemExit("Set DATABASE_URL to run X Monitor.")
    db.init_db()
    while True:
        try:
            tick(datetime.now(timezone.utc))
        except Exception:
            LOGGER.exception("X Monitor scan failed")
        time.sleep(30)
