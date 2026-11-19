"""Restore the pre-migration dump in a temporary database and verify preservation.

The application database is never modified. Requires the local Docker database.
"""
import json
import subprocess

CONTAINER = "mapfposandapus-db-1"
DATABASE = "master_restore_validation_20261118"


def run(command):
    return subprocess.run(["docker", "exec", CONTAINER, "sh", "-c", command],
        check=True, capture_output=True, text=True, encoding="utf-8").stdout.strip()


existing = run(f"psql -U \"$POSTGRES_USER\" -d \"$POSTGRES_DB\" -Atc \"SELECT 1 FROM pg_database WHERE datname='{DATABASE}'\"")
if existing:
    raise RuntimeError("Validation database already exists; refusing to overwrite it")
run(f'createdb -U "$POSTGRES_USER" {DATABASE}')
try:
    run(f'pg_restore -U "$POSTGRES_USER" --exit-on-error --single-transaction -d {DATABASE} /tmp/before-master-20261118.dump')
    counts = json.loads(run(f"psql -U \"$POSTGRES_USER\" -d {DATABASE} -Atc \"SELECT json_build_object('fpos',(SELECT count(*) FROM fpos),'apus',(SELECT count(*) FROM apus),'accounts',(SELECT count(*) FROM admin_users))\""))
    assert counts == {"fpos": 1792, "apus": 113, "accounts": 7}, counts
    def rows(table, restored):
        database = DATABASE if restored else '"$POSTGRES_DB"'
        query = f"SELECT json_agg(row_to_json(t)) FROM {table} t"
        return json.loads(run(f'psql -U "$POSTGRES_USER" -d {database} -Atc "{query}"'))
    accounts_before = {row["id"]: row for row in rows("admin_users", True)}
    accounts_after = {row["id"]: row for row in rows("admin_users", False)}
    for key, row in accounts_before.items():
        for field in ("hashed_password", "organization_id", "organization_type", "role", "account_status", "is_active"):
            assert row.get(field) == accounts_after[key].get(field), f"Account preservation failed: {field}"
    for table in ("fpos", "apus"):
        current = {row["id"]: row for row in rows(table, False)}
        for row in rows(table, True):
            assert row["id"] in current, f"Existing {table} record missing"
            for field, value in row.items():
                if field in ("location", "is_active", "updated_at", "weight_audit", "master_data", "external_fpo_id") or field.endswith("_kg"):
                    continue
                if value not in (None, "", []):
                    assert current[row["id"]].get(field) == value, f"Existing populated {table} field changed: {field}"
            if table == "apus":
                assert current[row["id"]]["is_active"] == row["is_active"], "APU archive state changed"
    print(json.dumps({"backup_restore": "passed", "restored_counts": counts, "existing_populated_values_and_accounts": "preserved", "application_database": "unchanged"}))
finally:
    # This exact database was created above by this process and is not the app DB.
    run(f'dropdb -U "$POSTGRES_USER" {DATABASE}')
