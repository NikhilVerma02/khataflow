"""Tests for Phase 9: Receive UPI/QR private partner sharing and daily scheduled push cron."""

from __future__ import annotations

import os
import sys
import tempfile
import unittest
from pathlib import Path

from fastapi import FastAPI
from fastapi.testclient import TestClient

SERVER_ROOT = Path(__file__).resolve().parents[1]
if str(SERVER_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVER_ROOT))

from app.config import ServerSettings  # noqa: E402
from app.database import Base, build_engine, build_session_factory  # noqa: E402
from app.household_routes import build_household_router  # noqa: E402
from app.push_routes import build_push_router  # noqa: E402
from app.sync_routes import build_sync_router  # noqa: E402

SAMPLE_QR = "data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA="


def make_settings(db_path: str, cron_secret: str = "test-cron-secret-123") -> ServerSettings:
    return ServerSettings(
        gemini_api_key="",
        gemini_model="gemini-3.5-flash-lite",
        api_access_token="unused",
        allowed_origins=("http://localhost:5173",),
        rate_limit_rpm=60,
        auth_rate_limit_rpm=60,
        request_timeout_seconds=10.0,
        max_retries=0,
        database_url=f"sqlite:///{db_path}",
        cookie_secure=False,
        session_days=90,
        vapid_public_key="fake-public-key",
        vapid_private_key="fake-private-key",
        vapid_subject="mailto:test@khataflow.local",
        cron_secret=cron_secret,
    )


