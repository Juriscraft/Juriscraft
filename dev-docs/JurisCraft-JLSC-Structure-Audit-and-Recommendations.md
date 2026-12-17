# JLSC Students Councils — Structure Audit aur Recommendations

**Audit date:** 11 December 2026  
**Scope:** Public JLSC frontend, current selector behavior, existing JurisCraft workspace roles, existing governance blueprint, backend boundaries aur future product structure.

## Executive decision

JLSC ka current page ek achi **public concept and governance presentation** hai, lekin abhi complete council product nahi hai. Province, district, institution aur society selectors presentation controls hain. Woh real council records, memberships ya approved office bearers load nahi karte. Yeh current implementation ki honest aur sahi boundary hai.

JLSC ko aglay phase mein direct large backend module ke taur par start nahi karna chahiye. Pehle governance decisions, scope model, approval chain aur role matrix freeze honi chahiye. Us ke baad additive data model aur small vertical slice banani chahiye: **one approved unit → one term → one membership workflow → one public directory → one scoped dashboard**.

Existing JurisCraft ke `admin`, `teacher`, `student`, `lawyer`, `staff`, `coordinator`, `moderator` aur `attendee` platform roles ko JLSC designations se replace nahi karna. JLSC ka `National President` ya `Society Secretary` organizational assignment hoga. Is assignment se platform Admin access automatic nahi milna chahiye.

## Current implementation audit

| Area | Current status | Finding |
|---|---|---|
| Public route | **PASS** | `/law-students-councils` exists and has responsive desktop, tablet and mobile evidence. |
| Hierarchy presentation | **PASS** | National, provincial, district/division, institution and society levels are presented. |
| National designations | **PASS** | Designations 1–10 are shown in a fixed order. |
| Public selectors | **PARTIAL** | Four selectors exist, but their options are placeholders after the first selection. |
| Real council directory | **NOT IMPLEMENTED** | No council-unit records are loaded. |
| Membership registration | **NOT IMPLEMENTED** | No application, review or approval workflow exists. |
| Cabinet appointments | **NOT IMPLEMENTED** | No term, appointment, vacancy or office-bearer records exist. |
| Governance documents | **PARTIAL** | Read-only summaries exist. Versioning, approval metadata and document history are not implemented. |
| Society-to-learning links | **NOT IMPLEMENTED** | The page links to existing Courses, Training and Legal Research routes, but does not link approved society activities to Teaching Hub records. |
| Cards and certificates | **NOT IMPLEMENTED** | Existing JurisCraft student IDs and certificates must not be reused without a separate council-card/certificate policy. |
| Private dashboards | **NOT IMPLEMENTED** | No council-member, cabinet, finance, support or audit dashboard exists. |
| Backend schema and RLS | **NOT IMPLEMENTED** | No JLSC tables, policies, RPCs or storage layer were added. |
| Platform role separation | **PASS at design level** | Existing blueprint explicitly separates organizational designation from technical platform role. |

## Product structure recommendation

JLSC ko five connected layers mein divide karna chahiye. Har layer ka apna data boundary, visibility rule aur owner ho.

### 1. Public identity and directory

Yeh layer un visitors ke liye hogi jo JLSC ko samajhna, approved councils dekhna, policy read karna ya public verification karna chahte hain.

Is layer mein yeh records public ho sakte hain:

- approved council unit ka name, level, parent scope aur status;
- published office-bearer name aur designation, agar publication approved ho;
- approved society ya chapter ka public profile;
- published Constitution, Terms, Policies aur SOPs;
- approved public events aur linked learning activities;
- card ya certificate verification ka limited public result.

Private phone numbers, CNIC, identity documents, complaints, finance transactions, internal notes aur unapproved nominations is layer mein kabhi nahi aane chahiye.

### 2. Organizational hierarchy

Hierarchy ko fixed text ya nested selectors ke bajaye records ke taur par model karna chahiye:

```text
JLSC National Unit
  └── Provincial Unit
        └── District / Division Unit
              └── Institution Unit
                    └── Society / Chapter Unit
                          └── Member relationship
```

Har unit ke liye kam az kam yeh fields honi chahiye:

- stable ID;
- level;
- official name;
- parent unit;
- geographic or institution scope;
- lifecycle status;
- public visibility status;
- approval authority;
- created, approved, suspended aur archived timestamps.

Parent approval ke baghair child unit `active` ya `published` nahi honi chahiye. Parent-child relationship ko frontend filtering par depend nahi karna chahiye. RLS aur server-side checks is scope ko enforce karein.

### 3. Terms, cabinets and appointments

