from datetime import datetime, timedelta, timezone
import os
import unittest
from unittest.mock import Mock, patch
from uuid import uuid4

import psycopg
from psycopg import sql

from xscout import db, monitor, monitor_sources as sources, monitor_worker as worker
from xscout.app import app


class MonitorTests(unittest.TestCase):
    def test_classification(self):
        for post in (
            "Buying $XYZ at 4", "SELL TSLA", "Short $AMD", "Watchlist: NVDA",
            "$ABC $DEF $GHI", "New drop at 5", "Deadline tonight", "Alert: update",
        ):
            with self.subTest(post=post):
                self.assertIsNotNone(worker.classify(post))
        for post in (
            "Hello!", "$ABC earnings", "Long weekend", "not buying $AMD",
            "Taking a short break", "https://example.com/alert:post",
            "$XYZ earnings call tomorrow", "Short interest in $ABC",
        ):
            self.assertIsNone(worker.classify(post))

    def test_handles(self):
        self.assertEqual(monitor.normalize_handle(" @Test_123 "), "Test_123")
        for handle in ("@", "a" * 16, "bad.", None, "@@name", "a/b", ["ok"]):
            with self.assertRaises(ValueError):
                monitor.normalize_handle(handle)

    def test_api_errors(self):
        with patch.object(db, "is_configured", return_value=False):
            self.assertEqual(app.test_client().get("/api/monitor").status_code, 503)
        with patch.object(db, "is_configured", return_value=True):
            for payload in ([], {"handle": "BAD/"}, {}):
                response = app.test_client().post("/api/monitor/accounts", json=payload)
                self.assertEqual(response.status_code, 400)

    @patch.dict(os.environ, X_BEARER_TOKEN="test", X_SUBSCRIBER_FEED_URL="https://feed.example/posts")
    @patch("xscout.monitor_sources.requests.get")
    def test_get_only_pagination_and_subscriber_privacy(self, get):
        now = datetime.now(timezone.utc)
        post = {"id": "1", "created_at": now.isoformat(), "text": "short", "note_post": {"text": "full"}}
        get.side_effect = [
            Mock(status_code=200, **{"json.return_value": body})
            for body in [
                {"data": {"username": "Alice", "id": "123"}},
                {"data": [post], "meta": {"next_token": "abc"}},
                {"meta": {"result_count": 0}},
                {"data": [post]},
            ]
        ]
        self.assertEqual(list(sources.public_posts("alice", now, now))[0].text, "full")
        self.assertEqual(get.call_args.kwargs["params"]["pagination_token"], "abc")
        self.assertIn("Subscriber-only", list(sources.subscriber_posts("alice", now, now))[0].text)
        self.assertNotIn("Bearer test", get.call_args.kwargs["headers"].values())
        self.assertFalse(get.call_args.kwargs["allow_redirects"])

    @patch("xscout.monitor_worker.psycopg.connect")
    def test_et_schedule_including_daylight_saving(self, connect):
        conn = connect.return_value.__enter__.return_value
        conn.execute.return_value.fetchone.return_value = {"acquired": True, "last_slot": None}
        conn.execute.return_value.fetchall.return_value = []
        for month, offset in [(1, 5), (7, 4)]:
            for hour in (7, 8, 21, 22, 23):
                at = datetime(2026, month, 1, hour, tzinfo=timezone.utc) + timedelta(hours=offset)
                with patch.object(sources, "configured_sources", return_value={"public": Mock()}), \
                     patch.object(worker, "collect", return_value=[]) as collect:
                    worker.tick(at)
                    self.assertEqual(collect.called, 8 <= hour <= 22)


