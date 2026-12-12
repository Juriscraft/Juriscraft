# Central Cabinet Phase 2 — National General Secretary

## Maqsad aur scope

Phase 1 mein National President aur Senior National Vice President ke applications aur selection alag offices ke liye manage honge. Us ke baad agla selection phase National General Secretary ke liye hoga. Is document mein us phase ka schema aur frontend rollout plan diya gaya hai; yeh plan hai, koi additional production database change nahi.

## Schema plan

Current elections migration Phase 2 ka record pehle se seed karti hai. Is liye Phase 2 ke liye nayi table ya duplicate application schema banane ki zaroorat nahi.

- `jlsc_cabinet_election_stages` mein `general-secretary` slug, `phase_order = 2`, aur `positions = ["National General Secretary"]` istemal hon.
- Phase pehle `announced` rahe. Admin usay tab `open` kare jab Phase 1 `completed` ho aur location/CAPTCHA prerequisites poore hon.
- Applications `jlsc_cabinet_election_applications` mein usi phase ID ke saath jayengi. Maujooda unique constraints ek applicant ko ek office ke liye duplicate application bhejne aur ek phase mein ek office par multiple final selections rokhti hain.
- Review aur decision history `jlsc_cabinet_election_events` mein rahegi. Private records ke liye service-role Edge Function aur Admin verification ka existing boundary barqarar rakhein; `anon` ya `authenticated` ko direct table access na dein.
- Sirf tab nayi migration likhein jab formally approved eligibility fields, election ballot/voting, ya additional audit requirements tay hon. Abhi unapproved personal details collect na karein.

## Frontend plan

### Public application page

- Phase list mein National General Secretary ko uski apni announcement, status aur opening/closing dates ke saath dikhayein.
- Apply control sirf tab active ho jab backend phase ko open bataye, dates valid hon, CAPTCHA configured ho aur approved province/district options maujood hon.
- Phase select karne par office dropdown mein sirf National General Secretary dikhayein. Maujooda name, email, province, district, city, Terms acceptance aur CAPTCHA fields hi use karein.
- Submission ke baad clear success/error message dikhayein. Public page par applicant details, email, review notes ya internal status expose na karein.

### Admin review

- Phase 2 ko `JLSC Governance Control` mein phase order, status, dates aur announcement ke saath edit karne dein.
- Admin ko phase kholne se pehle actionable readiness state dikhayein: Phase 1 complete, approved district maujood, Turnstile keys set.
- Applications ko phase/status ke mutabiq filter karein. Review, select ya reject actions existing secure Edge Function se chalayein; final decisions aur CSV export private Admin view mein rahen.
- Phase 2 complete karne se pehle selected/rejected decisions aur zaroori audit events confirm karne ka step dikhayein.

## Rollout aur test checklist

1. Sahi Supabase project reference confirm karke migration aur Edge Function usi project mein deploy karein.
2. Public location directory mein kam az kam ek approved province/territory ke neeche approved public district add karein.
3. Production hostname ke liye Cloudflare Turnstile site aur secret keys configure karein.
4. Pehla phase conduct karein. Dono office decisions record karke Phase 1 ko `completed` karein.
5. Admin Phase 2 announcement, dates aur one-office scope verify kare; phir phase khole.
6. Public test karein: closed phase submission block ho, open phase mein sirf General Secretary selectable ho, terms/CAPTCHA required hon, aur submission private Admin list mein aaye.
7. Admin test karein: unauthorized account blocked ho, valid Admin review/decision kar sake, duplicate final selection reject ho, CSV export mein formula injection neutralize ho, aur Phase 2 complete karne ke baad agla phase hi khola ja sake.

## Acceptance criteria

Phase 2 tab complete samjha jayega jab National General Secretary ke liye public application page par sirf sahi open phase selectable ho, application secure backend mein store ho, Admin review aur export kaam karein, aur us phase ki audit history record ho. Supabase project reference, district seed aur CAPTCHA configuration pehle verify hon; in ke baghair live phase open na karein.
