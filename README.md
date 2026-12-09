JurisCraft AI ⚖️

A personal legal workspace for Pakistani legal practice — case management, AI-assisted research and drafting, a Pakistan legal library, teaching tools and publications, in one place.

🚧 Under active development. Built in small, tested phases — nothing is called finished until it has been exercised.

What it is

JurisCraft AI brings the day-to-day work of a legal practitioner and teacher into a single, disciplined workspace:

Case Management — matters, hearings, parties, notes and documents
Pakistan Legal Library — Constitution, Acts, ordinances and case law, sourced and dated
AI Legal Research & Analyzer — summaries and issue-spotting, with every citation marked verified or unverified
Drafting Studio — notices, petitions, affidavits and agreements from templates
Teaching — courses, lessons and quizzes
Publications — articles, commentary and research notes
How it is built
Layer	Choice
Frontend	Static HTML/CSS/JS, no build step
Backend	Supabase — Auth, Postgres, Storage, Edge Functions
Access control	Postgres Row Level Security on every table
AI	Called only from server-side Edge Functions, never from the browser
Principles
Security lives in the database. Hiding a button is a convenience; Row Level Security is the real boundary.
No secrets in the browser. Only the public anon key ships to the client.
Additive changes only. Database migrations are reviewed and run manually — never auto-applied, never destructive.
No invented law. The library holds only verified sources; AI output that cannot be matched to it is visibly flagged.
Roadmap
Core shell — authentication and dashboard (in progress)
Case Management, notes and tasks
Drafting Studio
AI document analyzer
Pakistan Legal Library
Publications
Teaching and student access
Roles and audit log

Personal legal workspace · Built with Supabase 
# Legal Content JSON Template — field reference

Feed data in this shape to `/api/import-legal-content.js` instead of uploading PDFs/Word
files. Every field below is exactly what the validator (`/api/_lib/validate-legal-content.js`)
checks and exactly what already exists in your Supabase schema — nothing invented.

**Top-level object** has up to 7 arrays, all optional, processed in this order (because later
ones can reference earlier ones):

```
practice_areas → statutes → statute_sections → bail_categories → grounds_library → case_law_references → court_checklists
```

## Cross-referencing new rows (`temp_id` / `*_ref`)

A new row that other new rows in the *same* JSON file need to point at gives itself a
`temp_id` (any string you pick, must be unique in the file — e.g. `"st_crpc"`). Rows that
belong to it then use the matching `*_ref` field (e.g. `"statute_ref": "st_crpc"`).

If instead you want to attach new rows to something that **already exists** in the database,
skip `temp_id`/`*_ref` and give the real UUID directly (e.g. `"statute_id": "<uuid>"`).

## practice_areas
| field | required? | type | notes |
|---|---|---|---|
| temp_id | only if referenced elsewhere | string | unique in file |
| name | **required** | string | |
| description | optional | string | |
| sort_order | optional | number | |

## statutes
| field | required? | type | notes |
|---|---|---|---|
| temp_id | only if referenced elsewhere | string | |
| name | **required** | string | full Act name |
| jurisdiction | **required** | string | e.g. "Federal", "Punjab", "Sindh" |
| short_name | optional | string | defaults to `name` if omitted |
| year | optional | number | |
| source_url | optional | string | link to the official text |

## statute_sections — **this is "section number, title, description"**
| field | required? | type | notes |
|---|---|---|---|
| statute_ref **or** statute_id | **required (one)** | string | which statute this section belongs to |
| section_number | **required** | string/number | e.g. `"497"`, `"302-A"` |
| heading | **required** | string | the section's title |
| offence_description | optional | string | the description/body text |
| punishment | optional | string | |
| bailable / cognizable / compoundable | optional | boolean | |
| source_citation | optional | string | e.g. `"Cr.P.C 1898, s.497"` |

## bail_categories
| field | required? | type | notes |
|---|---|---|---|
| temp_id | only if referenced elsewhere | string | |
| name | **required** | string | |
| statutory_basis | **required** | string | |
| required_fields | optional | array of strings | fields a drafting form for this category needs |
| grounds_template | optional | string | |
| sort_order | optional | number | |

