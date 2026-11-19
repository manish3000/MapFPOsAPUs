"""Atomic logical backup before an administrative workbook import.

Backup files stay server-side and are never served by a public route.
"""
from datetime import datetime, timezone
import json
import os
from pathlib import Path
from sqlalchemy import inspect, text


async def backup_database(db):
    connection = await db.connection()
    tables = await connection.run_sync(lambda sync: inspect(sync).get_table_names())
    tables = [name for name in tables if name not in ("spatial_ref_sys",)]
    # Block concurrent writes for a coherent snapshot of user data and accounts.
    if db.bind.dialect.name == "postgresql":
        names = ", ".join('"' + name.replace('"', '""') + '"' for name in sorted(tables))
        await db.execute(text(f"LOCK TABLE {names} IN SHARE ROW EXCLUSIVE MODE"))
    snapshot = {"created_at": datetime.now(timezone.utc).isoformat(), "tables": {}}
    for name in tables:
        escaped = '"' + name.replace('"', '""') + '"'
        rows = (await db.execute(text(f"SELECT * FROM {escaped}"))).mappings().all()
        snapshot["tables"][name] = [{key: value for key, value in row.items() if key != "location"} for row in rows]
    directory = Path(os.environ.get("MASTER_BACKUP_DIR", "backups"))
    directory.mkdir(parents=True, exist_ok=True)
    destination = directory / (datetime.now(timezone.utc).strftime("master-%Y%m%dT%H%M%S-%f.json"))
    temporary = destination.with_suffix(".tmp")
    descriptor = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(descriptor, "w", encoding="utf-8") as stream:
        json.dump(snapshot, stream, default=str)
    os.replace(temporary, destination)
    return str(destination)
