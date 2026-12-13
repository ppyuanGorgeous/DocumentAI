"""Server-only settings for the current document-library lessons."""

import os
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[1]
load_dotenv(ROOT / ".env.local")

DATA = Path(os.getenv("DOCUMENTAI_DATA_DIR", ".data"))
if not DATA.is_absolute():
    DATA = ROOT / DATA
DATA = DATA.resolve()
DATA.mkdir(parents=True, exist_ok=True, mode=0o700)

TOKEN = os.getenv("AGENT_SERVICE_TOKEN", "")