class TestPhase9UpiAndScheduledPush(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
        self.tmp.close()
        self.cfg = make_settings(self.tmp.name)
        self.engine = build_engine(self.cfg.database_url)
        self.session_factory = build_session_factory(self.engine)
        Base.metadata.create_all(bind=self.engine)
        self.sent_pushes: list[dict[str, str]] = []

        def fake_sender(subscription_info, data, vapid_private_key, vapid_claims):
            import json

            parsed = json.loads(data)
            self.sent_pushes.append(
                {"endpoint": subscription_info["endpoint"], "title": parsed["title"], "body": parsed["body"]}
            )

        app = FastAPI()
        app.include_router(build_sync_router(self.cfg, self.session_factory))
        app.include_router(build_household_router(self.session_factory, self.cfg))
        app.include_router(build_push_router(self.cfg, self.session_factory, sender=fake_sender))
        self.app = app

    def tearDown(self) -> None:
        self.engine.dispose()
        try:
            os.unlink(self.tmp.name)
        except OSError:
            pass

    def test_upi_profile_shared_only_with_accepted_connections(self) -> None:
        nikhil = TestClient(self.app)
        karan = TestClient(self.app)
        stranger = TestClient(self.app)

        rn = nikhil.post(
            "/api/auth/register",
            json={"email": "nikhil@example.com", "username": "Nikhil", "password": "password-123"},
        )
        rk = karan.post(
            "/api/auth/register",
            json={"email": "karan@example.com", "username": "Karan", "password": "password-123"},
        )
        rs = stranger.post(
            "/api/auth/register",
            json={"email": "stranger@example.com", "username": "Stranger", "password": "password-123"},
        )
        self.assertEqual(rn.status_code, 201)
        self.assertEqual(rk.status_code, 201)
        self.assertEqual(rs.status_code, 201)
        n_csrf = {"X-CSRF-Token": rn.json()["csrfToken"]}
        k_csrf = {"X-CSRF-Token": rk.json()["csrfToken"]}

        # Invalid UPI ID rejected
        bad = nikhil.post(
            "/api/sync",
            json={
                "changes": {
                    "settings": {
                        "monthlyBudgetPaise": None,
                        "flatmateName": "Flatmate",
                        "theme": "dark",
                        "upiId": "not-a-valid-upi",
                        "updatedAt": "2026-12-29T10:00:00Z",
                    }
                }
            },
            headers=n_csrf,
        )
        self.assertEqual(bad.status_code, 422)

        # Invalid QR data URL rejected
        bad_qr = nikhil.post(
            "/api/sync",
            json={
                "changes": {
                    "settings": {
                        "monthlyBudgetPaise": None,
                        "flatmateName": "Flatmate",
                        "theme": "dark",
                        "upiQrDataUrl": "https://evil.example/qr.svg",
                        "updatedAt": "2026-12-29T10:00:00Z",
                    }
                }
            },
            headers=n_csrf,
        )
        self.assertEqual(bad_qr.status_code, 422)

        # Nikhil saves valid UPI ID & compressed WebP QR
        ok_sync = nikhil.post(
            "/api/sync",
            json={
                "changes": {
                    "settings": {
                        "monthlyBudgetPaise": 2000000,
                        "flatmateName": "Flatmate",
                        "theme": "dark",
                        "upiId": "Nikhil@YBL",
                        "upiQrDataUrl": SAMPLE_QR,
                        "scheduledReminders": {
                            "cardDueEnabled": True,
                            "recurringDueEnabled": True,
                            "fridaySettleEnabled": True,
                        },
                        "updatedAt": "2026-12-29T10:00:00Z",
                    }
                }
            },
            headers=n_csrf,
        )
        self.assertEqual(ok_sync.status_code, 200)
        synced_settings = ok_sync.json()["changes"]["settings"]
        self.assertEqual(synced_settings["upiId"], "nikhil@ybl")
        self.assertEqual(synced_settings["upiQrDataUrl"], SAMPLE_QR)
        self.assertTrue(synced_settings["scheduledReminders"]["fridaySettleEnabled"])

        # Nikhil invites Karan (pending) -> Karan MUST NOT see UPI ID or QR yet!
        inv = nikhil.post(
            "/api/household/invite",
            json={"partnerEmail": "karan@example.com"},
            headers=n_csrf,
        )
        self.assertEqual(inv.status_code, 201)
        code = inv.json()["inviteCode"]

        k_pending = karan.get("/api/household").json()
        self.assertEqual(len(k_pending["pendingIncoming"]), 1)
        self.assertIsNone(k_pending["pendingIncoming"][0]["partnerUpiId"])
        self.assertIsNone(k_pending["pendingIncoming"][0]["partnerUpiQrData"])

        # Stranger has zero connections
        self.assertEqual(stranger.get("/api/household").json()["connections"], [])

        # Karan accepts -> now Karan receives Nikhil's exact UPI ID & QR privately
        acc = karan.post("/api/household/accept", json={"inviteCode": code}, headers=k_csrf)
        self.assertEqual(acc.status_code, 200)
        k_active = karan.get("/api/household").json()["connections"][0]
        self.assertEqual(k_active["partnerUpiId"], "nikhil@ybl")
        self.assertEqual(k_active["partnerUpiQrData"], SAMPLE_QR)

    def test_scheduled_push_auth_alerts_and_idempotency(self) -> None:
        alice = TestClient(self.app)
        bob = TestClient(self.app)
        ra = alice.post(
            "/api/auth/register",
            json={"email": "alice@example.com", "username": "Alice", "password": "password-123"},
        )
        rb = bob.post(
            "/api/auth/register",
            json={"email": "bob@example.com", "username": "Bob", "password": "password-123"},
        )
        a_csrf = {"X-CSRF-Token": ra.json()["csrfToken"]}
        b_csrf = {"X-CSRF-Token": rb.json()["csrfToken"]}

        # Wrong/missing CRON_SECRET -> 401
        self.assertEqual(alice.post("/api/push/run-scheduled").status_code, 401)
        self.assertEqual(
            alice.post("/api/push/run-scheduled", headers={"X-Cron-Secret": "wrong"}).status_code,
            401,
        )

        # Subscribe Alice for push & connect with Bob
        alice.post(
            "/api/push/subscribe",
            json={
                "endpoint": "https://push.example/alice-device",
                "keys": {"p256dh": "BBBBBBBBBBBBBBBB", "auth": "AAAAAAAA"},
            },
            headers=a_csrf,
        )
        inv = alice.post("/api/household/invite", json={"partnerEmail": "bob@example.com"}, headers=a_csrf)
        bob.post("/api/household/accept", json={"inviteCode": inv.json()["inviteCode"]}, headers=b_csrf)

        # Seed: card due on day 18 (3 days after 2026-12-15 -> NOT Friday), recurring due tomorrow (2026-12-16)
        alice.post(
            "/api/sync",
            json={
                "changes": {
                    "paymentSources": [
                        {
                            "id": "card-hdfc",
                            "name": "HDFC Regalia",
                            "type": "credit_card",
                            "statementDay": 1,
                            "dueDay": 21,  # 3 days after Friday 2026-12-18!
                            "archived": False,
                            "createdAt": "2026-12-01T00:00:00Z",
                            "updatedAt": "2026-12-01T00:00:00Z",
                        }
                    ],
                    "recurringExpenses": [
                        {
                            "id": "rec-rent",
                            "name": "Flat Rent",
                            "merchant": "Landlord",
                            "amountPaise": 1500000,
                            "paidBy": "me",
                            "splitMode": "half",
                            "sharedPaise": 1500000,
                            "frequency": "monthly",
                            "dayOfMonth": 19,
                            "nextDueDate": "2026-12-19",  # tomorrow after Friday 2026-12-18
                            "note": "",
                            "active": True,
                            "createdAt": "2026-12-01T00:00:00Z",
                            "updatedAt": "2026-12-01T00:00:00Z",
                        }
                    ],
                    "settings": {
                        "monthlyBudgetPaise": 3000000,
                        "flatmateName": "Flatmate",
                        "theme": "dark",
                        "scheduledReminders": {
                            "cardDueEnabled": True,
                            "recurringDueEnabled": True,
                            "fridaySettleEnabled": True,
                        },
                        "updatedAt": "2026-12-01T00:00:00Z",
                    },
                }
            },
            headers=a_csrf,
        )

        # 2026-12-18 is a Friday -> expect 3 alerts: card due in 3 days, rent due tomorrow, Friday settle-up
        run1 = alice.post(
            "/api/push/run-scheduled",
            json={"today": "2026-12-18"},
            headers={"X-Cron-Secret": "test-cron-secret-123"},
        )
        self.assertEqual(run1.status_code, 200)
        body1 = run1.json()
        self.assertEqual(body1["notificationsSent"], 3)
        self.assertEqual(body1["skippedAlreadySent"], 0)
        titles = [p["title"] for p in self.sent_pushes]
        self.assertTrue(any("HDFC Regalia" in t for t in titles))
        self.assertTrue(any("Flat Rent" in t for t in titles))
        self.assertTrue(any("Friday settle-up" in t for t in titles))

        # Running a second time on the exact same date sends ZERO duplicates!
        run2 = alice.post(
            "/api/push/run-scheduled",
            json={"today": "2026-12-18"},
            headers={"X-Cron-Secret": "test-cron-secret-123"},
        )
        self.assertEqual(run2.status_code, 200)
        self.assertEqual(run2.json()["notificationsSent"], 0)
        self.assertEqual(run2.json()["skippedAlreadySent"], 1)


if __name__ == "__main__":
    unittest.main()
