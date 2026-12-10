# JurisCraft document-template seed: partial research result

## Result

The retained workflow produced 20 sourced template drafts from the planned 50. The SQL seed contains only those 20 successful records. The remaining 30 results are explicit credit-related workflow failures and have not been invented or filled from generic boilerplate.

The successful records have English and Urdu template titles and bilingual English/Urdu labels for extra fields. Their purpose, eligibility, legal basis, forum, prayer, and document checklist text are English-only. They are therefore bilingual at the interface-label level, not fully bilingual pleadings.

All 20 rows are set to `is_active = false` and `requires_verification = true`. Each `note` contains the research citation, official source URL(s), the source-specific currentness caveat, and a review warning. The connected Supabase project and deployed website were not modified; the SQL is for manual review and application only.

## Completed IDs

`jc_gen50_01`, `jc_gen50_02`, `jc_gen50_03`, `jc_gen50_04`, `jc_gen50_05`, `jc_gen50_06`, `jc_gen50_07`, `jc_gen50_08`, `jc_gen50_09`, `jc_gen50_10`, `jc_gen50_11`, `jc_gen50_12`, `jc_gen50_13`, `jc_gen50_14`, `jc_gen50_15`, `jc_gen50_16`, `jc_gen50_17`, `jc_gen50_19`, `jc_gen50_20`, `jc_gen50_21`

## Missing IDs

The workflow failed for these 30 IDs with `creditNotEnough`; no template data has been created for them:

`jc_gen50_18`, `jc_gen50_22`, `jc_gen50_23`, `jc_gen50_24`, `jc_gen50_25`, `jc_gen50_26`, `jc_gen50_27`, `jc_gen50_28`, `jc_gen50_29`, `jc_gen50_30`, `jc_gen50_31`, `jc_gen50_32`, `jc_gen50_33`, `jc_gen50_34`, `jc_gen50_35`, `jc_gen50_36`, `jc_gen50_37`, `jc_gen50_38`, `jc_gen50_39`, `jc_gen50_40`, `jc_gen50_41`, `jc_gen50_42`, `jc_gen50_43`, `jc_gen50_44`, `jc_gen50_45`, `jc_gen50_46`, `jc_gen50_47`, `jc_gen50_48`, `jc_gen50_49`, `jc_gen50_50`

`jc_gen50_21` is present among the successful results as “Correction of clerical or arithmetical error in judgment or decree.”

## Import notes

The script inserts into the existing `public.application_templates` columns. It uses `ON CONFLICT (id) DO NOTHING`, so existing rows are not overwritten. Citations are placed in `note` because this table has no source-URL field. Review each cited enactment against the current Gazette and relevant provincial or territorial amendments, rules, and court practice before activation. Source URLs and source notes reflect the research outputs and are not certification that the current law has been independently updated.

The SQL file has not been executed. It is syntactically checked for record count, required table columns, bilingual title/field labels, source fields, inactive state, and verification flag only; no live database validation was performed.