## grounds_library
| field | required? | type | notes |
|---|---|---|---|
| bail_category_ref **or** bail_category_id | **required (one)** | string | |
| ground_text | **required** | string | |
| source_citation | optional | string | |
| source_url | optional | string | |
| sort_order | optional | number | |

## case_law_references
| field | required? | type | notes |
|---|---|---|---|
| case_title **or** citation_text | **required (at least one)** | string | |
| court | optional | string | |
| year | optional | number | |
| source_url | optional | string | |
| bail_category_ref **or** bail_category_id | optional | string | link to a bail category if relevant |

## court_checklists
Courts and document types are **not** created by this template — they must already exist.
| field | required? | type | notes |
|---|---|---|---|
| document_type_id | **required** | string (existing UUID) | |
| court_id | **required** | string (existing UUID) | |
| item_text | **required** | string | |
| rule_reference | optional | string | |
| is_mandatory | optional | boolean | |
| sort_order | optional | number | |

## What you do NOT control from this JSON
`verification_status` is never read from your JSON — every imported row is always written as
`not_yet_verified`. You (or whoever is responsible) still click **"Mark verified"** on each
row inside Legal Content Management after checking it against the real law/report. This is
the same rule every other write path in this app already follows; bulk import only saves the
typing, not the review.

## See also
- `legal-content-template.example.json` — a filled-in example covering every section.
- `/api/import-legal-content.js` — the import endpoint itself.
- `/api/_lib/validate-legal-content.js` — the exact validation rules (all-or-nothing: one bad
  row anywhere rejects the whole file with a full list of problems). # Courses Navigation & Track Pages — Route Map

یہ فائل نئے Courses ڈراپ ڈاؤن مینو، ٹریک صفحات اور ان کی روٹنگ کی مکمل دستاویز ہے۔
(Documentation for the new Courses dropdown menu, track pages, and their routing.)

---

## 1. Updated Files (yeh files is feature ke liye badli gayi hain)

| File | Kya badla |
|---|---|
| `index.html` | `v-track` view block add kiya (6 track panels), har nav bar mein Courses ko dropdown banaya, `courses.html` jaisa link structure |
| `scripts/app-main.js` | `VIEWS` map mein `track` add kiya, `route()` mein `#track/<key>` handling, `TRACK_KEYS`, `DB_TRACK_BY_KEY`, `trkShow()`, `loadTrackCourses()`, `renderTrackCourses()`, `renderPublicCourses()` update |
| `scripts/app-part2.js` | `toggleCoursesNavMenu()` function — Courses dropdown open/close |
| `styles/syllabus.css` | `.trk-*` classes — tabs, hero heading, enroll button, live-courses section, Urdu font styling |
| `courses.html` | Standalone SEO page پر ٹریک لنکس شامل کیے |

---

## 2. Hash Routes (URL Map)

| Route | View ID | Kya dikhta hai |
|---|---|---|
| `#home` | `v-home` | Homepage |
| `#about` | `v-about` | About page |
| `#services` | `v-services` | Services page |
| `#contact` | `v-contact` | Contact page |
| `#courses-public` | `v-courses-public` | Saare published courses (Supabase se, track-wise grouped) |
| `#track/lat` | `v-track` → panel `lat` | LAT — overview + live courses + Enroll |
| `#track/llb` | `v-track` → panel `llb` | LLB |
| `#track/gat` | `v-track` → panel `gat` | GAT |
| `#track/bar-vocational` | `v-track` → panel `bar-vocational` | Bar Vocational Course |
| `#track/llm` | `v-track` → panel `llm` | LLM |
| `#track/phd-law` | `v-track` → panel `phd-law` | PhD Law |
| `#login` / `#signup` | `v-login` / `v-signup` | Auth |
| `#dashboard/<panel>` | `v-app` | Logged-in workspace |
| `#verify/<token>` | `v-verify` | Certificate/ID verification |

---

## 3. Track Key ↔ Supabase Enum Mapping

Nav/route keys (`TRACK_KEYS`) aur database ke asal `track_type` enum ki values alag hain —
`DB_TRACK_BY_KEY` dono ko jorta hai:

