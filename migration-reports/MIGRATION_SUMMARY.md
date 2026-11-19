# Cleaned FPO master migration — 18 November 2026

Follow-up: registration/name grouping now represents the 277 source IDs as **276 FPO identities**. The registry was subsequently cleared by an administrator and that archived state was preserved. See [crop merge correction](CROP_MERGE_SUMMARY.md) for the current state; the counts below describe the original migration.

Applied to the existing local PostgreSQL/PostGIS database and FastAPI service. The existing React/Vite site, navigation, map, accounts and separate APU registry are retained.

## Source and import result

Used `C:\Users\hp\Downloads\FPO_APU_Cleaned_Master_2026-11-18.xlsx`, found alongside the older attached `semi final copy.xlsx`. The older workbook was not imported. Workbook text was treated as data, not as executable instructions.

Workbook SHA-256: `11cdd413b3cef4a785a09681756d0dd98957e82a5dfe3343b9a6b13169fe6889`.

| Records | Inserted | Updated / linked | Unchanged | Skipped | Conflicting |
| --- | ---: | ---: | ---: | ---: | ---: |
| FPO Master | 28 | 249 | 0 | 0 | 219 |
| Crop Product Details | 642 | 0 | 0 | 0 | 0 |

Conflicting FPOs overlap the updated group. Existing populated operational values were retained; incoming values and differences are available for admin review. All 277 complete master rows are linked. The **two unresolved identities** remain separate pending issues and were not created as additional FPOs or counted as confirmed supply.

An identical workbook preview/import returns **277 unchanged FPOs and 642 unchanged product rows**, with zero inserts or updates. A SHA-256 import ledger and database advisory lock prevent duplicate or concurrent imports.

## Preservation and database structure

- Before: 1,792 FPO records, 113 APU records, seven accounts. All FPO/APU records were archived.
- After: 1,820 physical FPO records, including **277 active master FPOs**, 642 child records, 113 unchanged APU records and seven unchanged accounts.
- The 249 matching archived FPOs were reactivated with an audit record so the authoritative master appears in the website. The other 1,543 legacy FPOs remain archived.
- All 113 APUs retain their original archived status. Active APU demand is consequently zero until those organizations are separately reviewed/reactivated. Their data and demand/supply functionality remain available.
- Existing populated FPO/APU fields were compared against a restored pre-migration backup. Existing IDs, account password hashes, organization links, roles and account states were preserved.
- `fpos.id` remains the existing database/account key. `fpos.external_fpo_id` is the unique, stable workbook `FPO ID`. Existing keys are never renumbered.
- `fpo_crop_details.detail_row_id` is the crop/product primary key; `fpo_id` references the existing FPO key with `ON DELETE RESTRICT`. Quantities use `NUMERIC(24,6)` KG with nonnegative constraints. There are zero orphan child rows.
- Five additive tables hold crop details, import history, quality issues, workbook evidence and reversible identity aliases. `data_entries.detail_row_id` now references the related crop/product.
- 1,000 duplicate historical rows have reversible canonical aliases. Their original rows and account keys remain intact; aliases prevent double counting in public/admin aggregate views.
- Schema revision: `20261118_normalized_master`, implemented in `backend/app/core/master_migration.py`. It is repeatable and contains no destructive table/column operations.

## Website and admin workflow

FPO add/edit and organization profile forms share eight sections: Basic Information, Registration, Contacts, Membership, Licenses, Crop/Product Details, Quantities, and Location/Additional Information. They load existing values, support multiple products, add/remove controls, searchable choices and KG conversion from quintals/tonnes. Existing child removal is reversible; discarded unsaved children are not imported as records.

Listings and profiles expose master IDs and child records. Search covers master ID, crop and product information. Existing map, district, crop, source and verification filters are retained. Forms save only changed fields; browser reconciliation no longer rewrites every loaded record during an unrelated edit.

Admin → **Bulk Upload** provides workbook preview, backed-up transactional apply and migration summary download. Preview rolls back. Admin → **Abnormalities** contains the master review queue, source evidence and review notes. FPO field conflicts are corrected deliberately in the edit form after inspecting evidence; marking a quality issue resolved alone does not overwrite operational data.

The queue contains **506 issues**: 219 retained-field conflicts, 285 workbook quality issues and two unresolved identities. Original evidence retains 310 Data Quality rows, 52 Audit Log rows and 79 Source Additional rows, including the quality summary/header rows.

Crop changes from organization users await admin review. Changes of at least 50% and unusually large quantities are flagged and excluded until review. Admins can explicitly confirm a known KG value, crop identity or product relationship in the product editor; original workbook evidence is retained. Pending account registration and rejected accounts cannot sign in. New FPO and APU accounts require admin approval; the existing seven accounts were not reapproved or reset.

## Confirmed analytics

| Measure | Verified result |
| --- | ---: |
| Unique active master FPOs | 277 |
| Crop/product records | 642 |
| Confirmed production | 3,810,540 KG |
| Confirmed available supply | 5,948,630 KG |
| Source quantity values excluded from totals | 175 |

