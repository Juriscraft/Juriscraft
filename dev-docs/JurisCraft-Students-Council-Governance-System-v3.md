# JurisCraft Law Students Councils System v4

## 1. Official identity

یہ system عام student welfare organization نہیں ہوگا۔ یہ JurisCraft کے اندر law students، law schools اور legal-education societies کے لیے council governance module ہوگا۔ Official branding یہ ہوگی:

**JurisCraft Law Students Councils — JLSC**

JurisCraft کے اندر اس کا app label ہوگا:

**Law Students Councils**

Short brand mark **JLSC** ہوگا۔ Full public header یہ ہوگا:

> **JurisCraft**
> **JLSC — JurisCraft Law Students Councils**

Student support، rights information، academic assistance اور referral services council functions ہوں گی۔ `Welfare` organization کے نام میں شامل نہیں ہوگا۔ Final public/legal name implementation سے پہلے approve کیا جائے گا، کیونکہ کسی existing registered organization کا نام copy نہیں کیا جائے گا۔

## 2. Law-specific mandate

JLSC کا مقصد law students کے لیے structured representation، legal education، professional development اور ethical student governance فراہم کرنا ہوگا۔ System میں یہ areas شامل ہوں گے:

- legal research، case-law reading اور citation workshops;
- moot court، mock trial، debate، client-interview اور drafting societies;
- webinars، seminars، workshops اور training sessions کو existing JurisCraft Teaching Hub سے link کرنا;
- bar-career orientation، internships، legal-aid awareness اور access-to-justice activities;
- Constitution، Code of Conduct، election rules، society SOPs اور student-rights information.

JLSC کسی Bar Council، court یا statutory regulator کا substitute نہیں ہوگا۔ Platform پر legal advice، lawyer licensing، enrollment approval یا court representation کی authority خودکار طور پر نہیں دی جائے گی۔

## 3. National organizational structure

System کا primary hierarchy یہ ہوگی:

```text
JurisCraft Law Students Councils
        ↓
Provincial Council & Cabinet
        ↓
District / Division Council & Cabinet
        ↓
University / College Council or Society
        ↓
Department / Campus Chapter
        ↓
Registered Student Members
```

ہر level الگ organizational unit ہوگا۔ ہر cabinet اپنے level اور parent unit کے scope میں کام کرے گی۔ ایک province کی cabinet دوسرے province کی private membership، requests، finance یا internal records نہیں دیکھ سکے گی۔

### Levels

| Level | Scope | Frontend identity |
|---|---|---|
| Pakistan | National council، central cabinet، national policy | Pakistan Council dashboard |
| Province | Punjab، Sindh، Khyber Pakhtunkhwa، Balochistan، ICT/AJK/GB where approved | Province dashboard |
| District/Division | District یا division unit | District dashboard |
| Institution | University، college یا law school | Institution dashboard |
| Society/Chapter | Law society، academic society، moot court، debate یا campus chapter | Society dashboard |

A lower-level unit parent approval کے بغیر active یا public نہیں ہوگی۔

## 4. Separate cabinets at every level

ہر level کی cabinet الگ record، الگ term، الگ office bearers، الگ permissions، الگ dashboard اور الگ audit scope رکھے گی۔

### Pakistan Central Cabinet — fixed designations 1–10

| No. | Official designation | Main authority |
|---:|---|---|
| 1 | National President | Council leadership، approved national representation اور final policy coordination |
| 2 | Senior National Vice President | National President support، continuity اور province coordination |
| 3 | National General Secretary | constitution records، meetings، minutes، notices اور official correspondence |
| 4 | National Joint Secretary | task tracking، follow-up، cabinet coordination اور Secretary support |
| 5 | National Finance Secretary / Treasurer | approved accounts، budgets، receipts، expenses اور financial reports |
| 6 | National Membership & Registration Secretary | member registration، verification، renewals، cards اور membership records |
| 7 | National Societies & Training Secretary | societies، webinars، courses، training sessions، workshops اور partnerships |
| 8 | National Student Support & Rights Secretary | student support، complaints referral، academic help اور rights information |
| 9 | National Media & Communications Secretary | verified announcements، public page، campaigns اور official communication |
| 10 | National IT, Audit & Compliance Secretary | dashboards، access review، audit reports، data quality اور compliance tracking |

`Executive Members` fixed designations 1–10 کا حصہ نہیں ہوں گے۔ انہیں committees، projects یا temporary assignments میں add کیا جا سکے گا۔

