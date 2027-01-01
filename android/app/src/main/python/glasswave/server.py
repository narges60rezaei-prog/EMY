"""Flask application and the entry point used by the Android app."""
import hmac
import threading
import time
from pathlib import Path

from flask import (Flask, abort, jsonify, make_response, redirect,
                   render_template, request, send_from_directory)
from werkzeug.serving import make_server

from .db import Database
from .library import Library, UnsupportedFile

COOKIE = "gw_token"


def create_app(data_dir, token=None):
    data_dir = Path(data_dir).resolve()
    data_dir.mkdir(parents=True, exist_ok=True)
    app = Flask(__name__)
    library = Library(Database(data_dir / "library.db"), data_dir)

    @app.before_request
    def guard():
        # Reject DNS-rebinding requests that reach localhost under another name.
        if request.host.split(":")[0] not in ("127.0.0.1", "localhost"):
            abort(403)
        # On Android other apps can reach localhost, so require a secret cookie.
        if token:
            if request.path == "/" and hmac.compare_digest(
                    request.args.get("t", "").encode(), token.encode()):
                response = make_response(redirect("/"))
                response.set_cookie(COOKIE, token, httponly=True, samesite="Strict")
                return response
            if not hmac.compare_digest(
                    request.cookies.get(COOKIE, "").encode(), token.encode()):
                abort(403)
        # Other web sites cannot set this header, which blocks CSRF.
        if request.method not in ("GET", "HEAD") and request.headers.get("X-GlassWave") != "1":
            abort(403)

    @app.get("/")
    def index():
        return render_template("index.html")

    @app.get("/api/tracks")
    def tracks():
        return jsonify(library.list())

    @app.post("/api/tracks")
    def upload():
        file = request.files.get("file")
        if not file:
            return jsonify(error="no_file"), 400
        try:
            track, created = library.add(file)
        except UnsupportedFile:
            return jsonify(error="unsupported"), 415
        except OSError:
            return jsonify(error="storage"), 507
        return jsonify(track=track, created=created), 201 if created else 200

    @app.delete("/api/tracks/<int:track_id>")
    def delete(track_id):
        if not library.delete(track_id):
            abort(404)
        return "", 204

    @app.put("/api/tracks/<int:track_id>/favorite")
    def favorite(track_id):
        value = bool((request.get_json(silent=True) or {}).get("favorite"))
        if not library.db.run("UPDATE tracks SET favorite = ? WHERE id = ?", (value, track_id)):
            abort(404)
        return "", 204

    @app.post("/api/tracks/<int:track_id>/played")
    def played(track_id):
        if not library.db.run(
                "UPDATE tracks SET played_at = ?, play_count = play_count + 1 WHERE id = ?",
                (time.time(), track_id)):
            abort(404)
        return "", 204

    @app.get("/api/tracks/<int:track_id>/lyrics")
    def lyrics(track_id):
        track = library.get(track_id) or abort(404)
        return jsonify(lyrics=track["lyrics"])

    @app.get("/media/<int:track_id>")
    def media(track_id):
        track = library.get(track_id) or abort(404)
        # conditional=True answers Range requests, which seeking needs.
        return send_from_directory(library.music, track["filename"],
                                   mimetype=track["mime"], conditional=True)

    @app.get("/art/<int:track_id>")
    def art(track_id):
        track = library.get(track_id)
        if not track or not track["art"]:
            abort(404)
        return send_from_directory(library.art, track["art"], mimetype=track["art_mime"])

    return app


_server = None


def start(data_dir, token, preferred_port=8765):
    """Start the server in a background thread (called from Java). Returns the port."""
    global _server
    if _server is None:
        app = create_app(data_dir, token)
        try:
            _server = make_server("127.0.0.1", preferred_port, app, threaded=True)
        except (OSError, SystemExit):  # werkzeug exits when the port is busy
            _server = make_server("127.0.0.1", 0, app, threaded=True)
        threading.Thread(target=_server.serve_forever, daemon=True).start()
    return _server.server_port
