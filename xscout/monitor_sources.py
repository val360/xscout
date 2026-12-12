"""Read-only post sources. Never forward X credentials to the optional feed."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
import os
import re
from urllib.parse import urlsplit

import requests

X_API = "https://api.x.com/2"


@dataclass(frozen=True)
class Post:
    id: str
    created_at: datetime
    text: str


def _get(url, token, params):
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    response = requests.get(
        url, headers=headers, params=params, timeout=12, allow_redirects=False
    )
    if response.status_code != 200:
        raise ValueError(f"HTTP {response.status_code}")
    body = response.json()
    if not isinstance(body, dict) or body.get("errors"):
        raise ValueError("Incomplete response")
    return body


def _timestamp(value):
    return value.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _pages(url, token, params, *, subscriber=False):
    seen = set()
    while True:
        page = _get(url, token, params)
        rows = page.get("data", [])
        meta = page.get("meta", {})
        if not isinstance(rows, list) or ("data" not in page and meta.get("result_count") != 0):
            raise ValueError("Missing posts")
        for row in rows:
            post_id = row["id"]
            created = datetime.fromisoformat(row["created_at"].replace("Z", "+00:00"))
            if not re.fullmatch(r"[0-9]{1,20}", post_id) or created.tzinfo is None:
                raise ValueError("Invalid post")
            # The shared dashboard must never republish gated text.
            text = "Subscriber-only post · Open on X to read"
            if not subscriber:
                note = row.get("note_post") or row.get("note_tweet") or {}
                text = note.get("text") or row["text"]
            yield Post(post_id, created, text)
        cursor = meta.get("next_token")
        if not cursor:
            break
        if cursor in seen or len(seen) >= 32:
            raise ValueError("Incomplete pagination")
        seen.add(cursor)
        params = {**params, "pagination_token": cursor}


def public_posts(handle, start, end):
    token = os.environ["X_BEARER_TOKEN"]
    user = _get(f"{X_API}/users/by/username/{handle}", token, {})["data"]
    if user["username"].lower() != handle.lower() or not user["id"].isdigit():
        raise ValueError("Unexpected account")
    return _pages(
        f"{X_API}/users/{user['id']}/tweets",
        token,
        {
            "post.fields": "created_at,note_post",
            "start_time": _timestamp(start),
            "end_time": _timestamp(end),
            "max_results": 100,
        },
    )


def subscriber_posts(handle, start, end):
    url = os.environ["X_SUBSCRIBER_FEED_URL"]
    if urlsplit(url).scheme != "https":
        raise ValueError("Subscriber feed requires HTTPS")
    return _pages(
        url,
        os.getenv("X_SUBSCRIBER_FEED_TOKEN"),
        {"handle": handle, "start_time": _timestamp(start), "end_time": _timestamp(end)},
        subscriber=True,
    )


def configured_sources():
    sources = {}
    if os.getenv("X_SUBSCRIBER_FEED_URL"):
        sources["subscriber"] = subscriber_posts
    if os.getenv("X_BEARER_TOKEN"):
        sources["public"] = public_posts
    return sources