### Provincial Cabinet

ہر province کی الگ cabinet ہوگی، مثلاً:

- Punjab Provincial Cabinet
- Sindh Provincial Cabinet
- Khyber Pakhtunkhwa Provincial Cabinet
- Balochistan Provincial Cabinet
- Islamabad Capital Territory unit
- Azad Jammu & Kashmir unit
- Gilgit-Baltistan unit، subject to approved scope

Provincial titles national titles سے الگ prefix کے ساتھ ہوں گے:

- Provincial President
- Provincial Senior Vice President
- Provincial General Secretary
- Provincial Joint Secretary
- Provincial Finance Secretary / Treasurer
- Provincial Membership & Registration Secretary
- Provincial Societies & Training Secretary
- Provincial Student Support & Rights Secretary
- Provincial Media & Communications Secretary
- Provincial IT, Audit & Compliance Secretary

Provincial Cabinet صرف اپنے province کے district، institution، society، student، events، registration اور approved finance records دیکھ سکے گی۔

### District/Division Cabinet

District یا Division level پر full ten-seat cabinet optional ہوگی۔ Approved unit میں یہ minimum positions ہوں گی:

- District/Division President یا Coordinator
- General Secretary
- Membership & Registration Officer
- Societies & Training Officer
- Student Support & Rights Officer
- Finance Officer
- Media/Records Officer
- Executive Members

District unit کی public identity province کے اندر دکھائی جائے گی۔ District officer دوسرے districts کے private records نہیں دیکھ سکے گا۔

### Institution and Society Cabinet

University، college یا law school میں institution council یا society ہوگی۔ Society میں یہ positions رکھی جا سکتی ہیں:

- Society President
- Vice President
- General Secretary
- Joint Secretary
- Membership Secretary
- Training Coordinator
- Student Support Coordinator
- Finance/Records Coordinator
- Media Coordinator
- Executive Members

Institution/Society کو parent district یا province سے link کیا جائے گا۔ Society کا office bearer JurisCraft platform Admin نہیں بنے گا۔ Organizational designation اور technical Admin role الگ رہیں گے۔

## 5. Separate frontend structure

ہر level کا frontend الگ صاف اور focused ہوگا۔ User کو صرف وہی level دکھایا جائے گا جسے وہ select کرے یا جس کا وہ approved member ہو۔

### Public frontend routes

- `/law-students-councils` — JLSC introduction
- `/law-students-councils/pakistan` — National Cabinet 1–10
- `/law-students-councils/provinces` — province selector
- `/law-students-councils/province/:province` — selected Provincial Cabinet
- `/law-students-councils/districts` — district/division selector
- `/law-students-councils/district/:district` — selected District/Division unit
- `/law-students-councils/institutions` — law-school and institution selector
- `/law-students-councils/societies` — approved law societies and chapters
- `/law-students-councils/events` — approved legal webinars and training sessions
- `/law-students-councils/constitution` — published Constitution
- `/law-students-councils/terms` — published Terms and office periods
- `/law-students-councils/policies` — public policies and legal-student SOPs
- `/law-students-councils/registration` — member, institution and society registration

Public pages صرف approved, published اور non-sensitive records دکھائیں گی۔ Private member data، complaints، finance details، CNIC، phone numbers اور internal notes public نہیں ہوں گے۔

### Dropdown navigation

Public header میں ایک clear dropdown ہوگا:

```text
Law Students Councils ▾
  National JLSC Council
  Provinces ▸
      Punjab
      Sindh
      Khyber Pakhtunkhwa
      Balochistan
      ICT / AJK / GB
  Districts / Divisions ▸
  Institutions & Societies ▸
  Legal Webinars & Training
  Law Student Registration
  Constitution
  Terms
  Policies
  Cards & Certificates
```

Dropdown میں صرف published units دکھائی جائیں گی۔ Empty یا unapproved province/district menu item public navigation میں نہیں آئے گا۔

### Signed-in frontend

Signed-in law student کے لیے sidebar میں `Law Students Councils` panel ہوگا۔ اس panel کے tabs ہوں گے:

1. My Council Profile
2. My Level and Scope
3. Pakistan / Province / District Selector
4. Societies
5. Webinars & Training
6. Membership Registration
7. My Requests
8. My Cards
9. My Certificates
10. Announcements and Events

Cabinet member کو designation-based dashboard ملے گا۔ President، Secretary، Finance، Membership، Training، Support، Media اور IT roles کے dashboards الگ cards، queues اور actions دکھائیں گے۔

