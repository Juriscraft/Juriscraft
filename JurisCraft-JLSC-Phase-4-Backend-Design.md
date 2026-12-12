# JurisCraft JLSC Phase 4 backend design

The Phase 4 backend foundation adds an additive JLSC data layer to the existing JurisCraft Supabase project. The migration does not alter `profiles`, the existing `user_role` enum, authentication settings, course permissions, certificate logic or any existing record.

## Central Cabinet permissions and reporting

JLSC designations are organizational permissions. They are not JurisCraft platform roles. A JLSC assignment never changes `profiles.role` and never grants Admin, Teacher, Lawyer, Staff or another existing platform role.

| Code | Designation | Allowed work | Required report / hand-off | Restricted actions |
|---|---|---|---|---|
| JLSC-01 | National President | Chair the National Council, approve the national agenda, represent JLSC, coordinate constitutional decisions and receive province summaries. | National Council record, General Secretary minutes and public-safe resolutions. | Cannot change platform roles or read unrelated private student data. |
| JLSC-02 | Senior National Vice President | Support the President, coordinate provincial presidents and act under a recorded delegation. | National President and the affected provincial cabinet. | Cannot self-appoint, bypass a recorded delegation or access peer-private scopes. |
| JLSC-03 | National General Secretary | Maintain Constitution records, notices, meeting agendas, minutes, resolutions, office terms and the governance register. | National Cabinet and authorised records reviewers. | Cannot approve finance alone or publish private applications. |
| JLSC-04 | National Joint Secretary | Track action items, deadlines, inter-cabinet correspondence and implementation follow-up. | General Secretary and the responsible workstream lead. | Cannot close an approval queue without the designated reviewer. |
| JLSC-05 | National Finance Secretary | Prepare approved budgets, maintain receipts, record financial requests and submit payments for dual approval. | President plus independent audit/compliance review. | Cannot approve a payment alone, edit historical audit events or expose finance records publicly. |
| JLSC-06 | Membership & Registration Secretary | Review identity queues, membership applications, renewals, approved member records and card requests within the assigned scope. | Assigned council, identity reviewer and approval action log. | Cannot approve outside the assigned unit or publish CNIC, phone, medical or complaint data. |
| JLSC-07 | Societies & Training Secretary | Connect approved societies to existing JurisCraft courses, webinars, workshops, attendance and certificates without duplication. | Relevant council and linked Teaching Hub records. | Cannot create duplicate course or certificate records through JLSC. |
| JLSC-08 | Student Support & Rights Secretary | Route support referrals, publish rights information and send complaints to the authorised process. | Scoped council and designated referral channel. | Cannot disclose protected complaints or decide a complaint outside the assigned process. |
| JLSC-09 | Media & Communications Secretary | Publish verified notices, event information and approved public updates. | President, General Secretary and privacy review where needed. | Cannot publish pending applications, private member fields or unapproved claims. |
| JLSC-10 | IT, Audit & Compliance Secretary | Review scope assignments, audit trails, data quality, policy compliance and access anomalies. | National Cabinet and platform administrators through approved channels. | Cannot grant JurisCraft roles, edit audit history or override RLS. |

## Scoped reporting flow

Every assignment is attached to one `jlsc_directory_units.id`. A reviewer may work on the assigned unit and approved descendants. The reviewer cannot read a peer province, district, institution or society merely because the person holds a JLSC designation.

```mermaid
flowchart TD
  A[Registered Law Student] -->|submits once with authenticated account| B[Membership application]
  B --> C[Identity review]
  C --> D[Parent unit review]
  D --> E{Decision}
  E -->|changes requested| B
  E -->|rejected| F[Private decision record]
  E -->|approved| G[Approved membership and public-safe fields]
  H[Society or institution applicant] --> I[Unit application]
  I --> C
  J[Membership & Registration Secretary] --> C
  K[Assigned President or authorised unit reviewer] --> D
  L[Audit & Compliance Secretary] --> M[Audit event review]
  C --> M
  D --> M
  E --> M
```

The backend stores the workflow in `jlsc_membership_applications` and `jlsc_unit_applications`. Each transition is recorded in `jlsc_approval_actions`. Access-sensitive activity is recorded in `jlsc_audit_events`. The JWT-protected workflow function is the server boundary for submit and review operations.

