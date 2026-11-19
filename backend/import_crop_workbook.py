"""Validate and import a manual-cleaning workbook with a logical database backup."""
import argparse
import asyncio
import json
from pathlib import Path

from app.core.database import AsyncSessionLocal, engine
from app.services.backup import backup_database
from app.services.master_import import import_master, read_workbook


async def run(args):
    content = Path(args.workbook).read_bytes()
    read_workbook(content)
    async with AsyncSessionLocal() as db:
        try:
            backup = None if args.dry_run else await backup_database(db)
            summary = await import_master(db, content, Path(args.workbook).name, "admin-workbook-import", dry_run=args.dry_run)
            if args.dry_run:
                await db.rollback()
            else:
                await db.commit()
            report = {"backup": backup, "summary": summary}
            Path(args.report).write_text(json.dumps(report, indent=2, default=str), encoding="utf-8")
            print(json.dumps({key: value for key, value in summary.items() if key != "identity_links"}, default=str))
        except Exception:
            await db.rollback()
            raise
    await engine.dispose()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("workbook")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--report", default="crop-workbook-import.json")
    asyncio.run(run(parser.parse_args()))
