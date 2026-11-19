# Bulk Excel upload

Admins use **Bulk Upload → choose an Excel file → Preview import → review → approve**. Choosing or previewing a file does not commit records.

The reference `FPO_Yes_No_Status_Standardized.xlsx` uses `FPO Crop Records`. The importer also accepts the two-sheet `FPO Master` / `Crop Product Details` format; quality and audit sheets are optional. Column labels, API field names and common aliases map to the same server-side schema in `backend/app/services/workbook_schema.py`. Original source values are retained as evidence.

## Validation and matching

- Yes/No variants become `Yes` or `No`; unknown descriptions require correction. Missing markers become null rather than `No`. Status variants become `Active` or `Inactive`.
- Required identity fields, integer counts, dates, coordinates, financial values and KG quantities are validated. Known mass units convert to KG. Unitless legacy quantities remain visible with warnings and do not contribute to confirmed totals.
- FPOs match using normalized registration number, name and district. External IDs remain linked to existing database IDs. Ambiguous identities and child IDs owned by another FPO are rejected.
- Each `Detail Row ID` remains a separate crop/product row under its FPO. Missing incoming values never erase existing values; explicit zero and No are valid updates. Existing IDs and accounts are preserved.
- Rejected rows include the original Excel values, source row and field errors. Download them from the preview, correct the data and upload again. The summary distinguishes accepted/rejected rows and inserts/updates.

## Approval and transactions

`POST /api/master/import?dry_run=true` returns mappings, standardized preview, validation report, proposed changes and `approval_token`. Preview work is rolled back.

Apply requires the same file, authenticated admin, `dry_run=false`, `approved=true` and the preview token. Tokens expire after 30 minutes and bind the file and change plan. A changed plan returns HTTP 409 and requires another preview. The apply transaction includes parents, children and the audit/import summary. Any failure rolls back the entire transaction. A server-side logical backup is taken before master apply. A repeated workbook is reconciled against the current database each time, so a database reset can be seeded again; existing parent and child IDs prevent duplicate rows. Before commit, the importer verifies that expected FPOs and crop/product rows exist and that every expected child still belongs to its FPO.

The ordinary FPO/APU endpoints (`POST /api/bulk/fpos` and `/api/bulk/apus`) use the same approval sequence with multipart `dry_run`, `approved`, `preview_token`, `mode` and `file` fields. Existing API clients must preview before applying; unsigned apply requests are rejected.

After commit, the shared frontend registry reloads all API pages. Forms, map markers, filter options and analytics derive from that registry. Other open tabs refresh through a storage notification containing only a revision timestamp. A refresh failure is reported separately from an import failure to avoid accidental resubmission. Download the CSV audit report for inserted, updated, unchanged, skipped, conflicting, rejected and warning rows; the full JSON summary remains available too.

## Checks

With the backend requirements installed:

```powershell
cd backend
python -m unittest tests.test_bulk_excel -v
```

The suite uses a separate in-memory database and never imports into the deployed database. Optionally set `BULK_REFERENCE_WORKBOOK` to the reference file path to include its server preview test.

```powershell
node scripts/test_bulk_upload.mjs "C:/path/to/FPO_Yes_No_Status_Standardized.xlsx"
node scripts/test_master_frontend.mjs
npx tsc --noEmit
npm run build
```

Spatial computation is excluded from the SQLite transaction tests. PostGIS computation continues to use the existing production schema.