## 6. Society integration with Webinars and Training Sessions

Existing JurisCraft Teaching Hub میں Courses، Webinars، Workshops، Seminars، Assignments، Results، Attendance اور Certificates موجود ہیں۔ نیا system ان features کو duplicate نہیں کرے گا۔ Society اور cabinet صرف existing learning record کو link کریں گے۔

### Link flow

1. Society یا Cabinet Training Secretary existing Webinar/Course/Training record select کرے گا۔
2. Organizing society، organizational unit اور province/district scope assign ہوگا۔
3. Parent-level approval مکمل ہوگا۔
4. Activity public، member-only یا selected-unit visibility کے ساتھ publish ہوگی۔
5. Student existing Teaching Hub registration flow استعمال کرے گا۔
6. Attendance existing attendance record میں رہے گی۔
7. Eligible students کو existing certificate flow سے certificate ملے گا۔
8. Society dashboard میں participation اور activity report دکھائی جائے گی۔

Suggested link fields:

- `organizing_unit_id`
- `organizing_society_id`
- `program_type`
- `province_id`
- `district_id`
- `visibility_scope`
- `approval_status`
- `attendance_required`
- `certificate_eligible`

Payment، course access، quiz، scoring اور certificate security کے existing rules برقرار رہیں گے۔

## 7. Constitution

Constitution public اور internal دونوں versions میں ہوگی۔ Public version approved ہونے کے بعد read-only display ہوگی۔ Internal version صرف authorized cabinet اور Admin دیکھ سکیں گے۔

### Proposed Constitution chapters

1. Name, identity and objectives
2. Scope: Pakistan, Province, District, Institution and Society
3. Membership categories
4. Rights and responsibilities of members
5. Central Council and Provincial Councils
6. Cabinet designations and offices 1–10
7. Election, nomination and appointment procedure
8. Terms of office and vacancy rules
9. Societies and institutional chapters
10. Meetings, quorum and voting
11. Finance and fund controls
12. Student support and complaint referral
13. Code of conduct and disciplinary process
14. Conflict of interest
15. Data privacy and records
16. Amendments and review procedure
17. Suspension, dissolution and transition
18. Effective date and approval record

Constitution کے ہر version میں version number، approval date، approving authority، effective date اور publication status ہوگا۔ Previous versions delete نہیں ہوں گی؛ وہ historical archive میں رہیں گی۔

## 8. Terms and office periods

ہر cabinet اور society کے لیے term record ہوگا:

- Term name: مثال `2026–2027`
- Start date
- End date
- Appointment method
- Election/nomination result
- Approval authority
- Active, expired, suspended یا archived status
- Cabinet members and designation order

Term ختم ہونے کے بعد office bearers کو automatically expired کیا جائے گا۔ Historical reports، cards اور certificates محفوظ رہیں گے۔ New term میں old office bearer automatic active نہیں ہوگا۔

## 9. Policies and procedures

System میں Constitution کے ساتھ policies اور SOPs بھی موجود ہوں گی:

- Membership Registration Policy
- Cabinet Appointment Policy
- Election and Nomination Procedure
- Society Registration Policy
- Event and Training Approval Procedure
- Webinar and Course Linking Policy
- Student Support and Referral Policy
- Finance and Fund Control Policy
- Data Privacy Policy
- Code of Conduct
- Conflict of Interest Policy
- Complaints and Appeal Procedure
- Card Issuance Policy
- Certificate Issuance Policy
- Media and Public Communication Policy
- Records Retention and Audit Policy

ہر policy میں owner، version، effective date، approval authority، review date، applicable scope اور procedure steps ہوں گے۔ Policy publish کرنے سے پہلے approval لازم ہوگا۔

## 10. Registration system

Registration دو الگ types میں ہوگی:

### Member registration

Student registration form میں یہ data ہوگا:

- Full name
- Email and verified account
- Student role
- Institution
- Program or class
- Province
- District/Division
- Society or chapter
- Membership category
- Student verification status
- Optional photo
- Consent and code of conduct acceptance

Registration statuses:

`draft → submitted → identity_review → unit_review → approved → active → expired → rejected`

### Organization registration

Society، institution یا district unit registration میں یہ data ہوگا:

- Official name
- Organization level
- Parent unit
- Province/district/institution
- Mission and description
- Proposed office bearers
- Registration documents where required
- Constitution/policy acceptance
- Review officer
- Approval status
- Public visibility status

