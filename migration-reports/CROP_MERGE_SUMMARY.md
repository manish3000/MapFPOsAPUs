# FPO crop grouping correction

Applied registration-number **and** FPO-name matching to the existing project. Case, punctuation and whitespace are normalized; source serial numbers no longer split an FPO into separate organizations. Different nonempty registrations or different FPO names remain separate. Missing-registration rows use a unique location/name match only.

`FPO-004` and `FPO-009` identify **Balodsampada Farmers Producer Company Limited**, registration `U01111CT2022PTC013510`. Their six crop/product rows now belong to the same canonical FPO, retaining all six Detail Row IDs and original source evidence. Both original FPO IDs remain as usable aliases. Listings, profiles, account scope, search, maps and quantities use the canonical organization. Profiles show the grouped master IDs.

The master contains **277 source IDs representing 276 registered FPO identities**. All **642 crop/product records** remain, with unchanged quantities, review flags and source data. The two unresolved source matches remain pending.

Across the historical registry, 28 exact registration/name groups were consolidated using 114 additional reversible aliases; only three existing crop foreign keys needed to move. No FPO, account, APU or child record was deleted. Seven accounts, 113 APUs and all 1,820 physical FPO records remain. Account organization IDs remain stored as before; request scope resolves their aliases.

The audit log showed that all 277 active FPOs had been cleared before this request. Their archived status remains intact: **zero currently active FPOs**. The correction does not restore cleared data automatically. Legacy CSV/Excel uploads explicitly restore matched imported organizations and attach each source crop/quantity pair to that FPO. Repeating an identical upload adds no crop duplicates. Totals covering several crops without an allocation remain excluded from confirmed crop supply.

The upload preview now groups by registration/name and retains every original row in `sourceRowsJson`. The backend creates normalized crop rows from those original records, preserving the crop-to-quantity pairing instead of keeping only the first row's quantity. Existing populated FPO fields are retained. Conflicting identities are never merged by registration alone or name alone when registrations differ.

A newly uploaded row for the same crop/product/brand with different quantities awaits review as a possible correction or additional lot. It does not automatically add both quantities to confirmed supply.

Verification passed: six dedicated merge/import integration groups, all 11 existing master/API integration groups, frontend identity/quantity assertions, TypeScript checking and the Vite production build. Tests roll back every database mutation, including temporary active fixtures and accounts. The merge's second run reports zero changes.

Full pre-merge database backup: `backend/backups/before-crop-merge-20261118.dump`, 956,755 bytes, SHA-256 `a86b47ac2864193f32263379388207ba61bfef274f949eccee184be87e36ee19`. It includes the current cleared state. Restore this dump into a separate database for data rollback, following the existing migration report's restore procedure with this newer filename. Each merge also records its previous detail, review, data-entry and alias links in the audit log. Private full merge results are in `migration-reports/fpo-crop-merge.json`.

Reusable checks: `backend/tests/test_fpo_merge.py`, `backend/tests/test_master_integration.py` and `scripts/test_master_frontend.mjs`. Preview consolidation with `python merge_fpo_details.py`; apply requires `--apply --backup-file /path/to/completed-backup.dump`. All apply operations are transactional and protected by the existing import advisory lock.
