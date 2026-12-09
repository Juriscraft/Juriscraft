# JurisCraft certificate and Student ID design system

**Status:** Existing design implementation retained and documented.

## Shared identity

The design uses the configured JurisCraft logo, site title, official seal, and director signature when those site settings are available. The fallback mark uses the configured site title initial. The visual palette uses navy `#102A52` and gold `#C9A24B`, with a restrained white surface and existing JurisCraft typography.

## Student ID

The ID card uses a fixed CR80-style ratio. It includes the student name, card type, stable ID number, issue/validity information, branding, and a QR verification slot. The QR points to the public verification route and is not a direct storage or database URL.

## Certificate

The certificate uses a fixed A4-landscape ratio. It includes the title, recipient, certificate number, issue date, verification URL, QR code, signature slot, and official seal slot. The same markup is used for preview, display, and print to avoid layout drift.

## Preservation rules

Branding proportions are controlled by existing `site_settings` fields. No new asset bucket or logo variant was introduced. A future authenticated QA pass must inspect the designs at desktop and mobile widths and verify the actual QR payload against the displayed token.