Cabinet designation ko unit se direct attach karne ke bajaye term ke andar appointment record ke taur par rakhna chahiye.

```text
Council unit → Term → Designation → Appointment → Person
```

Is model se yeh cases safely handle honge:

- ek designation ka vacant hona;
- interim appointment;
- appointment ka reject ya revoke hona;
- term ka expire hona;
- historical office bearer ko preserve karna;
- ek person ka different units ya terms mein approved assignment.

Har appointment mein scope, start date, end date, appointment method, approval record, status aur audit reference hona chahiye. Term expire hone ke baad person automatically active office bearer nahi rehna chahiye.

National 1–10 designations fixed catalog hon. Provincial aur lower-level designations alag catalog ya scoped designation set hon. National titles ko har level par blind copy karna avoid karein, kyun ke chhoti society mein ten-seat cabinet operationally unnecessary ho sakti hai.

### 4. Membership and approvals

Member aur organization registration ko ek hi form aur ek hi status machine mein mix nahi karna chahiye.

**Member application:**

```text
draft → submitted → identity_review → unit_review → approved → active
                                      └→ rejected
active → expired / suspended / withdrawn
```

**Organization or society application:**

```text
draft → submitted → document_review → parent_review → admin_approval → published
                                      └→ returned / rejected
published → suspended / archived
```

Har transition ke liye actor, reason, timestamp aur evidence reference save hona chahiye. `approved` aur `published` alag states hon. Is se internal approval complete ho sakti hai jab tak public publication abhi pending ho.

### 5. Learning integration

JLSC ko Courses, Webinars, Training, Attendance, Quiz ya Certificates ka duplicate system nahi banana chahiye. JLSC sirf an existing Teaching Hub record ke saath a relationship create kare:

```text
JLSC unit or society → approved learning link → existing course/event
```

Learning link mein organizer, scope, visibility, approval status, attendance requirement aur certificate eligibility honi chahiye. Student enrollment, payment, quiz scoring, attendance evidence aur certificate security existing Teaching Hub rules ke andar rehni chahiye.

## Recommended minimum data model

Existing blueprint mein tables ki list useful hai, lekin first release ke liye bohat wide hai. Phase 1 mein minimum additive model yeh hona chahiye:

| Entity | Purpose | Important boundary |
|---|---|---|
| `council_units` | National se society tak hierarchy | `level`, `parent_unit_id`, status, public visibility |
| `council_terms` | Unit ke office period | start/end, status, approval |
| `council_designations` | Fixed and scoped posts | level, code, display order |
| `council_appointments` | Person ka approved office | person, unit, term, designation, status |
| `council_memberships` | Student ka unit/society relationship | member, unit, category, status, evidence |
| `council_applications` | Member aur unit applications | application type, payload, workflow state |
| `council_documents` | Constitution, terms, policies, SOPs | version, approval, publication, effective date |
| `council_learning_links` | Existing Teaching Hub records ke links | source record, unit, scope, approval |
| `council_audit_log` | Sensitive actions ka immutable trail | actor, action, entity, before/after summary |

Cards, certificates, funds, support cases aur notifications ko Phase 1 schema mein add na karein. Un ke workflows pehle approve hon. Existing `profiles.organization_id` ko JLSC parent unit samajh kar reuse na karein jab tak us ka semantic mapping formally define na ho.

## Access model recommendation

JLSC access ko do dimensions se calculate karna chahiye:

```text
platform role + council assignment + data scope
```

| User | Public data | Private data | Write access |
|---|---|---|---|
| Public visitor | Published units, documents, events, safe verification | None | None |
| Registered student | Own membership, own applications, own cards/certificates | Own private fields | Own draft/application actions |
| Society officer | Society descendants and assigned work | Society members and assigned records | Society-scoped actions only |
| District officer | District descendants | Assigned district records | District approvals within policy |
| Provincial officer | Province descendants | Province-scoped records | Province approvals within policy |
| National officer | National summaries and assigned portfolio | Assigned national records | Portfolio-scoped actions |
| Platform Admin | Full JLSC records | Full authorized access | Technical and governance administration |

Finance officer ko student support case notes nahi milne chahiye. Media officer ko private membership documents nahi milne chahiye. IT/Audit officer ko logs mil sakte hain, lekin un ko unrestricted content editing nahi milni chahiye.

RLS policies mein unit descendants, assignment status, term status aur publication status explicitly check hon. UI se hidden link security nahi hai.

## Frontend information architecture

Current single public page ko Phase 1 mein tod kar bohat saare fake-empty routes banana sahi nahi hoga. Pehle yeh focused structure rakhein:

