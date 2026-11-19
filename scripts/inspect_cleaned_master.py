"""Read-only workbook and configured database inspection. Never prints credentials."""
import asyncio
import json
import sys
from collections import Counter
from pathlib import Path

import openpyxl

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))


async def inspect_database():
    from dotenv import load_dotenv
    load_dotenv(ROOT / "backend" / ".env")
    from sqlalchemy import inspect, text
    try:
        from app.core.database import engine
        async with engine.connect() as connection:
            def schema(sync):
                inspector = inspect(sync)
                return {table: {"columns": [c["name"] for c in inspector.get_columns(table)],
                                "foreign_keys": inspector.get_foreign_keys(table)}
                        for table in inspector.get_table_names()}
            tables = await connection.run_sync(schema)
            counts = {}
            for table in ("fpos", "apus", "admin_users", "registration_requests"):
                if table in tables:
                    counts[table] = (await connection.execute(text(f'SELECT COUNT(*) FROM "{table}"'))).scalar_one()
            return {"dialect": engine.dialect.name, "tables": tables, "counts": counts}
    except Exception as error:
        return {"connection": "unavailable", "error_type": type(error).__name__}
    finally:
        if "engine" in locals():
            await engine.dispose()


if __name__ == "__main__":
    workbook = openpyxl.load_workbook(sys.argv[1], read_only=True, data_only=True)
    report = {"sheets": {}}
    for sheet in workbook:
        rows = list(sheet.values)
        report["sheets"][sheet.title] = {"rows": len(rows) - 1, "headers": rows[0]}
        if sheet.title == "Crop Product Details":
            records = [dict(zip(rows[0], row)) for row in rows[1:]]
            report["quantity_statuses"] = {key: dict(Counter(str(r.get(key)) for r in records)) for key in rows[0] if "Status" in key or "review" in key.lower()}
        if sheet.title in ("Data Quality", "Read Me"):
            report[sheet.title] = rows
        if sheet.title == "Audit Log":
            report["audit_actions"] = dict(Counter(str(row[0]) for row in rows[1:]))
            report["unresolved"] = [dict(zip(rows[0], row)) for row in rows[1:] if "REVIEW" in str(row[0]).upper() or "UNRESOLVED" in str(row[0]).upper()]
    report["database"] = asyncio.run(inspect_database())
    destination = ROOT / "migration-reports" / "inspection.json"
    destination.parent.mkdir(exist_ok=True)
    destination.write_text(json.dumps(report, ensure_ascii=True, indent=2, default=str), encoding="utf-8")
    print(json.dumps({key: value for key, value in report.items() if key not in ("Data Quality", "Read Me", "database")}, default=str))
    print(json.dumps({"database": report["database"]}, default=str))