@unittest.skipUnless(os.getenv("TEST_DATABASE_URL"), "Requires TEST_DATABASE_URL")
class MonitorIntegrationTests(unittest.TestCase):
    def setUp(self):
        url = os.environ["TEST_DATABASE_URL"]
        schema = f"monitor_test_{uuid4().hex}"
        with psycopg.connect(url) as conn:
            conn.execute(sql.SQL("CREATE SCHEMA {}").format(sql.Identifier(schema)))
        self.addCleanup(self.drop_schema, url, schema)
        env = patch.dict(
            os.environ,
            DATABASE_URL=psycopg.conninfo.make_conninfo(url, options=f"-c search_path={schema}"),
            MONITOR_EMAIL_TO="test@example.org",
        )
        env.start()
        self.addCleanup(env.stop)
        db.close_pool()
        self.addCleanup(db.close_pool)
        db.run_migrations()
        self.client = app.test_client()
        self.now = datetime(2026, 7, 2, 20, tzinfo=monitor.ET)

    @staticmethod
    def drop_schema(url, schema):
        with psycopg.connect(url) as conn:
            conn.execute(sql.SQL("DROP SCHEMA {} CASCADE").format(sql.Identifier(schema)))

    def test_watchlist(self):
        endpoint = "/api/monitor/accounts"
        self.assertEqual(self.client.post(endpoint, json={"handle": "@Test"}).status_code, 204)
        self.assertEqual(self.client.post(endpoint, json={"handle": "test"}).status_code, 400)
        self.assertEqual(self.client.delete(endpoint + "/TEST").status_code, 204)
        db.run_migrations()
        self.assertEqual(
            [a["handle"] for a in self.client.get("/api/monitor").json["accounts"]],
            ["pennycheck", "RHouseResearch", "BenKizemchuk"],
        )

    @patch("xscout.monitor_worker.send_email")
    @patch("xscout.monitor_sources.configured_sources")
    def test_alerts_quiet_hours_dedup_and_daily_recap(self, configured, email):
        at = self.now - timedelta(minutes=1)
        posts = [sources.Post("1", at, "Good evening")]
        public = Mock(side_effect=lambda handle, *_: posts if handle == "pennycheck" else [])
        configured.return_value = {"public": public}
        worker.tick(self.now)
        worker.tick(self.now + timedelta(minutes=5))
        self.assertEqual(public.call_count, 3)
        email.assert_not_called()
        self.assertEqual(monitor.dashboard()["alerts"], [])
        posts.append(sources.Post("2", self.now, "Buying\n$XYZ at 4"))
        configured.return_value["subscriber"] = lambda handle, *_: (
            [sources.Post("3", at, "Subscriber-only post")] if handle == "BenKizemchuk" else []
        )
        worker.tick(self.now + timedelta(hours=1))
        data = self.client.get("/api/monitor").json
        self.assertEqual([p["reason"] for p in data["alerts"]], ["Trade call", "Subscriber"])
        self.assertEqual(len(data["recaps"][0]["posts"]), 3)
        self.assertEqual(data["recaps"][0]["day"], "2026-07-02")
        self.assertIn("Buying $XYZ at 4 https://x.com/pennycheck/status/2", email.call_args.args[0][0])
        self.assertIn("Daily recap", email.call_args.args[0][-1])
        worker.tick(self.now + timedelta(hours=2))
        worker.tick(self.now + timedelta(hours=3))
        email.assert_called_once()
        self.assertEqual(len(monitor.dashboard()["recaps"]), 1)

    @patch("xscout.monitor_worker.send_email")
    @patch("xscout.monitor_sources.configured_sources")
    def test_failed_source_recovery(self, configured, email):
        error = Mock(side_effect=TimeoutError)
        configured.return_value = {"public": error, "subscriber": Mock(return_value=[])}
        worker.tick(self.now)
        self.assertEqual(monitor.dashboard()["accounts"][0]["errors"], ["Public check failed"])
        recovered = Mock(return_value=[])
        configured.return_value["public"] = recovered
        worker.tick(self.now + timedelta(hours=1))
        self.assertEqual(recovered.call_args.args[1].hour, 0)
        self.assertEqual(monitor.dashboard()["accounts"][0]["errors"], [])
        self.assertIn("No posts today", email.call_args.args[0][0])

    @patch("xscout.monitor_worker.send_email", side_effect=OSError)
    @patch("xscout.monitor_sources.configured_sources")
    def test_overnight_catchup_and_mail_failure(self, configured, email):
        close = self.now.replace(hour=22, minute=2)
        morning = close.replace(hour=8) + timedelta(days=1)
        public = Mock(return_value=[])
        configured.return_value = {"public": public}
        worker.tick(close)
        worker.tick(close + timedelta(hours=1))
        self.assertEqual(public.call_count, 3)
        public.side_effect = lambda handle, *_: (
            [sources.Post("91", close + timedelta(hours=1), "Alert: $XYZ")]
            if handle == "pennycheck" else []
        )
        worker.tick(morning)
        worker.tick(morning + timedelta(minutes=2))
        self.assertEqual(public.call_count, 6)
        self.assertEqual(public.call_args.args[1], close - timedelta(minutes=2))
        self.assertEqual(email.call_count, 2)
        data = monitor.dashboard()
        self.assertTrue(data["emailFailed"])
        self.assertEqual(data["alerts"][0]["id"], "91")
        self.assertEqual(len(data["recaps"]), 1)
