/**
 * Masks sensitive identifiers in on-device OCR text before showing it to the user
 * for review and sending to the Gemini proxy (AGENTS.md section 9.4 #3 & 9.5).
 */
export function maskSensitiveText(raw: string): string {
  let text = raw;

  // 1. Emails (match full domain including TLD before UPI rule)
  text = text.replace(/\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/g, '[EMAIL]');

  // 2. UPI IDs (e.g. rahul.sharma@okaxis, 9876543210@ybl)
  text = text.replace(/\b[a-zA-Z0-9._-]+@[a-zA-Z][a-zA-Z0-9]{1,}\b/g, '[UPI_ID]');

  // 3. Labeled UTR / UPI / reference / transaction IDs
  text = text.replace(
    /\b(UTR|UPI\s*Ref(?:\s*No\.?)?|Ref(?:\s*No\.?|\s*ID)?|Txn\s*ID|Transaction\s*ID|RRN)\s*[:#-]?\s*[A-Za-z0-9-]{6,}\b/gi,
    '$1: [REF]',
  );

  // 4. Masked account/card tails (e.g. XXXX1234, **** 5678, XX9012)
  text = text.replace(/\b(?:X{2,}|\*{2,})[\s-]?\d{3,6}\b/gi, '[CARD_OR_ACCT]');

  // 5. Indian mobile numbers (run BEFORE generic long-digit matcher so +91 9876543210 stays [PHONE])
  text = text.replace(/(?:\+91[\s-]?|\b91[\s-])?[6-9]\d{4}[\s-]?\d{5}\b/g, '[PHONE]');

  // 6. Long numeric card / account / UTR numbers (11 to 20 digits, preserving surrounding spaces)
  text = text.replace(/\b\d(?:[\s-]?\d){10,19}\b/g, '[NUMBER]');

  return text;
}
