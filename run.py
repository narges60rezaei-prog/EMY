"""Run GlassWave in a desktop browser: python run.py"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / "android" / "app" / "src" / "main" / "python"))

from glasswave import create_app  # noqa: E402

if __name__ == "__main__":
    print("GlassWave: http://127.0.0.1:8765")
    create_app(ROOT / "data").run("127.0.0.1", 8765, threaded=True)
