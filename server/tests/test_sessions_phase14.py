"""Tests for Phase 14 active device sessions listing and single-device revocation."""

from __future__ import annotations

import os
import sys
import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

SERVER_ROOT = Path(__file__).resolve().parents[1]
if str(SERVER_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVER_ROOT))

from app.config import ServerSettings  # noqa: E402
from app.main import create_app  # noqa: E402


class TestActiveDeviceSessions(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
        self.tmp.close()
        cfg = ServerSettings(
            gemini_api_key="",
            gemini_model="gemini-3.5-flash-lite",
            api_access_token="unused",
            allowed_origins=("http://localhost:5173",),
            rate_limit_rpm=60,
            auth_rate_limit_rpm=60,
            request_timeout_seconds=10.0,
            max_retries=0,
            database_url=f"sqlite:///{self.tmp.name}",
            cookie_secure=False,
            session_days=90,
        )
        self.app = create_app(settings=cfg)

    def tearDown(self) -> None:
        try:
            os.unlink(self.tmp.name)
        except OSError:
            pass

    def test_list_sessions_and_revoke_single_device(self) -> None:
        phone = TestClient(self.app)
        laptop = TestClient(self.app)

        rp = phone.post(
            "/api/auth/register",
            json={"email": "nikhil@example.com", "password": "password-123"},
            headers={"User-Agent": "Mozilla/5.0 (Linux; Android 14) Chrome/120.0 Mobile"},
        )
        self.assertEqual(rp.status_code, 201)

        rl = laptop.post(
            "/api/auth/login",
            json={"email": "nikhil@example.com", "password": "password-123"},
            headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0) Chrome/120.0"},
        )
        self.assertEqual(rl.status_code, 200)
        laptop_csrf = {"X-CSRF-Token": rl.json()["csrfToken"]}

        list_res = laptop.get("/api/auth/sessions")
        self.assertEqual(list_res.status_code, 200)
        sessions = list_res.json()["sessions"]
        self.assertEqual(len(sessions), 2)
        labels = {s["deviceLabel"] for s in sessions}
        self.assertIn("Chrome on Android", labels)
        self.assertIn("Chrome on Windows", labels)

        # Revoke only the phone session
        other = next(s for s in sessions if not s["isCurrent"])
        del_res = laptop.delete(f"/api/auth/sessions/{other['id']}", headers=laptop_csrf)
        self.assertEqual(del_res.status_code, 200)

        # Phone is now logged out (401); laptop stays logged in (200)
        self.assertEqual(phone.get("/api/auth/me").status_code, 401)
        self.assertEqual(laptop.get("/api/auth/me").status_code, 200)


if __name__ == "__main__":
    unittest.main()
