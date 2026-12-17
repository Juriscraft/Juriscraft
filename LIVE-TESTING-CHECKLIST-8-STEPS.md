# Juriscraft — 8-Step Live Testing Checklist (Roman Urdu)

Har step mein 3 cheezein hain: **1) Kya test karna hai**, **2) Aam errors jo reh jate hain**, **3) Verification tareeqa**.
Test hamesha **incognito window** mein karein, aur kam az kam aik real mobile par bhi.
Site: https://juriscraftpakistan.com

---

## Step 0 (Pehle yeh karein) — Deployment ki tayyari

Supabase SQL Editor mein yeh migrations **is tarteeb se** chalayen (jo pehle chal chuki hain unhein dobara chalana safe hai, kyun ke zyadatar `if not exists` / `create or replace` use karti hain, phir bhi pehle backup lein):

1. `supabase/migrations/20261214210000_jlsc_unified_registration_and_recruitment.sql`
2. `supabase/migrations/20261214210100_jlsc_applicant_document_uploads.sql`
3. `supabase/migrations/20261217010000_jlsc_public_application_tracker.sql`
4. `supabase/migrations/20261217120000_identity_verification_and_institution_approval.sql`

Is zip mein sab se nayi migration yehi 4th file hai (Google OAuth complete-profile columns, `institutions`, `identity_verifications`, idverify/instapprove panels).

**Warning:** `session_attendance`, `webinar_attendance` tables aur `jc_admin_verify_attendance` RPC ka koi migration is zip mein **nahi** hai. Agar yeh live database mein pehle se bane hue hain toh theek, warna Attendance & Timetable system chalne se pehle unki SQL alag se chalani paregi. Supabase mein `Table Editor` kholkar in teeno ka wujood check karein.

---

## Step 1 — Login, Signup aur Google OAuth

