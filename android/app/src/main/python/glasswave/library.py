"""Import audio files and read their metadata with mutagen."""
import base64
import hashlib
import os
import sqlite3
import time
import uuid
from pathlib import Path

import mutagen
from mutagen.flac import FLAC, Picture
from mutagen.id3 import ID3
from mutagen.mp3 import MP3
from mutagen.mp4 import MP4
from mutagen.wave import WAVE

# mutagen class -> (extension, mime type)
FORMATS = {
    MP3: (".mp3", "audio/mpeg"),
    FLAC: (".flac", "audio/flac"),
    MP4: (".m4a", "audio/mp4"),
    WAVE: (".wav", "audio/wav"),
}
PUBLIC = ("id, title, artist, album, duration, favorite, added_at, played_at, "
          "play_count, art IS NOT NULL AS has_art, lyrics != '' AS has_lyrics")


class UnsupportedFile(Exception):
    pass


def _first(value):
    if isinstance(value, (list, tuple)):
        value = value[0] if value else ""
    return str(value or "").strip()


def read_metadata(path):
    """Return (extension, mime, metadata) detected from the file content."""
    try:
        audio = mutagen.File(path)
    except Exception as error:  # mutagen raises many types on broken files
        raise UnsupportedFile("damaged") from error
    fmt = next((v for k, v in FORMATS.items() if isinstance(audio, k)), None)
    if fmt is None:
        raise UnsupportedFile("format")

    meta = {"title": "", "artist": "", "album": "", "lyrics": "",
            "duration": float(getattr(audio.info, "length", 0) or 0),
            "art": None, "art_mime": None}
    tags = audio.tags
    if isinstance(tags, ID3):  # MP3 and WAV
        for key, frame in (("title", "TIT2"), ("artist", "TPE1"), ("album", "TALB")):
            if frame in tags:
                meta[key] = _first(tags[frame].text)
        for picture in tags.getall("APIC"):
            meta["art"], meta["art_mime"] = picture.data, picture.mime
            break
        for lyrics in tags.getall("USLT"):
            meta["lyrics"] = str(lyrics.text)
            break
    elif isinstance(audio, MP4) and tags is not None:
        for key, atom in (("title", "\xa9nam"), ("artist", "\xa9ART"),
                          ("album", "\xa9alb"), ("lyrics", "\xa9lyr")):
            meta[key] = _first(tags.get(atom))
        covers = tags.get("covr")
        if covers:
            meta["art"] = bytes(covers[0])
            meta["art_mime"] = "image/png" if meta["art"].startswith(b"\x89PNG") else "image/jpeg"
    elif isinstance(audio, FLAC):
        if tags is not None:
            for key in ("title", "artist", "album", "lyrics"):
                meta[key] = _first(tags.get(key))
        pictures = list(audio.pictures)
        if not pictures and tags is not None and tags.get("metadata_block_picture"):
            try:
                pictures = [Picture(base64.b64decode(tags["metadata_block_picture"][0]))]
            except Exception:
                pictures = []
        if pictures:
            meta["art"], meta["art_mime"] = pictures[0].data, pictures[0].mime

    # Only serve real raster images; tags are untrusted input.
    if meta["art_mime"] not in ("image/jpeg", "image/png", "image/webp"):
        meta["art"] = meta["art_mime"] = None
    return fmt[0], fmt[1], meta


class Library:
    def __init__(self, db, data_dir):
        self.db = db
        self.music = Path(data_dir) / "music"
        self.art = Path(data_dir) / "art"
        self.music.mkdir(parents=True, exist_ok=True)
        self.art.mkdir(parents=True, exist_ok=True)

    def list(self):
        return self.db.all(f"SELECT {PUBLIC} FROM tracks ORDER BY title COLLATE NOCASE")

    def get(self, track_id):
        return self.db.one("SELECT * FROM tracks WHERE id = ?", (track_id,))

    def add(self, upload):
        """Save an uploaded file. Returns (track, created)."""
        original = os.path.basename(upload.filename or "").strip() or "track"
        temp = self.music / f"{uuid.uuid4().hex}.part"
        try:
            upload.save(temp)
            digest = hashlib.sha256()
            with temp.open("rb") as handle:
                for block in iter(lambda: handle.read(1 << 20), b""):
                    digest.update(block)
            sha = digest.hexdigest()
            existing = self.db.one(f"SELECT {PUBLIC} FROM tracks WHERE sha256 = ?", (sha,))
            if existing:
                return existing, False

            extension, mime, meta = read_metadata(temp)
            filename = sha[:32] + extension
            art_name = None
            if meta["art"]:
                art_name = sha[:32] + ".img"
                (self.art / art_name).write_bytes(meta["art"])
            os.replace(temp, self.music / filename)
            try:
                self.db.run(
                    "INSERT INTO tracks (sha256, filename, mime, title, artist, album,"
                    " duration, art, art_mime, lyrics, added_at)"
                    " VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                    (sha, filename, mime, meta["title"] or Path(original).stem,
                     meta["artist"], meta["album"], meta["duration"], art_name,
                     meta["art_mime"], meta["lyrics"], time.time()))
            except sqlite3.IntegrityError:  # same file imported twice at once
                pass
            track = self.db.one(f"SELECT {PUBLIC} FROM tracks WHERE sha256 = ?", (sha,))
            return track, True
        finally:
            temp.unlink(missing_ok=True)

    def delete(self, track_id):
        track = self.get(track_id)
        if not track:
            return False
        self.db.run("DELETE FROM tracks WHERE id = ?", (track_id,))
        (self.music / track["filename"]).unlink(missing_ok=True)
        if track["art"]:
            (self.art / track["art"]).unlink(missing_ok=True)
        return True