| Nav Key (route mein) | Supabase enum value | Label (EN) | Label (UR) |
|---|---|---|---|
| `lat` | `lat` | LAT | لیٹ |
| `llb` | `llb_course` | LL.B Course | ایل ایل بی |
| `gat` | `gat` | GAT | گیٹ |
| `bar-vocational` | `judiciary_prep` | Bar Vocational Course | بار وکیشنل کورس |
| `llm` | `llm` | LL.M | ایل ایل ایم |
| `phd-law` | `phd_law` | PhD Law | پی ایچ ڈی لا |

> **Note:** `judiciary_prep` is the existing DB enum value being used/labelled as the
> "Bar Vocational Course" track in the UI — the database enum itself was not changed.

---

## 4. Key JS Functions (scripts/app-main.js)

| Function | Kaam |
|---|---|
| `route()` | Hash parhta hai, sahi view dikhata hai |
| `trkShow(key)` | Track tab switch karta hai + `loadTrackCourses` call karta hai |
| `loadTrackCourses(key)` | Supabase se us track ke published courses laata hai (cached per key) |
| `renderTrackCourses(box, items)` | Live courses ko card list mein render karta hai |
| `renderPublicCourses()` | `#courses-public` par saare courses track-wise, har group ke saath "View syllabus & enroll" link |
| `trackLabel(t)` | Enum value → human label |
| `groupCoursesByTrack(list)` | Flat course list → track-ordered groups |

## 5. Key JS Functions (scripts/app-part2.js)

| Function | Kaam |
|---|---|
| `toggleCoursesNavMenu(e, suffix)` | Courses dropdown open/close (suffix se har nav-bar copy independent hai) |
| `togglePubNavMenu(e)` | Publications dropdown (pehle se maujood) |

---

## 6. Page Structure (har track panel ke andar)

```
trk-hero (bilingual heading: EN + UR)
  ↓
syl-content-wrap (TOC + syllabus sections — purani syllabus-*.html se liya gaya)
  ↓
trk-live-section "Available Courses — دستیاب کورسز"
  → Supabase se us track ke published courses (dynamic)
  ↓
trk-enroll-cta
  → "Sign Up to Enroll" button (EN + UR) → #signup
```

---

## 7. Applying These Files to Your Own Project

Agar aap in files ko apne existing project mein manually paste karna chahte hain
(is zip ko pura replace karne ke bajaye), to seedha neeche wala tareeqa istemal karein:

1. Har file ka naam neeche diye "Updated Files" section mein wahi hai jo aap ke
   project mein hai — seedha overwrite kar dein (poori file replace karein, patch nahi).
2. Order ka koi masla nahi — saari files independent hain, kisi khaas sequence mein
   paste karne ki zaroorat nahi.
3. `styles/syllabus.css` pehli dafa link ho rahi hai — agar aap ke `index.html`
   mein pehle se `<link rel="stylesheet" href="/styles/syllabus.css">` nahi hai,
   to woh is naye `index.html` mein shamil hai, lekin agar aap sirf CSS file
   update kar rahe hain to apne `index.html` mein yeh line khud add karni hogi:
   ```html
   <link rel="stylesheet" href="/styles/syllabus.css"> # Courses Navigation & Track Pages — Route Map

یہ فائل نئے Courses ڈراپ ڈاؤن مینو، ٹریک صفحات اور ان کی روٹنگ کی مکمل دستاویز ہے۔
(Documentation for the new Courses dropdown menu, track pages, and their routing.)

---

## 0. Audit Fixes (latest update — internal-link bug, SEO, live sync)

### 🐛 Bug found & fixed: TOC/prep-tip links sent users to the homepage
Every track page has its own Table of Contents and in-page links (e.g. `#lat-overview`,
`#gat-marks`, `#llb-sem3`, `#bvc-exam`, preparation-tip anchors). Because `route()` only
recognized hashes listed in `VIEWS`, clicking any of these was treated as an unknown route
and silently redirected the reader to the **homepage** — away from the very page/section
they were reading.

