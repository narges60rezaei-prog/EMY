import io
import sys
import wave
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "android/app/src/main/python"))
from glasswave import create_app  # noqa: E402

H = {"X-GlassWave": "1"}


def wav_bytes():
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as out:
        out.setnchannels(1)
        out.setsampwidth(2)
        out.setframerate(8000)
        out.writeframes(b"\0\0" * 8000)
    return buffer.getvalue()


def upload(client, data, name="song.wav"):
    return client.post("/api/tracks", data={"file": (io.BytesIO(data), name)}, headers=H)


@pytest.fixture
def client(tmp_path):
    return create_app(tmp_path).test_client()


def test_import_play_favorite_delete(client, tmp_path):
    first = upload(client, wav_bytes(), "آهنگ من.wav")
    assert first.status_code == 201
    track = first.get_json()["track"]
    assert track["title"] == "آهنگ من"
    assert track["duration"] == pytest.approx(1.0)
    assert upload(client, wav_bytes()).get_json()["created"] is False

    url = f"/api/tracks/{track['id']}"
    part = client.get(f"/media/{track['id']}", headers={"Range": "bytes=0-9"})
    assert part.status_code == 206 and len(part.data) == 10
    part.close()
    assert client.put(url + "/favorite", json={"favorite": True}, headers=H).status_code == 204
    assert client.post(url + "/played", headers=H).status_code == 204
    saved = client.get("/api/tracks").get_json()[0]
    assert saved["favorite"] == 1 and saved["play_count"] == 1
    assert client.delete(url, headers=H).status_code == 204
    assert client.get("/api/tracks").get_json() == []
    assert list((tmp_path / "music").iterdir()) == []


def test_rejects_non_audio_and_leaves_no_file(client, tmp_path):
    assert upload(client, b"not audio", "fake.mp3").status_code == 415
    assert list((tmp_path / "music").iterdir()) == []


def test_write_needs_header_and_local_host(client):
    assert client.delete("/api/tracks/1").status_code == 403
    assert client.get("/", headers={"Host": "evil.example"}).status_code == 403
    assert client.get("/").status_code == 200


def test_token_protects_android_server(tmp_path):
    client = create_app(tmp_path, token="secret").test_client()
    assert client.get("/api/tracks").status_code == 403
    assert client.get("/?t=wrong").status_code == 403
    assert client.get("/?t=secret").status_code == 302
    assert client.get("/api/tracks").status_code == 200
