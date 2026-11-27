"""Create stable admin quality issues for unclassified commodity labels."""
import hashlib
import json
from app.models.crop_detail import DataQualityIssue


async def record_commodity_issues(db, *, fpo_id=None, apu_id=None, issues=None, detail_row_id=None, source=None):
    for issue in issues or []:
        payload = {"entity": "APU" if apu_id else "FPO", "fpo_id": fpo_id, "apu_id": apu_id,
                  "detail_row_id": detail_row_id, "commodity": issue, "source": source}
        issue_id = hashlib.sha256(json.dumps(payload, sort_keys=True, default=str).encode()).hexdigest()
        if await db.get(DataQualityIssue, issue_id):
            continue
        db.add(DataQualityIssue(id=issue_id, category="ambiguous_commodity", fpo_id=fpo_id,
            detail_row_id=detail_row_id, message=f"Commodity needs master mapping review: {issue.get('raw', 'unknown value')} ({issue.get('status')})",
            payload=payload, status="pending"))
