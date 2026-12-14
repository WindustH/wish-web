"""Real browser checks against built Web and isolated App processes."""
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WEB = Path(os.environ.get('WISH_WEB_REPO', ROOT.parent)).resolve()
