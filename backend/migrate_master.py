"""Inspect, back up, migrate and import, or safely preview without persistent writes.

Run in the API container, where pg_dump may be absent: --backup-file accepts an
existing nonempty PostgreSQL custom-format dump made immediately before running.
"""
import argparse
import asyncio
import json
from pathlib import Path
from sqlalchemy import inspect, text
from app.core.database import engine, AsyncSessionLocal
import app.models  # register tables
from app.core.master_migration import migrate
from app.services.master_import import import_master, read_workbook


async def run(args):
    content = Path(args.workbook).read_bytes()
    read_workbook(content)  # validate before touching the database
    backup = Path(args.backup_file) if args.backup_file else None
    if not args.dry_run and (not backup or not backup.is_file() or backup.stat().st_size < 100):
        raise ValueError("A completed database backup is required; pass --backup-file")
    if backup and backup.read_bytes()[:5] != b"PGDMP":
        raise ValueError("Expected a PostgreSQL custom-format backup (pg_dump -Fc)")
    async with engine.begin() as connection:
        before = await connection.run_sync(lambda sync: {t: [c["name"] for c in inspect(sync).get_columns(t)] for t in ("fpos", "apus", "admin_users")})
        if args.dry_run:
            # DDL and preview inserts share the same transaction and roll back.
            await migrate(connection)
            from sqlalchemy.ext.asyncio import AsyncSession
            async with AsyncSession(bind=connection, expire_on_commit=False) as db:
                summary = await import_master(db, content, Path(args.workbook).name, "migration", dry_run=True)
                await db.rollback()
            await connection.rollback()
        else:
            await migrate(connection)
    if not args.dry_run:
        async with AsyncSessionLocal() as db:
            async with db.begin():
                summary = await import_master(db, content, Path(args.workbook).name, "migration")
    report = {"schema_before": before, "backup": str(backup) if backup else None, "summary": summary}
    Path(args.report).write_text(json.dumps(report, indent=2, default=str), encoding="utf-8")
    print(json.dumps({key: value for key, value in summary.items() if key != "identity_links"}, default=str))
    await engine.dispose()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("workbook")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--backup-file")
    parser.add_argument("--report", default="master-migration-summary.json")
    asyncio.run(run(parser.parse_args()))
