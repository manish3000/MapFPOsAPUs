"""
Start script — run from project root:
  python backend/start.py
Or directly:
  Use the active Python environment to run backend/start.py
"""
import subprocess
import sys
import os

PYTHON = sys.executable
BACKEND_DIR = os.path.dirname(os.path.abspath(__file__))

subprocess.run(
    [PYTHON, "-m", "uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000", "--reload"],
    cwd=BACKEND_DIR,
)