## Administrative hierarchy tree

The backend uses one self-referencing `jlsc_directory_units` table. `parent_id` is the only parent link. This keeps the hierarchy consistent for divisions, districts, tehsils and sub-tehsils instead of creating separate tables with different permission rules.

```mermaid
graph TD
  PK[Pakistan\nNational JLSC Council]
  PK --> PB[Punjab\nProvincial Cabinet]
  PK --> SI[Sindh\nProvincial Cabinet]
  PK --> KP[Khyber Pakhtunkhwa\nProvincial Cabinet]
  PK --> BL[Balochistan\nProvincial Cabinet]
  PK --> ICT[Islamabad Capital Territory\nProvincial / Territory Cabinet]
  PK --> AJK[Azad Jammu & Kashmir\nProvincial Cabinet]
  PK --> GB[Gilgit-Baltistan\nProvincial Cabinet]
  PB --> PBD[Division]
  SI --> SID[Division]
  KP --> KPD[Division]
  BL --> BLD[Division]
  ICT --> ICTD[District]
  AJK --> AJKD[Division]
  GB --> GBD[Division]
  PBD --> PBDI[District]
  SID --> SIDI[District]
  KPD --> KPDI[District]
  BLD --> BLDI[District]
  AJKD --> AJKDI[District]
  GBD --> GBDI[District]
  PBDI --> PBT[Tehsil / Sub-tehsil]
  SIDI --> SIT[Tehsil / Sub-tehsil]
  KPDI --> KPT[Tehsil / Sub-tehsil]
  BLDI --> BLT[Tehsil / Sub-tehsil]
  ICTD --> ICTT[Tehsil / Local unit]
  AJKDI --> AJKTI[Tehsil / Sub-tehsil]
  GBDI --> GBT[Tehsil / Sub-tehsil]
  PBT --> PBI[Law school / Institution]
  SIT --> SII[Law school / Institution]
  KPT --> KPI[Law school / Institution]
  BLT --> BLI[Law school / Institution]
  ICTT --> ICTI[Law school / Institution]
  AJKTI --> AJKI[Law school / Institution]
  GBT --> GBI[Law school / Institution]
  PBI --> PBS[ Society / Chapter]
  SII --> SIS[ Society / Chapter]
  KPI --> KPS[ Society / Chapter]
  BLI --> BLS[ Society / Chapter]
  ICTI --> ICTS[ Society / Chapter]
  AJKI --> AJKS[ Society / Chapter]
  GBI --> GBS[ Society / Chapter]
```

The migration seeds the Pakistan root and seven province or territory roots. Division, district, tehsil, sub-tehsil, institution and society rows enter through approved unit applications. The tree therefore does not invent an official district list before a verified directory import is available.

## Database objects created

| Object | Purpose |
|---|---|
| `jlsc_directory_units` | Parent-linked administrative and organisational hierarchy. |
| `jlsc_membership_applications` | Authenticated law-student applications and review status. |
| `jlsc_unit_applications` | Society, institution and administrative unit proposals. |
| `jlsc_role_assignments` | Scoped JLSC designation assignments with term dates and approval fields. |
| `jlsc_approval_actions` | Immutable-style transition history for membership and unit applications. |
| `jlsc_audit_events` | Scope-aware audit event records. |
| `public.jlsc_can_review(uuid, uuid)` | Security-definer scope check used by RLS and the workflow service. |

## RLS boundary

Public users can read only approved and public directory rows. Authenticated applicants can insert and read their own applications. Reviewers can read applications, units, assignments and approval history only when their active assignment is attached to the target unit or an ancestor scope. Review writes are reserved for the server workflow boundary.

The migration leaves existing JurisCraft authentication and platform-role rules untouched. Supabase Auth remains the identity provider. The JLSC tables reference `auth.users` but do not copy passwords, tokens or authentication settings.

## Phase 4 implementation status

The additive schema, root directory seed, RLS policies, scope helper and local migration file are in place. The JWT-protected `jlsc-workflow` Edge Function and frontend authenticated submission wiring are the next server integration step. No test membership, real person, appointment or private record was inserted.
