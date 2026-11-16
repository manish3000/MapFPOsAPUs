KG normalization
================

Rerun `python scripts/normalize_fpo.py` from the project root, or execute all cells in `DOC_20261110_WA0065_Import.ipynb`.

The workbook's two mass candidate columns are Produce Quantity and Available Quantity for sale purpose. There are no separate unit columns in this source. Future explicitly paired `<column> Unit`/`Units` headers are supported by the notebook importer. The API importer accepts snake_case or spaced quantity/unit headers and parenthesized mass units.

Numeric canonical fields are `production_records.produce_quantity_kg` and `sale_quantity_kg`. Original fields and source JSON are preserved. `weight_conversion_report` audits every quantity cell in every nonempty row, including unowned rows. `weight_conversion_summary` counts each status by source field. A converted cell on an unowned row is still quarantined and must not be loaded as a linked production record.

Gram ×0.001; KG ×1; quintal ×100; ton/metric ton/MT ×1000. Ton follows the requested metric convention. Bare numbers (including zero), ambiguous abbreviations, compound text, ranges, rates, litres, and piece counts are never assigned a mass. Resolve these through source verification; do not sum them as zero or infer a density. Period rates are flagged rather than added to totals. Shared merged observations are never repeated for each crop. Crop-level dashboard totals exclude organizations with multiple unallocated crop labels.

Database changes add nullable NUMERIC(24,6) KG columns and JSON conversion audits to FPO/APU models. Existing source strings remain original. Startup adds columns and derives existing registry values from raw fields. Every ORM insert/update derives KG again from raw fields, preventing double conversion. Separate source-unit columns are preserved. New organization mass entries require an explicit unit and store value_kg and an audit; legacy unitless entries remain unresolved. Restart the API to apply these changes. The relational notebook exports remain staging files, not a replacement for the existing flat registry bulk endpoint.

Tests: `python -m unittest scripts.test_weights scripts.test_normalize_fpo -v` and `node scripts/test_weights_frontend.mjs`.
