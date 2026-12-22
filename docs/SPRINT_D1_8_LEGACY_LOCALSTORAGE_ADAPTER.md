# Sprint D1.8 — Legacy LocalStorage Adapter

**Status:** isolated adapter and synthetic tests added. The primary UI is not wired to this adapter; its existing persistence behavior is unchanged.

## Exact legacy contract

- Records: `np27_gis_v12`
- Households: `np27_gis_v12_households`
- Folders: `np27_gis_v12_folders`

The adapter preserves record/household object fields and folder labels as supplied. Missing keys read as the same empty defaults used by the app. Malformed JSON or invalid shapes are rejected rather than silently replaced.

## Write safety

- Validates all three arrays and identifiers before writing.
- Serializes all values before the first write.
- Captures the previous values and attempts to roll back keys already written if a later `setItem` fails.
- Reports rollback failure distinctly; localStorage does not provide a multi-key transaction, so this is best-effort recovery, not an atomic transaction guarantee.

## Tests

Synthetic tests cover exact-key reads, nested record/household fields, thumbnail data URLs, three-key writes, malformed-source preservation, invalid snapshot rejection and rollback after a simulated quota failure.

## Limits / next gates

- This adapter is not yet wired to `index.html`.
- Do not use it to rewrite real user data before backup and explicit operator confirmation.
- IndexedDB snapshot/media parity, browser restart/offline tests and device validation remain outstanding.
