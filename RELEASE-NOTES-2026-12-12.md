# JurisCraft release notes — December 12, 2026

## A clearer workspace for every account

JurisCraft now opens signed-in users in a workspace suited to their role. The shared authenticated shell brings navigation, account controls, notifications, and workspace panels into one consistent layout.

### What changed

- **Role-based landing pages:** Admins open the Institutional Overview; students and attendees open My Profile; lawyers open My Cases; teachers open Courses; clients open My Case; coordinators and staff open My Batches; moderators open the Moderation Queue.
- **Consistent workspace navigation:** The sidebar groups related tools, highlights the current panel, and keeps account, notification, theme, and sign-out controls in the shared shell.
- **Responsive navigation:** On smaller screens, the sidebar opens as a drawer with an overlay. Users can dismiss it with Escape or by choosing a workspace item.
- **Existing links remain usable:** Explicit panel routes, including bookmarked and shared deep links, continue to open their requested panels. Restricted or unavailable panels fall back to the Overview.
- **JLSC remains part of JurisCraft:** The member portal and Admin governance/account controls remain available through the shared navigation and existing role controls.

### Access and validation

Role-based landing choices reuse existing panels and permission checks. Supabase row-level security and server-side access controls were not changed in this release.

The automated test suite passed all 33 tests, and the production bundle build completed successfully.

### Release status

- **GitHub:** `main`, commit `088faae` (`Build global role-aware JurisCraft app shell`)
- **Vercel:** Production deployment confirmed **Ready** for that commit
- **Production URL:** https://juriscraft-ca1464s1c-juriscraft.vercel.app