**1. Kya test karna hai**
- Email login/signup, logout, password reset email
- Google OAuth login, phir "Complete your profile" screen (father's name, CNIC, WhatsApp, institution)
- Institution search aur student card upload
- Lawyer face-liveness capture

**2. Aam errors**
- Google OAuth redirect URL Supabase / Google Console mein live domain ke liye add na hona (`redirect_uri_mismatch`)
- Complete-profile baar baar dikhna (`profile_completed` flag save na hona)
- Camera permission block (HTTPS ya browser permission ki wajah se)
- Reset email spam mein jana ya SMTP set na hona
- Purani login session cache ki wajah se stale role dikhna

**3. Verification**
- Naya Google account se login karein, profile complete karein, logout/login dobara karein: profile screen dobara **nahi** aani chahiye
- Supabase `profiles` table mein us user ki row mein naye columns bhare hon
- Liveness selfie `identity_verifications` table mein aaye
- Browser console (F12) mein koi red error na ho

---

## Step 2 — Forms aur File Uploads

**1. Kya test karna hai**
- JLSC Registration form (CV, certificates, projects upload), contact form, feedback form
- Poster / banner save (admin, 30 MB tak) aur uska public URL
- Private documents ka signed-URL se khulna (CV / certificates)

**2. Aam errors**
- Storage bucket policy ghalat hona (`jlsc-applicant-documents` private, `site-assets` public)
- File size / format validation ka server aur browser mein alag hona
- Required field khali hone par bhi submit ho jana
- Signed URL 300 seconds baad expire hona (yeh normal hai, dobara click par naya banna chahiye)
- Admin poster save karne ke baad `is_active` off rehna

**3. Verification**
- Test application submit karein, reference code milna chahiye
- Supabase Storage mein file sahi folder (`userId/submissionId/...`) mein ho
- Admin review mein "View / Download CV" naya signed link de
- Poster save karke public page par image dikhe

---

## Step 3 — Admin Panels (idverify, instapprove, Attendance, JLSC admin)

**1. Kya test karna hai**
- Admin login, har panel ka khulna: Identity Verifications, Institution Approvals, Attendance, JLSC governance/appointments
- Approve / reject actions aur notifications
- Non-admin user ka in panels tak na pahunchna

**2. Aam errors**
- RLS policy ki wajah se admin ko khali list dikhna
- Role cache hona (admin banane ke baad logout/login ke baghair panel na khulna)
- RPC par permission error (`permission denied for function`)
- Approve karne par page refresh ke baghair status na badalna

**3. Verification**
- Admin account se aik record approve aur aik reject karein, phir database row dekhein
- Normal student account se panel ka URL kholein: access **block** hona chahiye
- Supabase Logs > API mein 401/403 ka ghair mutawaqe pattern na ho

---

## Step 4 — Payments

**1. Kya test karna hai**
- Course payment receipt upload, admin approval, enrolment activate hona
- Pricing page ke figures

**2. Aam errors**
- Receipt bucket ke signed URL ka expire hona
- Payment approve hone par bhi course access na milna
- Duplicate submissions, ghalat amount / currency

**3. Verification**
- Aik test payment end-to-end karein (submit, approve, course access)
- Rejected payment par user ko wazeh message mile
- Agar online gateway use ho rahi hai toh pehle sandbox mode mein test karein

---

## Step 5 — Mobile View aur Browsers

**1. Kya test karna hai**
- Home, JLSC page (`/law-students-councils`), registration, login, admin panel — 360px, 390px, tablet par
- Chrome, Safari (iPhone), Firefox
- Urdu (Nastaliq) text ka sahi dikhna

**2. Aam errors**
- Horizontal scroll, buttons ka overlap, sidebar drawer na khulna
- Sticky header form ko dhak le
- Urdu font load na hona, line-height ki wajah se text kat jana
- Safari mein date input / camera ka alag behave karna

**3. Verification**
- Chrome DevTools device mode + aik real phone
- Har page par left-right scroll na ho, sab buttons tap ho saken
- Screenshots lein aur Bug Summary mein note karein

---

## Step 6 — Speed, Caching aur PWA

**1. Kya test karna hai**
- Lighthouse / PageSpeed score (mobile)
- Service worker (`sw.js`), offline page, bundle loading
- Naya deploy hone ke baad users ko naya version milna

**2. Aam errors**
- Purana `sw.js` cache naye bundle ko rok de (users ko purani site dikhe)
- Bari images / `app-bundle.js` (lagbhag 2.5 MB) ki wajah se slow load
- Fonts ka late load hona
- Vercel / CDN cache purana HTML de

**3. Verification**
- DevTools > Application > Service Workers > "Update" aur "Unregister" se test, phir Ctrl+Shift+R
- Network tab mein bundle 200 aaye aur sahi size ho
- PageSpeed mobile score note karein; pehle aur baad ka muqabla karein

---

## Step 7 — Broken Links, SEO aur Security

**1. Kya test karna hai**
- Tamam menu aur footer links, `/jlsc/<office>` ke 10 national office pages, `sitemap.xml`, `robots.txt`
- HTTPS, security headers, RLS, API keys ka expose na hona
- Private storage buckets ka direct link se na khulna

**2. Aam errors**
- 404 / purane redirects, sitemap mein missing page
- Canonical URL ghalat
- Service-role key ya secret front-end code mein ghus jana
- Public bucket mein private document

**3. Verification**
- Broken-link checker (jaise Screaming Frog ya online tool) chalayen
- securityheaders.com par domain check karein
- Logout hokar private file ka URL kholein: access denied aana chahiye
- Browser source mein `service_role` ka lafz search karein: nahi milna chahiye

---

## Step 8 — Server Logs, Email Alerts aur Edge Functions

**1. Kya test karna hai**
- Supabase Logs (API, Auth, Edge Functions, Postgres), Vercel logs
- Edge functions: `jlsc-cabinet-elections`, `jlsc-workflow`, `legal-tools`, `ai-services`, `pakistan-code-pdf-proxy`
- Email alerts (registration confirmation, notifications)
- Cloudflare Turnstile (CAPTCHA) ka chalna

**2. Aam errors**
- Edge function deploy na hona ya secrets (`TURNSTILE_SECRET_KEY` waghera) set na hona
- API failures par user ko khali ya generic error dikhna
- Email provider ki limit ya SPF/DKIM na hona
- Cron / scheduled jobs ka na chalna

**3. Verification**
- 24 ghante tak logs mein 4xx/5xx ka count dekhein
- Har edge function ko aik dafa live trigger karein aur response check karein
- Test email apne inbox aur spam dono mein dekhein

---

## Bug-Tracking Summary (is table ko bharein)

| # | Tareekh | Step | Page / Feature | Error ki tafseel | Kya hona chahiye tha | Severity (High/Med/Low) | Screenshot / Log link | Status (Open/Fixed/Verified) | Fix ke baad dobara test |
|---|---------|------|----------------|------------------|----------------------|-------------------------|-----------------------|------------------------------|-------------------------|
| 1 | | | | | | | | | |
| 2 | | | | | | | | | |
| 3 | | | | | | | | | |

**Rules:**
- **High:** login, payment, data loss, security — foran fix
- **Medium:** feature kharab lekin workaround mojood
- **Low:** design / text ki chhoti ghalti
- Har fix ke baad wohi step dobara chalayen aur status **Verified** tab karein jab 2 alag devices par theek ho.
- Agar purana error dobara aaye toh usi row mein "Regression" likhein aur tareekh daal dein.
