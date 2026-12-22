# Sprint D1.16 — Acceptance Gate Scale and Privacy

**Status:** synthetic scale/privacy test added; CI pending.

## Test profile
- 5,000 synthetic records and 5,000 synthetic household entries.
- Each record contains synthetic GPS, image data URL and a private-note sentinel.
- Run the read-only Data Acceptance Gate and measure elapsed browser execution time.
- Assert the report contains counts and classifications but not raw GPS fields or private-note sentinel values.

## Acceptance checks
- Clean 5,000-record snapshot reaches `ready_for_operator_confirmation`.
- Counts match the synthetic fixture.
- No review items or structural errors.
- Report does not expose raw record contents.
- Execution completes under a generous 5-second browser-side threshold.

## Limits
- This is a browser-run synthetic benchmark, not a guarantee for every device or browser.
- Does not measure photo decoding, backup serialization or actual migration throughput.
- No real household data is read or written; no storage migration or UI integration occurs.
