"""Bank & credit card PDF statement parser using pdfplumber (MIT license).

Extracts candidate transaction rows for client-side review & duplicate detection.
Never stores uploaded PDFs or logs statement text.
"""

from __future__ import annotations

import io
import re
from typing import Optional

from fastapi import APIRouter, File, HTTPException, UploadFile

DATE_PATTERNS = [
    re.compile(r"\b(\d{4})-(\d{2})-(\d{2})\b"),
    re.compile(r"\b(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})\b"),
]
AMOUNT_RE = re.compile(r"(?:₹|Rs\.?|INR)?\s*([\d,]+\.\d{2}|\d{1,3}(?:,\d{2,3})+(?:\.\d{2})?)\s*(Cr|Dr|CR|DR)?")


def _normalize_date(line: str) -> Optional[str]:
    iso = DATE_PATTERNS[0].search(line)
    if iso:
        return iso.group(0)
    dmy = DATE_PATTERNS[1].search(line)
    if dmy:
        day, month, year_raw = int(dmy.group(1)), int(dmy.group(2)), int(dmy.group(3))
        year = 2000 + year_raw if year_raw < 100 else year_raw
        if 1 <= month <= 12 and 1 <= day <= 31:
            return f"{year:04d}-{month:02d}-{day:02d}"
    return None


def parse_pdf_lines(text: str) -> list[dict]:
    rows: list[dict] = []
    for raw_line in text.splitlines():
        line = " ".join(raw_line.split())
        if len(line) < 10:
            continue
        date = _normalize_date(line)
        if not date:
            continue
        matches = list(AMOUNT_RE.finditer(line))
        if not matches:
            continue
        last = matches[-1]
        raw_amount = last.group(1).replace(",", "")
        flag = (last.group(2) or "").lower()
        try:
            parts = raw_amount.split(".")
            rupees = int(parts[0])
            paise = int((parts[1] if len(parts) > 1 else "").ljust(2, "0")[:2])
            amount_paise = rupees * 100 + paise
        except ValueError:
            continue
        if amount_paise <= 0:
            continue

        # Heuristic merchant extraction: text between date and trailing amount
        merchant = re.sub(r"^(?:\d{4}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4})\s*", "", line)
        merchant = merchant[: max(0, merchant.rfind(last.group(1)))].strip(" -:|₹RsINR")
        merchant = (merchant or "Imported entry")[:100]

        rows.append(
            {
                "date": date,
                "merchant": merchant,
                "amountPaise": amount_paise,
                "type": "refund" if flag == "cr" else "expense",
                "rawLine": line[:200],
            }
        )
    return rows


def build_import_router() -> APIRouter:
    router = APIRouter()

    @router.post("/api/import/pdf")
    async def parse_statement_pdf(file: UploadFile = File(...)) -> dict:
        if not (file.filename or "").lower().endswith(".pdf"):
            raise HTTPException(
                status_code=400,
                detail={"code": "invalid_file", "message": "Please upload a PDF statement file."},
            )
        content = await file.read()
        if len(content) > 10 * 1024 * 1024:
            raise HTTPException(
                status_code=413,
                detail={"code": "file_too_large", "message": "PDF file must be under 10 MB."},
            )

        try:
            import pdfplumber
        except ImportError as exc:
            raise HTTPException(
                status_code=503,
                detail={
                    "code": "pdfplumber_missing",
                    "message": "PDF parser (pdfplumber) is not installed on the server. Run: pip install pdfplumber",
                },
            ) from exc

        extracted_text: list[str] = []
        try:
            with pdfplumber.open(io.BytesIO(content)) as pdf:
                for page in pdf.pages[:30]:
                    page_text = page.extract_text() or ""
                    extracted_text.append(page_text)
        except Exception as exc:
            raise HTTPException(
                status_code=400,
                detail={
                    "code": "pdf_parse_failed",
                    "message": "Could not read this PDF (password-protected or scanned image).",
                },
            ) from exc

        rows = parse_pdf_lines("\n".join(extracted_text))
        return {"rows": rows, "count": len(rows)}

    return router
