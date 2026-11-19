"""Short-lived admin approval bound to the exact file and reviewed change plan."""
import base64
import hashlib
import hmac
import json
import time
from fastapi import HTTPException
from app.core.config import settings


def plan_digest(summary):
    def clean(value):
        if isinstance(value, dict):
            return {k: clean(v) for k, v in value.items() if k not in {"dry_run", "approval_token", "backup", "filename"}}
        if isinstance(value, list):
            return [clean(v) for v in value]
        return value
    return hashlib.sha256(json.dumps(clean(summary), sort_keys=True, default=str).encode()).hexdigest()


def approval_token(content, actor, summary):
    payload = {"checksum": hashlib.sha256(content).hexdigest(), "actor": actor, "plan": plan_digest(summary), "expires": int(time.time()) + 1800}
    encoded = base64.urlsafe_b64encode(json.dumps(payload, sort_keys=True).encode()).decode()
    signature = hmac.new(settings.SECRET_KEY.encode(), encoded.encode(), hashlib.sha256).hexdigest()
    return encoded + "." + signature


def verify_approval(token, content, actor, summary=None):
    try:
        encoded, signature = token.split(".", 1)
        expected = hmac.new(settings.SECRET_KEY.encode(), encoded.encode(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(signature, expected):
            raise ValueError()
        payload = json.loads(base64.urlsafe_b64decode(encoded))
        if payload["expires"] < time.time() or payload["actor"] != actor or payload["checksum"] != hashlib.sha256(content).hexdigest():
            raise ValueError()
        if summary is not None and payload["plan"] != plan_digest(summary):
            raise HTTPException(409, "The database changed after preview. Preview again and approve the updated changes.")
    except HTTPException:
        raise
    except (ValueError, KeyError, TypeError):
        raise HTTPException(409, "A current preview approved by this admin is required for this exact file.")
