# JurisCraft student verification implementation

**Status:** Public verification contract preserved; frontend/auth/navigation batch verified. Full application and admin-history workflow remains unclaimed pending authenticated evidence.

## Existing verified flow

The public route is `#verify/<token>`. The client sends the token only to `verify_student_id(p_token)`, a security-definer RPC already present in Supabase. The response is limited to the student ID number, card type, status, issue date, validity date, student name, and verification token. It does not select phone, email, address, documents, academic records, or profile contact data.

Student ID numbers and verification tokens are protected by existing unique indexes. The live project currently contains three active `llb_student` rows with distinct IDs and tokens. No production record was changed.

## Status handling

The current renderer treats an active record beyond `valid_until` as expired at verification time. Other backend statuses are displayed as returned by the RPC. The UI does not invent a database status or write an update from the anonymous route.

## Work still requiring real authenticated evidence

The student application form, reviewer identity, correction requests, complete verification history, and unauthorized admin transition tests are not marked complete in this checkpoint. They require a signed-in student and admin session against the connected project. Any later implementation must use the existing status values and additive audit records.

## Acceptance evidence

Static checks passed for the route, both RPC names, token-based URL generation, and absence of new migration files. Public invalid-token behavior is implemented as a non-match message. Authenticated student/admin checks are BLOCKED because no real session was available in the sandbox browser.
