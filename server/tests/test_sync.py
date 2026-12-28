"""Comprehensive tests for Phase 6 multi-user auth, CSRF, isolation, sync, export, and deletion."""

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

from app.auth import hash_password, verify_password  # noqa: E402
from app.config import ServerSettings  # noqa: E402
from app.main import create_app  # noqa: E402


def make_test_settings(db_path: str, auth_rpm: int = 20, secure_cookie: bool = False) -> ServerSettings:
    return ServerSettings(
        gemini_api_key="",
        gemini_model="gemini-3.5-flash-lite",
        api_access_token="unused-token",
        allowed_origins=("http://localhost:5173",),
        rate_limit_rpm=60,
        auth_rate_limit_rpm=auth_rpm,
        request_timeout_seconds=10.0,
        max_retries=0,
        database_url=f"sqlite:///{db_path}",
        cookie_secure=secure_cookie,
        session_days=30,
    )


class TestMultiUserSync(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
        self.tmp.close()
        self.app = create_app(settings=make_test_settings(self.tmp.name))

    def tearDown(self) -> None:
        try:
            os.unlink(self.tmp.name)
        except OSError:
            pass

    def test_argon2id_password_hashing(self) -> None:
        hashed = hash_password("strong-pass-123")
        self.assertTrue(hashed.startswith("$argon2id$"))
        self.assertTrue(verify_password("strong-pass-123", hashed))
        self.assertFalse(verify_password("wrong-password", hashed))

    def test_secure_httponly_cookie_flags_and_csrf_protection(self) -> None:
        app = create_app(settings=make_test_settings(self.tmp.name, secure_cookie=True))
        client = TestClient(app, base_url="https://testserver")

        res = client.post(
            "/api/auth/register",
            json={"email": "alice@example.com", "password": "strong-password-1"},
        )
        self.assertEqual(res.status_code, 201)
        set_cookie_headers = res.headers.get_list("set-cookie")
        session_cookie = next(c for c in set_cookie_headers if c.startswith("kf_session="))
        self.assertIn("HttpOnly", session_cookie)
        self.assertIn("Secure", session_cookie)
        self.assertIn("SameSite=lax", session_cookie)

        csrf = res.json()["csrfToken"]
        # Missing CSRF header -> 403
        self.assertEqual(client.post("/api/sync", json={"changes": {}}).status_code, 403)
        # Wrong CSRF header -> 403
        self.assertEqual(
            client.post("/api/sync", json={"changes": {}}, headers={"X-CSRF-Token": "wrong"}).status_code,
            403,
        )
        # Correct CSRF header -> 200
        self.assertEqual(
            client.post("/api/sync", json={"changes": {}}, headers={"X-CSRF-Token": csrf}).status_code,
            200,
        )

    def test_auth_rate_limiting(self) -> None:
        app = create_app(settings=make_test_settings(self.tmp.name, auth_rpm=2))
        client = TestClient(app)
        creds = {"email": "nobody@example.com", "password": "wrong-password-1"}
        self.assertEqual(client.post("/api/auth/login", json=creds).status_code, 401)
        self.assertEqual(client.post("/api/auth/login", json=creds).status_code, 401)
        self.assertEqual(client.post("/api/auth/login", json=creds).status_code, 429)

    def test_strict_user_isolation_incremental_sync_soft_delete_export_and_delete_account(self) -> None:
        alice = TestClient(self.app)
        bob = TestClient(self.app)

        ra = alice.post("/api/auth/register", json={"email": "alice@example.com", "password": "alice-password-1"})
        rb = bob.post("/api/auth/register", json={"email": "bob@example.com", "password": "bob-password-1"})
        self.assertEqual(ra.status_code, 201)
        self.assertEqual(rb.status_code, 201)
        alice_csrf = {"X-CSRF-Token": ra.json()["csrfToken"]}
        bob_csrf = {"X-CSRF-Token": rb.json()["csrfToken"]}

        # Alice pushes a transaction
        shared_tx_id = "tx-1111"
        tx_v1 = {
            "id": shared_tx_id,
            "type": "expense",
            "date": "2026-12-20",
            "amountPaise": 100000,
            "merchant": "Zepto",
            "categoryId": "cat-groceries",
            "paidBy": "me",
            "appId": "app-gpay",
            "sourceId": "card-1",
            "splitMode": "partial",
            "sharedPaise": 60000,
            "note": "Alice private",
            "createdAt": "2026-12-20T10:00:00Z",
            "updatedAt": "2026-12-20T10:00:00Z",
        }
        sync_a1 = alice.post("/api/sync", json={"changes": {"transactions": [tx_v1]}}, headers=alice_csrf)
        self.assertEqual(sync_a1.status_code, 200)
        self.assertEqual(sync_a1.json()["appliedCount"], 1)

        # Bob pulls and MUST see zero of Alice's data
        sync_b1 = bob.post("/api/sync", json={"changes": {}}, headers=bob_csrf)
        self.assertEqual(sync_b1.status_code, 200)
        self.assertEqual(sync_b1.json()["changes"]["transactions"], [])

        # Bob creates a transaction with the exact same ID — must NOT touch Alice's row
        bob_tx = {**tx_v1, "merchant": "Bob Store", "amountPaise": 50000, "updatedAt": "2026-12-25T10:00:00Z"}
        self.assertEqual(
            bob.post("/api/sync", json={"changes": {"transactions": [bob_tx]}}, headers=bob_csrf).status_code,
            200,
        )
        alice_export = alice.get("/api/sync/export")
        self.assertEqual(alice_export.status_code, 200)
        self.assertEqual(alice_export.json()["data"]["transactions"][0]["merchant"], "Zepto")
        self.assertEqual(alice_export.json()["data"]["transactions"][0]["amountPaise"], 100000)

        # Incremental sync: older update is ignored (last-write-wins)
        stale_tx = {**tx_v1, "merchant": "Stale", "updatedAt": "2026-12-19T00:00:00Z"}
        sync_stale = alice.post(
            "/api/sync",
            json={"since": "2026-12-20T10:00:00Z", "changes": {"transactions": [stale_tx]}},
            headers=alice_csrf,
        )
        self.assertEqual(sync_stale.json()["appliedCount"], 0)
        self.assertEqual(sync_stale.json()["changes"]["transactions"], [])

        # Soft-delete propagates when newer updatedAt is sent
        deleted_tx = {
            **tx_v1,
            "updatedAt": "2026-12-21T10:00:00Z",
            "deletedAt": "2026-12-21T10:00:00Z",
        }
        sync_del = alice.post(
            "/api/sync",
            json={"since": "2026-12-20T10:00:00Z", "changes": {"transactions": [deleted_tx]}},
            headers=alice_csrf,
        )
        self.assertEqual(sync_del.json()["appliedCount"], 1)
        pulled = sync_del.json()["changes"]["transactions"]
        self.assertEqual(len(pulled), 1)
        self.assertEqual(pulled[0]["deletedAt"], "2026-12-21T10:00:00Z")

        # Account deletion removes Alice and her data, leaving Bob intact
        self.assertEqual(alice.delete("/api/auth/account", headers=alice_csrf).status_code, 200)
        self.assertEqual(alice.get("/api/auth/me").status_code, 401)
        self.assertEqual(bob.get("/api/sync/export").json()["data"]["transactions"][0]["merchant"], "Bob Store")

    def test_people_and_split_with_id_sync_across_same_user_devices(self) -> None:
        phone = TestClient(self.app)
        laptop = TestClient(self.app)

        rp = phone.post("/api/auth/register", json={"email": "nikhil@example.com", "password": "strong-password-1"})
        self.assertEqual(rp.status_code, 201)
        rl = laptop.post("/api/auth/login", json={"email": "nikhil@example.com", "password": "strong-password-1"})
        self.assertEqual(rl.status_code, 200)

        phone_csrf = {"X-CSRF-Token": rp.json()["csrfToken"]}
        laptop_csrf = {"X-CSRF-Token": rl.json()["csrfToken"]}

        person = {
            "id": "person-testuser1",
            "name": "Testuser1",
            "email": "testuser1@example.com",
            "note": "",
            "archived": False,
            "createdAt": "2026-12-28T10:00:00Z",
            "updatedAt": "2026-12-28T10:00:00Z",
        }
        tx = {
            "id": "tx-phone-1",
            "type": "expense",
            "date": "2026-12-28",
            "amountPaise": 100000,
            "merchant": "Dinner",
            "paidBy": "me",
            "splitMode": "half",
            "sharedPaise": 100000,
            "splitWithId": "person-testuser1",
            "note": "Split on phone",
            "createdAt": "2026-12-28T10:00:00Z",
            "updatedAt": "2026-12-28T10:00:00Z",
        }
        push_res = phone.post(
            "/api/sync",
            json={"since": None, "changes": {"people": [person], "transactions": [tx]}},
            headers=phone_csrf,
        )
        self.assertEqual(push_res.status_code, 200)
        self.assertEqual(push_res.json()["appliedCount"], 2)

        # Laptop pulls with since=None and receives exact person and splitWithId
        pull_res = laptop.post("/api/sync", json={"since": None, "changes": {}}, headers=laptop_csrf)
        self.assertEqual(pull_res.status_code, 200)
        pulled_people = pull_res.json()["changes"]["people"]
        pulled_txs = pull_res.json()["changes"]["transactions"]
        self.assertEqual(len(pulled_people), 1)
        self.assertEqual(pulled_people[0]["name"], "Testuser1")
        self.assertEqual(len(pulled_txs), 1)
        self.assertEqual(pulled_txs[0]["splitWithId"], "person-testuser1")
        self.assertEqual(pulled_txs[0]["amountPaise"], 100000)


if __name__ == "__main__":
    unittest.main()
