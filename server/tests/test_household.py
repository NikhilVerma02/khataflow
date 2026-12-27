"""Tests for 1-to-1 Splitwise-style Shared Flatmate Ledger & full recurring/goals sync."""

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
    )


class TestHouseholdSharedLedger(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
        self.tmp.close()
        self.app = create_app(settings=make_settings(self.tmp.name))

    def tearDown(self) -> None:
        try:
            os.unlink(self.tmp.name)
        except OSError:
            pass

    def _register(self, email: str, password: str = "strong-pass-1") -> tuple[TestClient, str, dict[str, str]]:
        client = TestClient(self.app)
        res = client.post("/api/auth/register", json={"email": email, "password": password})
        self.assertEqual(res.status_code, 201)
        data = res.json()
        return client, data["id"], {"X-CSRF-Token": data["csrfToken"]}

    def test_invite_accept_perspective_flip_creator_only_and_isolation(self) -> None:
        alice, alice_id, alice_csrf = self._register("alice@example.com")
        bob, bob_id, bob_csrf = self._register("bob@example.com")
        charlie, _charlie_id, charlie_csrf = self._register("charlie@example.com")

        # Alice creates invite addressed to Bob
        inv = alice.post(
            "/api/household/invite",
            json={"partnerEmail": "bob@example.com"},
            headers=alice_csrf,
        )
        self.assertEqual(inv.status_code, 201)
        code = inv.json()["inviteCode"]

        # Alice cannot accept her own invite
        self.assertEqual(
            alice.post("/api/household/accept", json={"inviteCode": code}, headers=alice_csrf).status_code,
            400,
        )

        # Charlie cannot accept an invite addressed to Bob
        self.assertEqual(
            charlie.post("/api/household/accept", json={"inviteCode": code}, headers=charlie_csrf).status_code,
            403,
        )

        # Bob sees pending incoming invite and accepts it
        bob_status = bob.get("/api/household").json()
        self.assertEqual(len(bob_status["pendingIncoming"]), 1)
        acc = bob.post(
            "/api/household/accept",
            json={"connectionId": bob_status["pendingIncoming"][0]["id"]},
            headers=bob_csrf,
        )
        self.assertEqual(acc.status_code, 200)
        self.assertEqual(acc.json()["partnerEmail"], "alice@example.com")

        # Alice adds a shared expense (₹1,000 Zepto, ₹600 shared, paid by Alice)
        zepto = {
            "id": "shared-zepto-1",
            "type": "expense",
            "date": "2026-12-20",
            "amountPaise": 100000,
            "merchant": "Zepto",
            "categoryName": "Groceries",
            "paidByUserId": alice_id,
            "splitMode": "partial",
            "sharedPaise": 60000,
            "note": "Weekly veggies",
            "createdAt": "2026-12-20T10:00:00Z",
            "updatedAt": "2026-12-20T10:00:00Z",
        }
        push_a = alice.post("/api/household/sync", json={"entries": [zepto]}, headers=alice_csrf)
        self.assertEqual(push_a.status_code, 200)
        self.assertEqual(push_a.json()["appliedCount"], 1)

        # Bob pulls and sees Zepto with flipped perspective (paidByMe=False, isMine=False)
        pull_b = bob.post("/api/household/sync", json={"entries": []}, headers=bob_csrf)
        self.assertEqual(pull_b.status_code, 200)
        b_entries = pull_b.json()["entries"]
        self.assertEqual(len(b_entries), 1)
        self.assertEqual(b_entries[0]["merchant"], "Zepto")
        self.assertFalse(b_entries[0]["isMine"])
        self.assertFalse(b_entries[0]["paidByMe"])
        # Private fields (card/app) must never exist on shared payload
        self.assertNotIn("sourceId", b_entries[0])
        self.assertNotIn("appId", b_entries[0])

        # Charlie is unlinked and sees zero shared entries
        pull_c = charlie.post("/api/household/sync", json={"entries": []}, headers=charlie_csrf)
        self.assertEqual(pull_c.json()["entries"], [])

        # Creator-only protection: Bob tries to tamper with Alice's Zepto entry -> rejected!
        tampered = {**zepto, "amountPaise": 1, "updatedAt": "2026-12-21T10:00:00Z"}
        tamper_res = bob.post("/api/household/sync", json={"entries": [tampered]}, headers=bob_csrf)
        self.assertIn("shared-zepto-1", tamper_res.json()["rejectedIds"])
        self.assertEqual(tamper_res.json()["appliedCount"], 0)

        # Bob adds his own shared expense (₹400 Swiggy, 50/50) + settlement (₹100 paid by Bob)
        swiggy = {
            "id": "shared-swiggy-1",
            "type": "expense",
            "date": "2026-12-21",
            "amountPaise": 40000,
            "merchant": "Swiggy",
            "categoryName": "Food & Dining",
            "paidByUserId": bob_id,
            "splitMode": "half",
            "sharedPaise": 40000,
            "note": "Dinner",
            "createdAt": "2026-12-21T10:00:00Z",
            "updatedAt": "2026-12-21T10:00:00Z",
        }
        settlement = {
            "id": "shared-settle-1",
            "type": "settlement",
            "date": "2026-12-22",
            "amountPaise": 10000,
            "merchant": "Settled up",
            "categoryName": None,
            "paidByUserId": bob_id,
            "splitMode": "only_mine",
            "sharedPaise": 0,
            "note": "UPI transfer",
            "createdAt": "2026-12-22T10:00:00Z",
            "updatedAt": "2026-12-22T10:00:00Z",
        }
        push_b = bob.post("/api/household/sync", json={"entries": [swiggy, settlement]}, headers=bob_csrf)
        self.assertEqual(push_b.json()["appliedCount"], 2)

        # Alice pulls and sees both Bob entries flipped (paidByMe=False, isMine=False), and Zepto untouched (₹1,000)
        pull_a = alice.post("/api/household/sync", json={"entries": []}, headers=alice_csrf)
        by_id = {e["id"]: e for e in pull_a.json()["entries"]}
        self.assertEqual(by_id["shared-zepto-1"]["amountPaise"], 100000)
        self.assertTrue(by_id["shared-zepto-1"]["isMine"])
        self.assertTrue(by_id["shared-zepto-1"]["paidByMe"])
        self.assertFalse(by_id["shared-swiggy-1"]["isMine"])
        self.assertFalse(by_id["shared-swiggy-1"]["paidByMe"])
        self.assertFalse(by_id["shared-settle-1"]["isMine"])
        self.assertFalse(by_id["shared-settle-1"]["paidByMe"])

        # Alice soft-deletes her Zepto entry -> Bob receives deletedAt on next delta sync
        del_zepto = {**zepto, "updatedAt": "2026-12-23T10:00:00Z", "deletedAt": "2026-12-23T10:00:00Z"}
        alice.post("/api/household/sync", json={"entries": [del_zepto]}, headers=alice_csrf)
        delta_b = bob.post(
            "/api/household/sync",
            json={"since": None, "entries": []},
            headers=bob_csrf,
        )
        deleted_map = {e["id"]: e for e in delta_b.json()["entries"]}
        self.assertEqual(deleted_map["shared-zepto-1"]["deletedAt"], "2026-12-23T10:00:00Z")

        # Disconnect cleanly cuts off future shared sync
        self.assertEqual(alice.delete("/api/household", headers=alice_csrf).status_code, 200)
        self.assertIsNone(bob.get("/api/household").json()["active"])

    def test_multi_member_targeted_sync_and_single_disconnect(self) -> None:
        alice, alice_id, alice_csrf = self._register("alice2@example.com")
        bob, _bob_id, bob_csrf = self._register("bob2@example.com")
        charlie, _charlie_id, charlie_csrf = self._register("charlie2@example.com")

        # Alice invites both Bob and Charlie
        inv_bob = alice.post(
            "/api/household/invite",
            json={"partnerEmail": "bob2@example.com"},
            headers=alice_csrf,
        ).json()
        inv_charlie = alice.post(
            "/api/household/invite",
            json={"partnerEmail": "charlie2@example.com"},
            headers=alice_csrf,
        ).json()

        conn_bob = bob.post(
            "/api/household/accept",
            json={"inviteCode": inv_bob["inviteCode"]},
            headers=bob_csrf,
        ).json()
        conn_charlie = charlie.post(
            "/api/household/accept",
            json={"inviteCode": inv_charlie["inviteCode"]},
            headers=charlie_csrf,
        ).json()

        alice_status = alice.get("/api/household").json()
        self.assertEqual(len(alice_status["connections"]), 2)
        self.assertEqual(len(bob.get("/api/household").json()["connections"]), 1)
        self.assertEqual(len(charlie.get("/api/household").json()["connections"]), 1)

        # Alice creates a split specifically with Bob
        bob_split = {
            "id": "split-with-bob-only",
            "connectionId": conn_bob["id"],
            "type": "expense",
            "date": "2026-12-26",
            "amountPaise": 100000,
            "merchant": "Zepto",
            "categoryName": "Groceries",
            "paidByUserId": alice_id,
            "splitMode": "half",
            "sharedPaise": 100000,
            "note": "Only for Bob",
            "createdAt": "2026-12-26T10:00:00Z",
            "updatedAt": "2026-12-26T10:00:00Z",
        }
        res_push = alice.post("/api/household/sync", json={"entries": [bob_split]}, headers=alice_csrf)
        self.assertEqual(res_push.status_code, 200)
        self.assertEqual(res_push.json()["appliedCount"], 1)

        # Bob sees the split with partnerEmail = alice2@example.com
        bob_entries = bob.post("/api/household/sync", json={"entries": []}, headers=bob_csrf).json()["entries"]
        self.assertEqual(len(bob_entries), 1)
        self.assertEqual(bob_entries[0]["id"], "split-with-bob-only")
        self.assertEqual(bob_entries[0]["partnerEmail"], "alice2@example.com")
        self.assertFalse(bob_entries[0]["paidByMe"])

        # Charlie MUST NOT see Alice's split with Bob
        charlie_entries = charlie.post(
            "/api/household/sync",
            json={"entries": []},
            headers=charlie_csrf,
        ).json()["entries"]
        self.assertEqual(charlie_entries, [])

        # Disconnecting Bob removes only Bob; Charlie remains connected
        del_res = alice.delete(f"/api/household?connectionId={conn_bob['id']}", headers=alice_csrf)
        self.assertEqual(del_res.status_code, 200)
        alice_after = alice.get("/api/household").json()
        self.assertEqual(len(alice_after["connections"]), 1)
        self.assertEqual(alice_after["connections"][0]["id"], conn_charlie["id"])
        self.assertEqual(len(bob.get("/api/household").json()["connections"]), 0)
        self.assertEqual(len(charlie.get("/api/household").json()["connections"]), 1)

    def test_full_sync_includes_recurring_expenses_and_savings_goals(self) -> None:
        alice, _alice_id, alice_csrf = self._register("syncfull@example.com")
        payload = {
            "changes": {
                "recurringExpenses": [
                    {
                        "id": "rec-1",
                        "name": "Flat Rent",
                        "merchant": "Landlord",
                        "amountPaise": 1800000,
                        "categoryId": "cat-rent",
                        "paidBy": "me",
                        "splitMode": "half",
                        "sharedPaise": 1800000,
                        "frequency": "monthly",
                        "dayOfMonth": 1,
                        "nextDueDate": "2027-01-01",
                        "note": "",
                        "active": True,
                        "createdAt": "2026-12-01T00:00:00Z",
                        "updatedAt": "2026-12-01T00:00:00Z",
                    }
                ],
                "savingsGoals": [
                    {
                        "id": "goal-1",
                        "name": "Goa Trip",
                        "targetPaise": 3000000,
                        "savedPaise": 1000000,
                        "targetDate": "2027-06-01",
                        "note": "",
                        "archived": False,
                        "createdAt": "2026-12-01T00:00:00Z",
                        "updatedAt": "2026-12-01T00:00:00Z",
                    }
                ],
            }
        }
        res = alice.post("/api/sync", json=payload, headers=alice_csrf)
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["appliedCount"], 2)
        changes = res.json()["changes"]
        self.assertEqual(len(changes["recurringExpenses"]), 1)
        self.assertEqual(len(changes["savingsGoals"]), 1)

    def test_custom_username_signup_dual_login_and_partner_display(self) -> None:
        c1 = TestClient(self.app)
        reg1 = c1.post(
            "/api/auth/register",
            json={"email": "ashu.local@gmail.com", "username": "Ashu", "password": "strong-pass-1"},
        )
        self.assertEqual(reg1.status_code, 201)
        self.assertEqual(reg1.json()["username"], "Ashu")

        # Duplicate username rejected case-insensitively
        c_dup = TestClient(self.app)
        self.assertEqual(
            c_dup.post(
                "/api/auth/register",
                json={"email": "other@gmail.com", "username": "ashu", "password": "strong-pass-1"},
            ).status_code,
            409,
        )

        # Login works with EITHER username OR email
        c_u = TestClient(self.app)
        self.assertEqual(
            c_u.post("/api/auth/login", json={"email": "ashu", "password": "strong-pass-1"}).status_code,
            200,
        )
        c_e = TestClient(self.app)
        self.assertEqual(
            c_e.post("/api/auth/login", json={"email": "ashu.local@gmail.com", "password": "strong-pass-1"}).status_code,
            200,
        )

        # Connected partner receives custom partnerUsername (not email-derived "Ashu Local")
        c2 = TestClient(self.app)
        reg2 = c2.post(
            "/api/auth/register",
            json={"email": "nikhil.local@gmail.com", "username": "Nikhil", "password": "strong-pass-1"},
        ).json()
        inv = c2.post(
            "/api/household/invite",
            json={"partnerEmail": "ashu.local@gmail.com"},
            headers={"X-CSRF-Token": reg2["csrfToken"]},
        ).json()
        conn = c1.post(
            "/api/household/accept",
            json={"inviteCode": inv["inviteCode"]},
            headers={"X-CSRF-Token": reg1.json()["csrfToken"]},
        ).json()
        self.assertEqual(conn["partnerUsername"], "Nikhil")
        c2_status = c2.get("/api/household").json()
        self.assertEqual(c2_status["connections"][0]["partnerUsername"], "Ashu")


if __name__ == "__main__":
    unittest.main()
