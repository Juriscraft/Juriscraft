# JLSC Central Cabinet profile workflow

## Field consent aur public display

Central Cabinet ke 10 office pages stable designation codes (`JLSC-01` se `JLSC-10`) use karte hain. Admin har public field ka alag private draft bana sakta hai. Office-holder consent deta hai. Drafting Admin se mukhtalif Admin review karta hai. Publication ke liye alag explicit action hai.

Public page sirf ek current, unique national assignment ka published profile dikhata hai. Text HTML ke bajaye text nodes se render hota hai. Public response mein account IDs, assignment IDs, field-version IDs, assignment-sourced titles, consent records ya review metadata nahi aata. Duplicate ya non-current assignment par profile chhupa rehta hai.

Portrait private Storage bucket mein rehta hai. Public endpoint sirf published portrait ke liye signed URL deta hai. Site ke portrait links 5 minute mein expire hote hain. Pehle dekha ya download kiya hua content wapas nahi liya ja sakta.

## Data access aur controls

Migration additive hai. Koi person, assignment, profile value ya photo seed nahi hoti. Admin workflow records dekh sakta hai. Holder ko sirf current consent request aur wahi versions dikhte hain jin par usne khud consent diya. Unsent drafts aur unrelated historical versions hidden rehte hain. Consent dene wala appointment khatam hone ke baad bhi apna record dekh aur consent withdraw kar sakta hai.

Authenticated RPCs assignment row ko field-version row se pehle lock karte hain. Is se concurrent consent, review aur draft updates ka lock order ek jaisa rehta hai. New draft purane unreviewed version ki consent/approval carry forward nahi karta.

## Validation

- `npm run build` successful raha.
- `npm test`: 52 tests pass, 0 fail.
- Edge Function strict TypeScript check pass hua.
- Migration ke 38 top-level SQL statements grammar parser se pass hue.
- JavaScript syntax checks aur `git diff --check` pass hue.
- Supabase par migration ya Edge Function deploy nahi ki gayi.

## Supabase deployment gate

Application config mein Supabase ref `uvldpkeomlzzhivfvkef` hai. Connected Supabase project list mein ref `beqxitugfvasrdlvugvo` aaya. Ghalat project par changes rokne ke liye remote deployment nahi ki.

Deployment se pehle intended project ko reconnect karein aur ref match karein. JLSC governance/privacy policy ki formal sign-off bhi release se pehle alag se darkar hai.

## Git branch

`feature/jlsc-office-profiles-20261212`
