"""Behaviour that differs between Windows and macOS."""

import hashlib
import importlib.util

import pytest

from app import config
from app.api import restart
from app.schema import block_directory as bd

_spec = importlib.util.spec_from_file_location("start", config.REPO_ROOT / "start.py")
start = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(start)


def test_set_as_default_writes_exactly_the_bytes_that_were_checksummed(tmp_path, monkeypatch):
    """Text mode on Windows turns every newline into CRLF. If the saved file
    differs from the checksummed bytes, the app refuses to start."""
    entries = bd.read_default_entries()
    directory = tmp_path / "r-block-directory.md"
    sidecar = tmp_path / "r-block-directory.sha256"
    directory.write_bytes(bd.DIRECTORY_PATH.read_bytes())
    monkeypatch.setattr(bd, "DIRECTORY_PATH", directory)
    monkeypatch.setattr(bd, "SHA_SIDECAR_PATH", sidecar)

    bd.write_default(entries)

    assert hashlib.sha256(directory.read_bytes()).hexdigest() == sidecar.read_text(encoding="utf-8").strip()
    bd.verify_pinned(directory)  # what startup does; raises on a mismatch


@pytest.mark.parametrize(
    "supervised, platform, expected",
    [
        # Started by start.py: exit with the agreed code and let it relaunch.
        ("1", "win32", ("exit", 42)),
        ("1", "darwin", ("exit", 42)),
        # Started by hand: replace the process. Windows needs each argument quoted.
        (None, "win32", ("exec", ["py.exe", '"C:\\My Folder\\x.py"', "--port", "8420"])),
        (None, "darwin", ("exec", ["py.exe", "C:\\My Folder\\x.py", "--port", "8420"])),
    ],
)
def test_restart_uses_the_right_mechanism(monkeypatch, supervised, platform, expected):
    calls = []
    monkeypatch.setattr(restart.os, "_exit", lambda code: calls.append(("exit", code)))
    monkeypatch.setattr(restart.os, "execv", lambda exe, argv: calls.append(("exec", argv)))
    monkeypatch.setattr(restart.sys, "platform", platform)
    monkeypatch.setattr(restart.sys, "orig_argv", ["py.exe", "C:\\My Folder\\x.py", "--port", "8420"])
    if supervised:
        monkeypatch.setenv(restart.SUPERVISED_ENV, supervised)
    else:
        monkeypatch.delenv(restart.SUPERVISED_ENV, raising=False)

    restart._default_restart()

    assert calls == [expected]


def test_launcher_finds_the_venv_python_for_each_system(tmp_path):
    assert start.venv_python(tmp_path, "win32") == tmp_path / ".venv" / "Scripts" / "python.exe"
    assert start.venv_python(tmp_path, "darwin") == tmp_path / ".venv" / "bin" / "python"


def test_launcher_reads_the_tunnel_address_from_the_cloudflared_log():
    log = "INF |  https://quiet-river-12.trycloudflare.com  |"
    assert start.tunnel_url(log) == "https://quiet-river-12.trycloudflare.com"
    assert start.tunnel_url("INF starting tunnel") is None


@pytest.mark.parametrize("rows", [3, 4])  # a QR code has an odd number of rows, so both shapes matter
def test_launcher_draws_two_qr_rows_per_text_line_without_losing_any_module(rows):
    matrix = [[(r * 3 + c) % 2 == 0 or r == c for c in range(5)] for r in range(rows)]

    lines = start.qr_lines(matrix)

    top_and_bottom = {" ": (False, False), "▀": (True, False), "▄": (False, True), "█": (True, True)}
    drawn = []
    for line in lines:
        drawn.append([top_and_bottom[ch][0] for ch in line])
        drawn.append([top_and_bottom[ch][1] for ch in line])
    assert drawn[:rows] == matrix
    assert all(not any(row) for row in drawn[rows:])  # padding stays light


def test_launcher_prints_a_qr_code_that_matches_the_link(capsys):
    qrcode = pytest.importorskip("qrcode")
    url = "https://quiet-river-12.trycloudflare.com"

    start.print_qr(url)

    expected = qrcode.QRCode(border=2)
    expected.add_data(url)
    expected.make()
    printed = capsys.readouterr().out.splitlines()
    assert printed == ["  " + line for line in start.qr_lines(expected.get_matrix())]


def test_launcher_scripts_have_the_line_endings_their_system_needs():
    attributes = (config.REPO_ROOT / ".gitattributes").read_text(encoding="utf-8")
    assert "*.command text eol=lf" in attributes
    assert "*.bat text eol=crlf" in attributes
