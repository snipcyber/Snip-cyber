Snip 2.4.4 — scanned PDF and financial evidence fixes

- Scanned-PDF OCR evidence is now identified as OCR-origin evidence and marked at the physical PDF page. The page marker is saved and restored across viewer reopen; Snip no longer incorrectly demands a selectable PDF text layer for an image-only page.
- Liquidity-column extraction recognizes disclosures where the word “liquidity” is embedded in the opening sentence instead of appearing as a standalone heading.
- Liquidity questions phrased as “what liquidity resources did ... have?” now enter deterministic component extraction.
- Committed revolving-credit facilities with an inline parenthetical label such as “(RCF)” are parsed without losing the amount.
- Added a regression test for the M&S FY2026 page-120 layout.

Verification: fixture-backed automated suite 100/100 passed. Real production API and Chromium verification are pending deployment of this revision. OCR uses a visible page-level marker, not a false claim of exact word-level highlighting on a scanned image.