**Fix (`scripts/app-main.js`, inside `route()`):** a same-page anchor guard now runs before
the view-switch logic. If the hash isn't a known view AND an element with that id actually
exists in the document, it's a same-page jump — the browser scrolls to it natively and the
current view is left untouched. If the id exists but its track panel is hidden (a bookmarked
or shared link straight to `#lat-english` without visiting the track page first), the guard
opens the track view, switches to the right tab, then scrolls — so the link always lands
somewhere real, external sites included (no more drop to home).

Every link inside the six track panels was audited: all TOC/prep-tip/exam-format anchors
point at real `id`s inside the same panel (51 unique ids checked, zero duplicates, zero
dangling targets). The only `https://` links on these pages are the official HEC
(`hec.gov.pk`) and NTS (`nts.org.pk`) registration links, both intentionally external with
`target="_blank" rel="noopener"`.

### 🔎 SEO: dedicated crawlable pages per track
Hash routes (`#track/lat`, etc.) are invisible to search engine crawlers — only
`/courses` existed as an indexable URL. Added:
- `courses/lat.html`, `courses/llb.html`, `courses/gat.html`,
  `courses/bar-vocational.html`, `courses/llm.html`, `courses/phd-law.html` — each with
  its own `<title>`, meta description, canonical URL, Open Graph tags, Course JSON-LD, and
  cross-links to the other five tracks. Each page auto-redirects (`location.replace`) a
  JS-enabled visitor straight into the live `#track/<key>` SPA view, so crawlers/no-JS
  clients see real indexable content while real visitors land on the live, Supabase-backed
  page — never two different versions of the same page.
- `vercel.json` — rewrites for `/courses/lat`, `/courses/llb`, `/courses/gat`,
  `/courses/bar-vocational`, `/courses/llm`, `/courses/phd-law`.
- `sitemap.xml` — all six URLs added (priority 0.7, monthly).
- `courses.html`'s track links now point at `/courses/<key>` (crawlable) instead of
  `/#track/<key>` (hash-only, not indexable) — the in-app dropdown still correctly uses the
  hash route since that's the live SPA view.
- `trkShow()` now also sets `document.title` per track inside the SPA, so a tab/bookmark
  made from inside the app shows a meaningful title instead of the generic site title.

### 🔄 Frontend ↔ Backend sync: public courses now update live
`initRealtimeSync()` only ever ran for signed-in sessions, so anonymous visitors browsing
`#courses-public` or any `#track/<key>` page never saw an admin's publish/edit/unpublish
until they manually reloaded. Added `initPublicCoursesSync()` — a Supabase Realtime
subscription on the `courses` table that runs for every visitor, logged in or not. On any
change it clears the per-track course cache and, if the visitor is currently on
`#courses-public` or a `#track/<key>` page, re-renders it immediately — so what the backend
has and what the visitor sees never drift out of sync.

---

## 1. Updated Files (yeh files is feature ke liye badli gayi hain)

| File | Kya badla |
|---|---|
| `index.html` | `v-track` view block add kiya (6 track panels), har nav bar mein Courses ko dropdown banaya, `courses.html` jaisa link structure |
| `scripts/app-main.js` | `VIEWS` map mein `track` add kiya, `route()` mein `#track/<key>` handling, `TRACK_KEYS`, `DB_TRACK_BY_KEY`, `trkShow()`, `loadTrackCourses()`, `renderTrackCourses()`, `renderPublicCourses()` update |
| `scripts/app-part2.js` | `toggleCoursesNavMenu()` function — Courses dropdown open/close |
| `styles/syllabus.css` | `.trk-*` classes — tabs, hero heading, enroll button, live-courses section, Urdu font styling |
| `courses.html` | Standalone SEO page پر ٹریک لنکس شامل کیے |

---

## 2. Hash Routes (URL Map)

