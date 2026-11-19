"""Additive schema migration. Run the backup-enabled CLI before this migration."""
from sqlalchemy import inspect, text
from app.models.crop_detail import CropProductDetail, MasterImport, DataQualityIssue, WorkbookEvidence, FPOIdentityAlias

REVISION = "20261118_normalized_master"


async def migrate(connection):
    await connection.execute(text("SELECT pg_advisory_xact_lock(20261118)"))
    columns = await connection.run_sync(lambda sync: {c["name"] for c in inspect(sync).get_columns("fpos")})
    if "external_fpo_id" not in columns:
        await connection.execute(text("ALTER TABLE fpos ADD COLUMN external_fpo_id VARCHAR(100)"))
    if "master_data" not in columns:
        await connection.execute(text("ALTER TABLE fpos ADD COLUMN master_data JSON"))
    await connection.execute(text("CREATE UNIQUE INDEX IF NOT EXISTS uq_fpos_external_fpo_id ON fpos(external_fpo_id)"))
    for table in (CropProductDetail.__table__, MasterImport.__table__, DataQualityIssue.__table__, WorkbookEvidence.__table__, FPOIdentityAlias.__table__):
        await connection.run_sync(lambda sync, table=table: table.create(sync, checkfirst=True))
    if await connection.run_sync(lambda sync: inspect(sync).has_table("data_entries")):
        entry_columns = await connection.run_sync(lambda sync: {column["name"] for column in inspect(sync).get_columns("data_entries")})
        if "detail_row_id" not in entry_columns:
            await connection.execute(text("ALTER TABLE data_entries ADD COLUMN detail_row_id VARCHAR(100) REFERENCES fpo_crop_details(detail_row_id) ON DELETE RESTRICT"))
            await connection.execute(text("CREATE INDEX ix_data_entries_detail_row_id ON data_entries(detail_row_id)"))
    await connection.execute(text("CREATE TABLE IF NOT EXISTS schema_migrations (revision VARCHAR(100) PRIMARY KEY, applied_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP)"))
    await connection.execute(text("INSERT INTO schema_migrations(revision) VALUES (:revision) ON CONFLICT DO NOTHING"), {"revision": REVISION})
