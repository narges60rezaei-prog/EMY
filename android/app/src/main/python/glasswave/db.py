"""SQLite access for the music library."""
import sqlite3
from contextlib import closing

SCHEMA = """
CREATE TABLE IF NOT EXISTS tracks (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    sha256      TEXT NOT NULL UNIQUE,
    filename    TEXT NOT NULL,
    mime        TEXT NOT NULL,
    title       TEXT NOT NULL,
    artist      TEXT NOT NULL DEFAULT '',
    album       TEXT NOT NULL DEFAULT '',
    duration    REAL NOT NULL DEFAULT 0,
    art         TEXT,
    art_mime    TEXT,
    lyrics      TEXT NOT NULL DEFAULT '',
    favorite    INTEGER NOT NULL DEFAULT 0,
    added_at    REAL NOT NULL,
    played_at   REAL,
    play_count  INTEGER NOT NULL DEFAULT 0
);
"""


class Database:
    def __init__(self, path):
        self.path = str(path)
        with closing(self._connect()) as con, con:
            con.executescript(SCHEMA)

    def _connect(self):
        con = sqlite3.connect(self.path, timeout=15)
        con.row_factory = sqlite3.Row
        return con

    def all(self, sql, args=()):
        with closing(self._connect()) as con:
            return [dict(row) for row in con.execute(sql, args)]

    def one(self, sql, args=()):
        rows = self.all(sql, args)
        return rows[0] if rows else None

    def run(self, sql, args=()):
        with closing(self._connect()) as con, con:
            return con.execute(sql, args).rowcount