- `/law-students-councils` — introduction, hierarchy, approved directory entry, latest published documents;
- `/law-students-councils/directory` — published units with level and scope filters;
- `/law-students-councils/units/:slug` — one approved unit profile;
- `/law-students-councils/documents` — versioned public Constitution, Terms, Policies and SOPs;
- `/law-students-councils/events` — approved events and linked Teaching Hub records;
- `/law-students-councils/verify/:token` — safe public card/certificate verification;
- signed-in workspace panel — own membership, applications, assignments and approved links.

Registration ko public navigation mein prominent button banane se pehle workflow, privacy notice, verification evidence aur approval owner finalize karein. Empty selectors ko real directory ke baghair interactive dikhana user ko false completion signal deta hai. Current page par un ko `coming after approval` state ya disabled scoped directory state ke taur par label karna behtar hai.

## Governance decisions required before coding

Coding se pehle written approval mein yeh decisions lock hon:

1. Official JLSC name, logo aur public disclaimer.
2. Pakistan, province, district/division aur institution scope ka exact geographic model.
3. District aur division ko ek level rakhna hai ya separate levels.
4. Institution council aur society/chapter ka relationship.
5. National designations 1–10 ke exact approved titles.
6. Lower-level cabinet mein mandatory aur optional seats.
7. Term duration, election, nomination aur appointment method.
8. Parent approval aur Platform Admin approval ki responsibility.
9. Student verification ke acceptable evidence.
10. Membership categories, fees if any, renewals and expiry.
11. Public office-bearer data ka minimum disclosure.
12. Card aur certificate issuer ka authority model.
13. Complaints/support ka owner aur escalation boundary.
14. Finance module Phase 1 mein hai ya later phase mein.
15. Existing Teaching Hub event ko JLSC link approve karne ka owner.

Jab tak yeh decisions written form mein nahi honge, schema jaldi banane se later migrations, broken RLS aur disputed authority ka risk barhega.

## Recommended implementation order

### Phase 0 — Governance freeze

Official identity, hierarchy, titles, terms, approval authorities, privacy fields aur public disclosure approve karein. Is phase mein database change na karein.

### Phase 1 — One vertical slice

National unit, one province, one institution, one society, one term, one designation set, one member application aur one public unit page implement karein. Is slice se RLS, approval chain aur public/private boundary prove hogi.

### Phase 2 — Scoped dashboards

Student, society officer, parent-level reviewer aur Platform Admin ke limited views add karein. Har view ko one real workflow ke saath ship karein. Empty dashboards ka large shell na banayein.

### Phase 3 — Documents and audit

Versioned documents, approval history, publication state aur immutable audit log add karein. Historical versions delete na hon.

### Phase 4 — Teaching Hub links

Approved societies ko existing courses, webinars, training, attendance aur certificate eligibility se link karein. Existing course and payment logic ko duplicate na karein.

### Phase 5 — Cards and certificates

Council membership aur appointment cards ke liye separate policy, issuer permission, expiry, revocation aur public-safe QR verification implement karein.

### Phase 6 — Support and finance

Restricted support requests, referral, finance accounts, dual approval, receipts and audit controls tab add karein jab operational owner aur retention policy approve ho.

## Current gaps by priority

**P0 — Before any data collection:**

- official governance approval;
- platform role versus council designation boundary;
- parent approval and RLS scope;
- member identity evidence and privacy policy;
- term and appointment rules.

**P1 — Before public directory launch:**

- real unit records;
- approved/published state separation;
- unit profile and scope display;
- public-safe document versioning;
- audit trail for approvals.

**P2 — Before operational council launch:**

- membership application and review queue;
- cabinet appointments and vacancy handling;
- scoped dashboards;
- society-to-learning links;
- event visibility and attendance policy.

**P3 — Later product extensions:**

- cards and certificates;
- support/referral cases;
- finance and funds;
- elections, voting and advanced analytics.

## Audit conclusion

Current JLSC frontend ko **Phase 1 public concept shell — PASS** mark kiya ja sakta hai. Real council management ko abhi **NOT IMPLEMENTED** mark karna chahiye. Sab se sahi next build ek full national system nahi, balki controlled vertical slice hai jo hierarchy, term, appointment, membership approval, public publication aur RLS ko ek real approved unit par prove kare.

Existing application ko rebuild karne ki zaroorat nahi. JLSC ko additive module ke taur par existing JurisCraft authentication, Teaching Hub links, public verification patterns aur audit conventions ke saath integrate kiya ja sakta hai. Database, RLS aur RPC work Phase 0 approval ke baad hi start hona chahiye.