Only per-field statuses `Converted`, `Converted from explicit unit`, `Zero`, and explicitly admin `Confirmed` qualify. Pending/rejected records, unresolved crop/relationship identities, missing values, inferred units, ranges and ambiguous quantities do not contribute. One ambiguous quantity does not discard a separately confirmed quantity in the same row.

Crop/district aggregates count distinct FPOs. APU totals covering several crops are excluded from crop-specific demand comparisons when no allocation is known. Shortage ranking and FPO/APU geographic matching remain available. The matching integration test exercised an active temporary APU and rolled it back.

## Verification completed

- **11 PostgreSQL/API integration groups passed**, with every test mutation rolled back: all 277 master source snapshots and every mapped field of all 642 child rows compared with Excel; IDs/accounts/APUs; repeat imports; malformed-file rejection; preview rollback; backup-enabled apply; nested CRUD; duplicate/foreign child ownership; quantities and filters; organization isolation; review approval; mandatory registration approval; APU CRUD/warnings/matching; soft deletion.
- Frontend crop-total, confirmation, crop allocation and source-preservation assertions passed.
- Existing weight conversion suite: **five tests passed**. Existing data-cleaning suite: **nine tests passed**, executed directly with the API container dependencies. Frontend weight conversion assertions passed.
- `node node_modules/typescript/bin/tsc --noEmit` and the Vite production build passed. Vite reports the existing configuration compatibility and bundle-size warnings.
- Desktop/mobile browser checks passed: 277-FPO analytics and confirmed production, all eight form sections, add/remove crop, quintal conversion, existing edit values, two pending identities, audit evidence, unchanged-workbook preview, and FPO/review/reports/map route refreshes. Mobile analytics had no horizontal overflow; no browser runtime exceptions were recorded. Browser test drafts were discarded.
- Full PostgreSQL backup was restored into a separate temporary database. Counts and preservation checks passed; only that temporary database was removed. The application database was not replaced during validation.

Reusable checks: `backend/tests/test_master_integration.py`, `scripts/test_master_frontend.mjs`, `scripts/test_weights_frontend.mjs`, `scripts/check_master_browser.mjs`, and `scripts/validate_master_restore.py`. The integration suite expects this imported baseline and a workbook path supplied in `MASTER_TEST_WORKBOOK`; it uses a transaction/savepoints, not persistent test records. The browser suite expects a local headless Chrome debugging session on port 9222. Its temporary admin token remains in memory/browser session only.

## Backups and rollback

The pre-change full PostgreSQL custom-format dump is `backend/backups/before-master-20261118.dump` (698,069 bytes). Its SHA-256 is `964377b513ea4eb2047e611cf40fe916fdcded139ecf552726a49f69282f72c9`. The original running backend sources are in `backend/backups/backend-before-master.zip`. The pre-change frontend Git commit is `499f62ea23ac6a2c7f5b46aa88df20dc4e6dd705`.

The backup directory and detailed JSON reports are excluded from Git because they contain private operational/account data. Keep a separate durable copy of these backups. The current API container can access the dump at `/app/backups/before-master-20261118.dump`; the database container has a copy at `/tmp/before-master-20261118.dump`.

For full rollback, use a maintenance window and retain a fresh backup of the current state first. Restore the pre-change dump into a **new database**, using the existing database service credentials without embedding them in scripts:

```sh
# Run inside the existing database container. This creates a new database only.
createdb -U "$POSTGRES_USER" cgfpo_master_rollback
pg_restore -U "$POSTGRES_USER" --exit-on-error --single-transaction \
  -d cgfpo_master_rollback /tmp/before-master-20261118.dump
```

Verify 1,792 FPOs, 113 APUs and seven accounts in the restored database. Recover the backend from the source ZIP and the frontend from the recorded Git commit into a separate checkout. Point that backend's `DATABASE_URL` at the restored database before switching the application over. Docker Compose's explicit `DATABASE_URL` setting takes precedence over `backend/.env`, so update the service setting as part of the switch. This keeps the migrated database available if a return to the updated version is needed. No destructive in-place downgrade or restore was executed.

`python scripts/validate_master_restore.py` repeats the isolated restore and preservation check against the local database container. It refuses to overwrite an existing validation database and removes only the database it creates.

Future API imports also create atomic, private server-side JSON snapshots before committing. These are supplemental data snapshots; the tested full PostgreSQL dump is the recovery artifact for this migration. The API image was rebuilt and its container recreated with the persistent backup mount, so future API snapshots are stored under `backend/backups`. The database container and its data volume were retained. CLI apply requires a completed custom-format dump via `--backup-file`:

```sh
# Run from the backend application directory with the configured database.
python migrate_master.py /path/to/master.xlsx --dry-run --report preview.json
python migrate_master.py /path/to/master.xlsx \
  --backup-file /path/to/fresh-backup.dump --report applied.json
```

Private initial reports are in `migration-reports/applied.json` and `migration-reports/repeat-import.json`; the initial schema inspection and identity mapping are preserved there. The admin import ledger also stores the migration summary, including the audited reactivation of the 249 matching FPOs.