کسی society یا unit کو public display سے پہلے parent approval اور Admin verification درکار ہوگی۔

## 11. Cards

Approved members اور office bearers کو role کے مطابق digital card ملے گا۔ Card existing student ID card سے الگ organizational card ہوگا، تاکہ academic ID اور council membership confuse نہ ہوں۔

### Card types

- Registered Member Card
- Society Member Card
- District Representative Card
- Provincial Cabinet Card
- National Cabinet Card
- Executive Volunteer Card

Card پر یہ fields ہوں گی:

- Organization name
- Pakistan/Province/District/Institution scope
- Member name
- Designation
- Membership/Card number
- Term
- Issue date
- Expiry date
- Photo if approved
- QR verification link
- Status: active, expired, revoked

Card QR public verification page پر صرف approved public fields دکھائے گا۔ CNIC، private contact، internal notes یا private welfare/request data display نہیں ہوگا۔

## 12. Certificates

Certificates existing course certificates سے الگ categories میں issue ہوں گے، مگر existing certificate rendering اور public verification patterns reuse کیے جا سکتے ہیں۔

### Certificate types

- Membership Certificate
- Cabinet Appointment Certificate
- Society Registration Certificate
- Training Participation Certificate
- Webinar Participation Certificate
- Volunteer Service Certificate
- Event Organizer Certificate
- Term Completion Certificate
- Appreciation Certificate

ہر certificate کے لیے unique certificate number، recipient، designation/society، scope، term، issue date، issuer، status اور public verification token ہوگا۔ Certificate issue کرنے سے platform role، course access یا payment state automatically نہیں بدلے گی۔

### Certificate approval flow

`draft → prepared → authorized → issued → revoked/expired`

Appointment، attendance یا participation evidence کے بغیر certificate issue نہیں ہوگا۔ Admin، authorized Cabinet officer یا Teaching Hub rule کے مطابق issuer define ہوگا۔ Every issue, edit and revoke audit log میں محفوظ ہوگا۔

## 13. Roles and permissions

| Role | Scope | Main access |
|---|---|---|
| Platform Admin | Full JurisCraft | structure، approvals، technical permissions، audit اور security |
| National President | Pakistan | national cabinet، recommendations، approved national operations |
| Provincial President | Province | provincial cabinet، province proposals، scoped approvals |
| District President/Coordinator | District/Division | assigned district units، societies اور events |
| Institution President | Institution | institution society، members اور activities |
| Society President | Society | society members، plans، linked training اور events |
| General Secretary | Assigned unit | minutes، notices، tasks، records |
| Finance Secretary | Assigned unit | scoped finance records and reports |
| Membership Secretary | Assigned unit | registrations، renewals، cards and members |
| Societies & Training Secretary | Assigned unit | society links، webinars، training and attendance reports |
| Student Support & Rights Secretary | Assigned unit | assigned support/referral requests |
| Media Secretary | Assigned unit | approved announcement drafts and publishing queue |
| IT/Audit Secretary | Assigned unit | scoped reports and data review, no unrestricted private access |
| Registered Student | Own account | membership، events، own requests، cards and certificates |
| Public Visitor | Published only | public councils، societies، policies and verification |

Organizational roles existing `student`, `teacher`, `lawyer`, `admin` یا دوسرے JurisCraft platform roles کو replace نہیں کریں گے۔ A person may hold a council designation without becoming a platform Admin.

## 14. Backend and RLS design

Implementation سے پہلے current Supabase schema، relationships، existing certificate tables، student IDs، courses، webinars، attendance، profiles، notifications، roles اور RLS policies review ہوں گی۔ New structures additive migrations کے ذریعے بنیں گی۔ Existing tables یا records delete/rename نہیں ہوں گے۔

Proposed core entities:

- `council_units`
- `council_unit_hierarchy`
- `council_terms`
- `council_designations`
- `council_appointments`
- `council_memberships`
- `council_societies`
- `council_society_members`
- `council_policies`
- `council_constitutions`
- `council_registrations`
- `council_events`
- `council_learning_links`
- `council_support_requests`
- `council_fund_accounts`
- `council_fund_entries`
- `council_cards`
- `council_certificates`
- `council_audit_log`

Every scoped row میں `unit_id`، `parent_unit_id`، `province_id`، `district_id`، `institution_id`، `term_id` اور status fields ہوں گے جہاں applicable ہوں۔

### RLS principles

