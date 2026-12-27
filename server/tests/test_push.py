"""Tests for W3C Web Push (VAPID) subscriptions, dead-endpoint pruning, and logout-all."""

from __future__ import annotations

import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

SERVER_ROOT = Path(__file__).resolve().parents[1]
if str(SERVER_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVER_ROOT))

from app.config import ServerSettings  # noqa: E402
from app.database import build_engine, build_session_factory  # noqa: E402
from app.main import create_app  # noqa: E402
from app.push_routes import send_push_to_user  # noqa: E402


def make_settings(db_path: str) -> ServerSettings:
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
        vapid_public_key="TEST_PUBLIC_KEY_B64",
        vapid_private_key="TEST_PRIVATE_KEY_B64",
        vapid_subject="mailto:test@example.com",
    )


class TestWebPushAndSessions(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
        self.tmp.close()
        self.settings = make_settings(self.tmp.name)
        self.app = create_app(settings=self.settings)

    def tearDown(self) -> None:
        try:
            os.unlink(self.tmp.name)
        except OSError:
            pass

    def _register(self, email: str, password: str = "strong-pass-1") -> tuple[TestClient, dict]:
        c = TestClient(self.app)
        res = c.post("/api/auth/register", json={"email": email, "password": password})
        self.assertEqual(res.status_code, 201)
        return c, res.json()

    def test_subscribe_dispatch_prune_dead_and_logout_all(self) -> None:
        alice, alice_data = self._register("alice@example.com")
        csrf = {"X-CSRF-Token": alice_data["csrfToken"]}

        # Public key exposed safely (private key MUST never appear)
        pk = alice.get("/api/push/public-key").json()
        self.assertTrue(pk["configured"])
        self.assertEqual(pk["publicKey"], "TEST_PUBLIC_KEY_B64")
        self.assertNotIn("TEST_PRIVATE_KEY_B64", str(pk))

        # Subscribe requires CSRF
        sub_payload = {
            "endpoint": "https://fcm.googleapis.com/fcm/send/device-1",
            "keys": {"p256dh": "p256dh_key_value_123456", "auth": "auth_secret_123"},
        }
        self.assertEqual(alice.post("/api/push/subscribe", json=sub_payload).status_code, 403)
        self.assertEqual(
            alice.post("/api/push/subscribe", json=sub_payload, headers=csrf).status_code,
            200,
        )

        # Dispatch invokes sender with encrypted subscription details
        calls: list[dict] = []

        def fake_sender(subscription_info, data, vapid_private_key, vapid_claims):
            calls.append(
                {
                    "endpoint": subscription_info["endpoint"],
                    "data": data,
                    "priv": vapid_private_key,
                    "claims": vapid_claims,
                }
            )

        engine = build_engine(self.settings.database_url)
        sf = build_session_factory(engine)
        sent = send_push_to_user(
            sf, self.settings, alice_data["id"], "New split", "Zepto ₹500", sender=fake_sender
        )
        self.assertEqual(sent, 1)
        self.assertEqual(calls[0]["endpoint"], sub_payload["endpoint"])
        self.assertIn("Zepto", calls[0]["data"])

        # Dead 410 subscription gets pruned automatically
        class GoneError(Exception):
            class _Resp:
                status_code = 410

            response = _Resp()

        def dead_sender(**_kwargs):
            raise GoneError()

        sent_dead = send_push_to_user(
            sf, self.settings, alice_data["id"], "Ping", "Gone", sender=dead_sender
        )
        self.assertEqual(sent_dead, 0)
        # Re-sending now sees 0 subscriptions left
        sent_after = send_push_to_user(
            sf, self.settings, alice_data["id"], "Ping", "Empty", sender=fake_sender
        )
        self.assertEqual(sent_after, 0)

        # Re-subscribe & verify shared-device logout-all wipes sessions + push subs
        alice.post("/api/push/subscribe", json=sub_payload, headers=csrf)
        alice_2 = TestClient(self.app)
        login_2 = alice_2.post(
            "/api/auth/login",
            json={"email": "alice@example.com", "password": "strong-pass-1"},
        ).json()
        out_all = alice.post("/api/auth/logout-all", headers=csrf)
        self.assertEqual(out_all.status_code, 200)
        self.assertGreaterEqual(out_all.json()["revokedSessions"], 2)
        # Second device session is immediately revoked
        self.assertEqual(
            alice_2.get(
                "/api/auth/me",
                headers={"Authorization": f"Bearer {login_2['sessionToken']}"},
            ).status_code,
            401,
        )

    def test_household_split_triggers_push_to_partner(self) -> None:
        alice, alice_data = self._register("alicep@example.com")
        bob, bob_data = self._register("bobp@example.com")
        a_csrf = {"X-CSRF-Token": alice_data["csrfToken"]}
        b_csrf = {"X-CSRF-Token": bob_data["csrfToken"]}

        inv = alice.post(
            "/api/household/invite", json={"partnerEmail": "bobp@example.com"}, headers=a_csrf
        ).json()
        conn = bob.post(
            "/api/household/accept", json={"inviteCode": inv["inviteCode"]}, headers=b_csrf
        ).json()

        with patch("app.household_routes.send_push_to_user") as mock_push:
            alice.post(
                "/api/household/sync",
                json={
                    "entries": [
                        {
                            "id": "push-split-1",
                            "connectionId": conn["id"],
                            "type": "expense",
                            "date": "2026-12-28",
                            "amountPaise": 100000,
                            "merchant": "Zepto",
                            "paidByUserId": alice_data["id"],
                            "splitMode": "half",
                            "sharedPaise": 100000,
                            "note": "",
                            "createdAt": "2026-12-28T00:00:00Z",
                            "updatedAt": "2026-12-28T00:00:00Z",
                        }
                    ]
                },
                headers=a_csrf,
            )
            self.assertEqual(mock_push.call_count, 1)
            self.assertEqual(mock_push.call_args.kwargs["user_id"], bob_data["id"])
            self.assertIn("Zepto", mock_push.call_args.kwargs["body"])


if __name__ == "__main__":
    unittest.main()
