"""Preview/apply reversible registration+name consolidation, with a required backup."""
import argparse
import asyncio
import json
from pathlib import Path
from app.core.database import AsyncSessionLocal, engine
from app.services.fpo_identity import merge_registered_fpos


async def run(args):
    if args.apply:
        backup = Path(args.backup_file or "")
        if not backup.is_file() or backup.read_bytes()[:5] != b"PGDMP":
            raise ValueError("Apply requires a completed pg_dump -Fc backup via --backup-file")
    async with AsyncSessionLocal() as db:
        result = await merge_registered_fpos(db, "admin-identity-fix", dry_run=not args.apply)
        if args.apply:
            await db.commit()
        else:
            await db.rollback()
        print(json.dumps({key: value for key, value in result.items() if key != "groups"}, indent=2))
        if args.report:
            Path(args.report).write_text(json.dumps(result, indent=2), encoding="utf-8")
    await engine.dispose()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--backup-file")
    parser.add_argument("--report")
    asyncio.run(run(parser.parse_args()))
