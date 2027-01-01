"""GlassWave: a local music player served by Flask."""
from .server import create_app

__all__ = ["create_app"]
