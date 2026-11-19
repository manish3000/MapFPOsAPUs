"""Package application Python sources only, never secrets or runtime data."""
from pathlib import Path
import zipfile
root = Path(__file__).resolve().parents[1]
with zipfile.ZipFile(root / ".tmp-backend-update.zip", "w", zipfile.ZIP_DEFLATED) as archive:
    for path in (root / "backend").rglob("*.py"):
        if "backups" not in path.parts:
            archive.write(path, path.relative_to(root / "backend"))