- Public users صرف `published` اور non-sensitive records دیکھیں گے۔
- Students اپنی membership، cards، certificates، registrations اور requests دیکھیں گے۔
- Society officers صرف اپنی society scope دیکھیں گے۔
- District users صرف اپنے district descendants دیکھیں گے۔
- Province users صرف اپنے province descendants دیکھیں گے۔
- National users صرف assigned central portfolio اور approved summaries دیکھیں گے۔
- Finance users finance data دیکھیں گے، مگر private support case notes نہیں۔
- Card/certificate verification RPCs صرف safe public fields return کریں گے۔
- Every appointment، approval، policy publication، card issue، certificate issue، fund action اور scope change audit ہوگا۔

## 15. Frontend components

Frontend میں reusable components ہوں گے:

- Country/Province/District cascading dropdown
- Unit scope badge
- Cabinet designation card
- Term status badge
- Registration stepper
- Approval queue
- Society profile card
- Webinar/Training linked activity card
- Constitution and policy reader
- Digital card preview
- Certificate preview
- QR verification panel
- Audit timeline
- Empty, loading, rejected and expired states

Dropdowns parent selection کے بغیر child data نہیں دکھائیں گے۔ 390px mobile پر dropdown، cards، tables اور certificate preview readable رہیں گے۔

## 16. Implementation phases

### Phase 0 — Governance approval

Official name، logo، provinces، district model، designation titles، Constitution، Terms، policies اور appointment method approve کیے جائیں۔

### Phase 1 — Core hierarchy

Pakistan Council، provinces، districts، institutions، societies، terms، designations اور scoped public frontend بنایا جائے۔

### Phase 2 — Registration and roles

Member registration، society registration، cabinet appointments، approvals، role dashboards اور cascading dropdowns بنائے جائیں۔

### Phase 3 — Constitution and policy center

Versioned Constitution، Terms، Policies، SOPs، public reader، internal approvals اور historical archive بنایا جائے۔

### Phase 4 — Societies and Teaching Hub links

Societies کو existing Webinars، Courses، Training Sessions، Workshops، Attendance اور Certificates سے link کیا جائے۔ Duplicate course/certificate logic نہیں بنایا جائے گا۔

### Phase 5 — Cards and certificates

Council membership cards، cabinet cards، QR verification، appointment certificates، membership certificates اور participation certificates بنایا جائے۔

### Phase 6 — Student support and funds

Student support requests، referral system، restricted cases، Welfare Fund، dual approval، receipts، reports اور audit controls شامل کیے جائیں۔ Welfare Fund service ہوگی، organization name نہیں۔

### Phase 7 — Security and QA

RLS scope tests، role tests، public privacy tests، card/certificate verification tests، regression tests، responsive tests اور deployment checks مکمل کیے جائیں۔

## 17. Definition of complete

System تب complete سمجھے گا جب:

- Official name میں `Welfare` شامل نہ ہو، مگر student support service موجود ہو۔
- Pakistan، Province، District/Division، Institution اور Society levels الگ units کے طور پر کام کریں۔
- ہر level کی separate cabinet، term، appointments، frontend، dropdown اور audit scope ہو۔
- Central Cabinet میں designations 1–10 fixed order کے ساتھ دکھائی دیں۔
- Province اور district cabinets اپنی scoped designations کے ساتھ operate کریں۔
- Constitution، Terms، Policies اور SOPs versioned اور approval-based ہوں۔
- Members اور societies online registration کے ذریعے approve ہوں۔
- Societies existing Webinars اور Training Sessions سے link ہوں۔
- Existing attendance، course access، payment، quiz اور certificate security محفوظ رہے۔
- Members کو approved digital cards اور eligible certificates ملیں۔
- Cards اور certificates unique ID/QR کے ذریعے public safe verification دیں۔
- User دوسرے province، district، society یا private case کا data نہ دیکھ سکے۔
- Finance میں dual approval اور complete audit trail ہو۔
- Public pages private data expose نہ کریں۔
- Existing JurisCraft workspace، legal research، drafting، courses، payments اور verification regression tests pass کریں۔
- Desktop 1440px، tablet 768px اور mobile 390px پر frontend inspect ہو۔

## 18. Immediate next step

Coding شروع کرنے سے پہلے official name، designation titles، initial provinces، district model، term duration، appointment method، Constitution approval authority اور card/certificate issuer approve کیے جائیں۔ Approval کے بعد Phase 0 اور Phase 1 سے شروع کیا جائے؛ پہلے hierarchy اور registration بنے، پھر societies-to-training integration، cards، certificates اور support fund شامل ہوں۔
