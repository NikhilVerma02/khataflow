"""Scores the real configured GEMINI_MODEL against server/eval/samples.json.

Usage (from server/ with Python 3.11+ and GEMINI_API_KEY set in .env):
    python eval/score_model.py
"""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path

SERVER_ROOT = Path(__file__).resolve().parents[1]
if str(SERVER_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVER_ROOT))

from app.config import load_settings  # noqa: E402
from app.llm import GeminiLLMClient  # noqa: E402
from app.schemas import QuickAddRequest  # noqa: E402

FIELDS = ("amount", "category", "paidBy", "app", "source", "splitMode", "sharedAmount")


def main() -> int:
    settings = load_settings()
    if not settings.gemini_api_key:
        print("Error: GEMINI_API_KEY is not set. Add it to server/.env first.")
        return 1

    samples_path = Path(__file__).with_name("samples.json")
    samples = json.loads(samples_path.read_text(encoding="utf-8"))
    client = GeminiLLMClient(settings)

    total_checks = 0
    matched_checks = 0
    exact_rows = 0

    print(f"Scoring {len(samples)} samples against model={settings.gemini_model}...")
    for i, row in enumerate(samples, start=1):
        req = QuickAddRequest(
            text=row["text"],
            today=row["today"],
            categories=row["categories"],
            apps=row["apps"],
            sources=row["sources"],
        )
        got = client.parse_quick_add(req).model_dump()
        expected = row["expected"]
        row_ok = True
        for f in FIELDS:
            total_checks += 1
            if got.get(f) == expected.get(f):
                matched_checks += 1
            else:
                row_ok = False
                print(f"  [{i}] {f}: expected={expected.get(f)!r} got={got.get(f)!r} | {row['text']}")
        if row_ok:
            exact_rows += 1
        # Respect free-tier RPM limit politely
        time.sleep(4.2)

    pct = (matched_checks / total_checks * 100) if total_checks else 0.0
    print(f"\nField accuracy: {matched_checks}/{total_checks} ({pct:.1f}%)")
    print(f"Exact row match: {exact_rows}/{len(samples)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
