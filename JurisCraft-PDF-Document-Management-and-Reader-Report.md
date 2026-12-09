# JurisCraft PDF document management and reader report

**Status:** Existing private storage boundaries preserved; integrated reader work is not claimed complete.

## Existing storage

Lecture-note files use the private `lecture-notes-files` bucket and the `lecture_notes` table. Access is controlled by the existing enrollment, webinar, role, batch, and published-status checks. Owner/admin document records use the existing private document storage contract. Private receipts remain in private storage and are not exposed by this batch.

Existing annotation tables include private `library_notes` and `notes` systems. No public bucket, signed-link policy, or document table was added.

## Reader scope still outstanding

The required integrated PDF workflow includes authorized upload, metadata and file validation, signed/private access distinction, page navigation, zoom, search, text selection, highlights, private notes, download/print policy, responsive rendering, and an OCR limitation message. Those flows need a dedicated frontend batch with real enrolled-student and admin sessions. They are BLOCKED here rather than represented by a mock reader.

## Security boundary

The current batch does not change storage policies or generate public document links. Original files remain preserved by the existing storage paths.
