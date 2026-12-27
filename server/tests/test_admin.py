"""Tests for the Admin Console full permanent CRUD API & authorization."""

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
        session_days=30,
        admin_username="admin",
        admin_password="TestAdminPassword#1",
    )


class TestAdminConsoleAPI(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
        self.tmp.close()
        self.app = create_app(settings=make_settings(self.tmp.name))

    def tearDown(self) -> None:
        try:
            os.unlink(self.tmp.name)
        except OSError:
            pass

    def _login(self, email: str, password: str) -> tuple[TestClient, dict]:
        c = TestClient(self.app)
        res = c.post("/api/auth/login", json={"email": email, "password": password})
        self.assertEqual(res.status_code, 200)
        return c, res.json()

    def _register(self, email: str, password: str = "strong-pass-1") -> tuple[TestClient, dict]:
        c = TestClient(self.app)
        res = c.post("/api/auth/register", json={"email": email, "password": password})
        self.assertEqual(res.status_code, 201)
        return c, res.json()

    def test_regular_user_is_forbidden_from_admin_endpoints(self) -> None:
        bob, bob_data = self._register("bob@example.com")
        self.assertFalse(bob_data["isAdmin"])
        self.assertEqual(bob.get("/api/admin/overview").status_code, 403)
        self.assertEqual(bob.get("/api/admin/users").status_code, 403)
        self.assertEqual(bob.get("/api/admin/tables/transactions").status_code, 403)
        self.assertEqual(
            bob.delete(
                f"/api/admin/users/{bob_data['id']}",
                headers={"X-CSRF-Token": bob_data["csrfToken"]},
            ).status_code,
            403,
        )

    def test_admin_username_login_and_full_permanent_crud(self) -> None:
        admin, admin_data = self._login("admin", "TestAdminPassword#1")
        self.assertTrue(admin_data["isAdmin"])
        csrf = {"X-CSRF-Token": admin_data["csrfToken"]}

        # Create a regular user via Admin API
        bad_csrf = admin.post(
            "/api/admin/users",
            json={"email": "alice@example.com", "password": "password123", "isAdmin": False},
        )
        self.assertEqual(bad_csrf.status_code, 403)

        created_u = admin.post(
            "/api/admin/users",
            json={"email": "alice@example.com", "password": "password123", "isAdmin": False},
            headers=csrf,
        )
        self.assertEqual(created_u.status_code, 201)
        alice_id = created_u.json()["id"]

        # Create a transaction directly via Admin API
        tx_res = admin.post(
            "/api/admin/tables/transactions",
            json={
                "user_id": alice_id,
                "type": "expense",
                "date": "2026-12-27",
                "amount_paise": 50000,
                "merchant": "Zepto",
                "paid_by": "me",
                "split_mode": "only_mine",
                "shared_paise": 0,
                "note": "Initial",
            },
            headers=csrf,
        )
        self.assertEqual(tx_res.status_code, 201)
        tx_id = tx_res.json()["row"]["id"]

        # Edit the transaction via Admin API
        upd = admin.put(
            f"/api/admin/tables/transactions/{tx_id}?userId={alice_id}",
            json={"merchant": "Blinkit", "amount_paise": 75000},
            headers=csrf,
        )
        self.assertEqual(upd.status_code, 200)
        self.assertEqual(upd.json()["row"]["merchant"], "Blinkit")
        self.assertEqual(upd.json()["row"]["amount_paise"], 75000)

        # Hard-delete the transaction permanently
        dl_tx = admin.delete(
            f"/api/admin/tables/transactions/{tx_id}?userId={alice_id}",
            headers=csrf,
        )
        self.assertEqual(dl_tx.status_code, 200)
        self.assertEqual(
            admin.get(f"/api/admin/tables/transactions?userId={alice_id}").json()["rows"],
            [],
        )

        # Reset Alice's password via Admin API & verify login with new password
        patch_u = admin.patch(
            f"/api/admin/users/{alice_id}",
            json={"password": "newPassword!2"},
            headers=csrf,
        )
        self.assertEqual(patch_u.status_code, 200)
        self._login("alice@example.com", "newPassword!2")

        # Also verify Bearer sessionToken auth works with NO cookies (cross-domain 3P cookie block simulation)
        bearer_client = TestClient(self.app)
        self.assertTrue(bool(admin_data.get("sessionToken")))
        bearer_res = bearer_client.get(
            "/api/admin/overview",
            headers={"Authorization": f"Bearer {admin_data['sessionToken']}"},
        )
        self.assertEqual(bearer_res.status_code, 200)

        # Admin cannot accidentally delete themselves
        self.assertEqual(
            admin.delete(f"/api/admin/users/{admin_data['id']}", headers=csrf).status_code,
            400,
        )

        # Permanently delete Alice
        del_u = admin.delete(f"/api/admin/users/{alice_id}", headers=csrf)
        self.assertEqual(del_u.status_code, 200)
        remaining_emails = [u["email"] for u in admin.get("/api/admin/users").json()["users"]]
        self.assertNotIn("alice@example.com", remaining_emails)
        self.assertIn("admin", remaining_emails)

        # Purge-all requires explicit confirm string
        self.assertEqual(
            admin.request("DELETE", "/api/admin/purge-all", json={"confirm": "NO"}, headers=csrf).status_code,
            400,
        )
        self.assertEqual(
            admin.request("DELETE", "/api/admin/purge-all", json={"confirm": "DELETE_ALL"}, headers=csrf).status_code,
            200,
        )


if __name__ == "__main__":
    unittest.main()
