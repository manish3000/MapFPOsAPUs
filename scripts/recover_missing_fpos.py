"""Restore only missing workbook serials through the authenticated local API."""
import csv
import io
import json
from pathlib import Path
from urllib.request import Request, urlopen
from uuid import uuid4

BASE = "http://localhost:8000"
OUTPUT = Path("normalized_fpo_output")


def get(path):
    with urlopen(BASE + path, timeout=20) as response:
        return json.load(response)


def main():
    before = get("/api/fpos?page_size=500")["items"]
    with (OUTPUT / "dashboard_fpo_import.csv").open(encoding="utf-8-sig", newline="") as file:
        reader = csv.DictReader(file)
        headers, rows = reader.fieldnames, list(reader)
    serial = lambda value: int(float(value))
    saved = {serial(row["s_no"]): row for row in before}
    source = {serial(row["s_no"]): row for row in rows}
    normalize = lambda value: " ".join(str(value).casefold().split())
    assert len(source) == 229 and len(saved) == len(before)
    assert all(key in source and normalize(row["fpo_name"]) == normalize(source[key]["fpo_name"]) for key, row in saved.items())
    missing = [row for row in rows if serial(row["s_no"]) not in saved]
    if missing:
        settings = {}
        for line in Path("backend/.env").read_text(encoding="utf-8-sig").splitlines():
            if "=" in line and not line.lstrip().startswith("#"):
                key, value = line.split("=", 1)
                settings[key.strip()] = value.strip().strip(chr(34)).strip(chr(39))
        login = Request(BASE + "/api/auth/login", data=json.dumps({"username": settings.get("SUPER_ADMIN_USERNAME", "admin"), "password": settings["SUPER_ADMIN_PASSWORD"]}).encode(), headers={"Content-Type": "application/json"})
        with urlopen(login, timeout=20) as response:
            token = json.load(response)["access_token"]
        stream = io.StringIO(newline="")
        writer = csv.DictWriter(stream, fieldnames=headers)
        writer.writeheader()
        writer.writerows(missing)
        boundary = uuid4().hex
        body = (f'--{boundary}\r\nContent-Disposition: form-data; name="mode"\r\n\r\nupsert\r\n--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="missing-fpos.csv"\r\nContent-Type: text/csv\r\n\r\n' + stream.getvalue() + f'\r\n--{boundary}--\r\n').encode()
        request = Request(BASE + "/api/bulk/fpos", data=body, headers={"Authorization": "Bearer " + token, "Content-Type": "multipart/form-data; boundary=" + boundary})
        with urlopen(request, timeout=90) as response:
            result = json.load(response)
        (OUTPUT / "recovery_result.json").write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
        print({key: result.get(key) for key in ("inserted", "updated", "skipped")})
        assert not result.get("errors"), "See recovery_result.json for rejected rows"
    after = get("/api/fpos?page_size=500")
    assert after["total"] == 229
    assert {serial(row["s_no"]) for row in after["items"]} == set(source)
    assert all(any(item["id"] == old["id"] for item in after["items"]) for old in before)
    assert get("/api/analytics/kpi")["fpo_total"] == 229
    print("Verified: 229 FPO entries, complete source serial coverage, existing IDs preserved.")


if __name__ == "__main__":
    main()