| Route | View ID | Kya dikhta hai |
|---|---|---|
| `#home` | `v-home` | Homepage |
| `#about` | `v-about` | About page |
| `#services` | `v-services` | Services page |
| `#contact` | `v-contact` | Contact page |
| `#courses-public` | `v-courses-public` | Saare published courses (Supabase se, track-wise grouped) |
| `#track/lat` | `v-track` → panel `lat` | LAT — overview + live courses + Enroll |
| `#track/llb` | `v-track` → panel `llb` | LLB |
| `#track/gat` | `v-track` → panel `gat` | GAT |
| `#track/bar-vocational` | `v-track` → panel `bar-vocational` | Bar Vocational Course |
| `#track/llm` | `v-track` → panel `llm` | LLM |
| `#track/phd-law` | `v-track` → panel `phd-law` | PhD Law |
| `#login` / `#signup` | `v-login` / `v-signup` | Auth |
| `#dashboard/<panel>` | `v-app` | Logged-in workspace |
| `#verify/<token>` | `v-verify` | Certificate/ID verification |

---

## 3. Track Key ↔ Supabase Enum Mapping

Nav/route keys (`TRACK_KEYS`) aur database ke asal `track_type` enum ki values alag hain —
`DB_TRACK_BY_KEY` dono ko jorta hai:

| Nav Key (route mein) | Supabase enum value | Label (EN) | Label (UR) |
|---|---|---|---|
| `lat` | `lat` | LAT | لیٹ |
| `llb` | `llb_course` | LL.B Course | ایل ایل بی |
| `gat` | `gat` | GAT | گیٹ |
| `bar-vocational` | `judiciary_prep` | Bar Vocational Course | بار وکیشنل کورس |
| `llm` | `llm` | LL.M | ایل ایل ایم |
| `phd-law` | `phd_law` | PhD Law | پی ایچ ڈی لا |

> **Note:** `judiciary_prep` is the existing DB enum value being used/labelled as the
> "Bar Vocational Course" track in the UI — the database enum itself was not changed.

---

## 4. Key JS Functions (scripts/app-main.js)

| Function | Kaam |
|---|---|
| `route()` | Hash parhta hai, sahi view dikhata hai |
| `trkShow(key)` | Track tab switch karta hai + `loadTrackCourses` call karta hai |
| `loadTrackCourses(key)` | Supabase se us track ke published courses laata hai (cached per key) |
| `renderTrackCourses(box, items)` | Live courses ko card list mein render karta hai |
| `renderPublicCourses()` | `#courses-public` par saare courses track-wise, har group ke saath "View syllabus & enroll" link |
| `trackLabel(t)` | Enum value → human label |
| `groupCoursesByTrack(list)` | Flat course list → track-ordered groups |

## 5. Key JS Functions (scripts/app-part2.js)

| Function | Kaam |
|---|---|
| `toggleCoursesNavMenu(e, suffix)` | Courses dropdown open/close (suffix se har nav-bar copy independent hai) |
| `togglePubNavMenu(e)` | Publications dropdown (pehle se maujood) |

---

## 6. Page Structure (har track panel ke andar)

```
trk-hero (bilingual heading: EN + UR)
  ↓
syl-content-wrap (TOC + syllabus sections — purani syllabus-*.html se liya gaya)
  ↓
trk-live-section "Available Courses — دستیاب کورسز"
  → Supabase se us track ke published courses (dynamic)
  ↓
trk-enroll-cta
  → "Sign Up to Enroll" button (EN + UR) → #signup
```

---

## 7. Applying These Files to Your Own Project

Agar aap in files ko apne existing project mein manually paste karna chahte hain
(is zip ko pura replace karne ke bajaye), to seedha neeche wala tareeqa istemal karein:

1. Har file ka naam neeche diye "Updated Files" section mein wahi hai jo aap ke
   project mein hai — seedha overwrite kar dein (poori file replace karein, patch nahi).
2. Order ka koi masla nahi — saari files independent hain, kisi khaas sequence mein
   paste karne ki zaroorat nahi.
3. `styles/syllabus.css` pehli dafa link ho rahi hai — agar aap ke `index.html`
   mein pehle se `<link rel="stylesheet" href="/styles/syllabus.css">` nahi hai,
   to woh is naye `index.html` mein shamil hai, lekin agar aap sirf CSS file
   update kar rahe hain to apne `index.html` mein yeh line khud add karni hogi:
   ```html
   <link rel="stylesheet" href="/styles/syllabus.css">
   ```
   ```
