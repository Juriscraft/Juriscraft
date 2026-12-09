# JurisCraft ID and certificate system report

**Status:** Existing credential system preserved; public verification and QR route retained.

## Credential identifiers

Student IDs use `student_ids.id_number` and `student_ids.verify_token`. Certificates use `certificates.certificate_number` and `certificates.verify_token`. The live database has unique constraints for each identifier class. A duplicate audit returned no duplicate values before this batch.

The current live dataset has three active student IDs and one active certificate. The certificate row uses certificate number `JC-CERT-2026-47912`. Existing identifiers and records were not rewritten.

## QR and public verification

The existing QR renderer encodes the same-origin `#verify/<token>` URL. ID cards and certificates render their QR inside the existing card/certificate markup, and the print flow prints the already-rendered markup so the verification reference remains consistent on screen and in the saved print/PDF path.

Public verification calls only `verify_student_id` and `verify_certificate`. It exposes minimum authenticity fields and does not expose private student data.

## Legacy path and limitations

The existing certificate display and print path remains the legacy-compatible path for current records. Revocation and expiry behavior is limited to statuses and validity fields that the connected backend actually returns. The PDF download-consistency test and authenticated credential rendering test are BLOCKED without a real signed-in session.
