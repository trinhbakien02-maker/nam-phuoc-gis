# Sprint D1 — Mock authorization and role-matrix tests

**Status:** Implemented as browser-local test scaffolding only.
**Data:** Synthetic identities and project membership only.
**Security boundary:** This is not server-side authorization and must not be used to protect a hosted API.

## Included
- A pure authorization policy that separates session validity from active project membership.
- Five provisional roles from the D0 proposal.
- Deny-by-default behavior for missing/expired sessions, inactive membership, mismatched subject/project, unknown roles and unknown actions.
- Playwright coverage for role permissions and the rule that a device ID is not an authentication factor.

## Explicit exclusions
- No real identity provider, sign-in screen, tokens, cookies or credentials.
- No network transport, server, cloud project or billing.
- No connection to the production field UI.
- No personal or household data.

## Acceptance boundary
A passing D1 suite demonstrates only that the local policy helper follows its test matrix. It does not demonstrate API security, database row-level security, session management or production readiness. The five-role matrix remains provisional until approved by the project owner.
