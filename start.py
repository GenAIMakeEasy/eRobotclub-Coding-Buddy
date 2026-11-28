#!/usr/bin/env python3
"""Starts R Block Coding Buddy on Windows or macOS.

Double-click "Start R Block Coding Buddy.bat" (Windows) or
"Start R Block Coding Buddy.command" (macOS), or run:  python start.py

It prepares .venv, runs the app server, opens a
Cloudflare Quick Tunnel if cloudflared is installed, and opens the browser.
Closing the window or pressing Ctrl+C stops the server and the tunnel.

Only the standard library is used here, because this runs before the
dependencies are installed.
"""

import argparse
import hashlib
import json
import os
import re
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent
MIN_PYTHON = (3, 10)
DEFAULT_PORT = 8420
# Must match app/api/restart.py.
SUPERVISED_ENV = "RBLOCK_SUPERVISED"
RESTART_EXIT_CODE = 42


class LaunchError(Exception):
    """A problem the person at the keyboard can fix. The message says how."""


def say(text=""):
    print(text, flush=True)


# ---------------------------------------------------------------- small helpers

def venv_python(root, platform=sys.platform):
    if platform == "win32":
        return root / ".venv" / "Scripts" / "python.exe"
    return root / ".venv" / "bin" / "python"


def tunnel_url(log_text):
    match = re.search(r"https://[a-zA-Z0-9.-]+\.trycloudflare\.com", log_text)
    return match.group(0) if match else None


def url_responds(url, timeout=2):
    try:
        with urllib.request.urlopen(url, timeout=timeout):
            return True
    except Exception:
        return False


def wait_for(check, seconds):
    deadline = time.time() + seconds
    while time.time() < deadline:
        if check():
            return True
        time.sleep(1)
    return False


def port_in_use(port):
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.settimeout(1)
        return sock.connect_ex(("127.0.0.1", port)) == 0


def lan_ip():
    """This computer's address on the local network. Sends no data."""
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.connect(("10.255.255.255", 1))
            ip = sock.getsockname()[0]
    except OSError:
        return None
    return None if ip.startswith("127.") else ip


# ---------------------------------------------------------------- setup

def prepare_environment():
    """Creates .venv on first run; installs again only when requirements change."""
    python = venv_python(ROOT)
    if not python.exists():
        if (ROOT / ".venv").exists():
            raise LaunchError(
                "The .venv folder was made on a different computer or system. Delete the .venv folder and start again."
            )
        say("First run: creating the Python environment (.venv)...")
        subprocess.check_call([sys.executable, "-m", "venv", str(ROOT / ".venv")])
    requirements = ROOT / "requirements.txt"
    stamp = ROOT / ".venv" / "requirements.sha256"
    wanted = hashlib.sha256(requirements.read_bytes()).hexdigest()
    if not stamp.exists() or stamp.read_text(encoding="utf-8") != wanted:
        say("Installing dependencies (needs internet; this can take a few minutes)...")
        if subprocess.call([str(python), "-m", "pip", "install", "-q", "-r", str(requirements)]) != 0:
            raise LaunchError("Could not install the dependencies. Check the internet connection and the messages above.")
        stamp.write_text(wanted, encoding="utf-8")
    return python


def read_settings(python):
    """Asks the app's own config, so .env is read exactly the way the server reads it."""
    code = (
        "import json; from app import config; print(json.dumps({'site_gate': bool(config.current_site_password())}))"
    )
    out = subprocess.check_output([str(python), "-c", code], cwd=str(ROOT), encoding="utf-8")
    return json.loads(out.strip().splitlines()[-1])


# ---------------------------------------------------------------- processes

def start_server(python, port):
    env = dict(os.environ, **{SUPERVISED_ENV: "1", "PYTHONUTF8": "1"})
    command = [str(python), "-m", "uvicorn", "app.api.main:app", "--host", "0.0.0.0", "--port", str(port)]
    return subprocess.Popen(command, cwd=str(ROOT), env=env)


def stop(process):
    if process is None or process.poll() is not None:
        return
    process.terminate()
    try:
        process.wait(timeout=10)
    except subprocess.TimeoutExpired:
        process.kill()


def start_tunnel(port):
    """A Cloudflare Quick Tunnel: no account needed, but the public address is
    new every time. Returns (process, url), or (None, None) if unavailable."""
    cloudflared = shutil.which("cloudflared")
    if not cloudflared:
        return None, None
    # At login the network may not be up yet, and cloudflared does not retry.
    say("Waiting for network...")
    wait_for(lambda: url_responds("https://1.1.1.1"), 30)
    log_path = Path(tempfile.gettempdir()) / "rblock-cloudflared.log"
    for attempt in range(1, 4):
        with open(log_path, "wb") as log:
            process = subprocess.Popen(
                [cloudflared, "tunnel", "--url", "http://localhost:%d" % port], stdout=log, stderr=subprocess.STDOUT
            )

        def read_url():
            return tunnel_url(log_path.read_text(encoding="utf-8", errors="replace"))

        wait_for(lambda: read_url() or process.poll() is not None, 25)
        url = read_url()
        if url and process.poll() is None:
            return process, url
        stop(process)
        say("Cloudflare Tunnel attempt %d did not come up." % attempt)
        time.sleep(2)
    say("No public link this time. Details: %s" % log_path)
    return None, None


def qr_lines(matrix):
    """Draws a QR code's dark modules with half-block characters, two rows per
    line of text, which keeps the squares roughly square in a terminal."""
    blocks = {(False, False): " ", (True, False): "▀", (False, True): "▄", (True, True): "█"}
    lines = []
    for r in range(0, len(matrix), 2):
        top = matrix[r]
        bottom = matrix[r + 1] if r + 1 < len(matrix) else [False] * len(top)
        lines.append("".join(blocks[(bool(a), bool(b))] for a, b in zip(top, bottom)))
    return lines


def print_qr(url):
    """Runs inside .venv, which has the qrcode package (see show_qr)."""
    import qrcode

    code = qrcode.QRCode(border=2)
    code.add_data(url)
    code.make()
    color = reset = ""
    if sys.stdout.isatty():
        os.system("")  # switches on color support in the Windows console
        # Always black on white: drawn in the terminal's own colors, the code
        # comes out reversed on a dark theme and some phones cannot scan it.
        color, reset = "\033[30;107m", "\033[0m"
    for line in qr_lines(code.get_matrix()):
        say("  " + color + line + reset)


def show_qr(python, url):
    say("  Scan to open on a phone:")
    # call, not check_call: a missing QR code must never stop the app.
    subprocess.call(
        [str(python), str(ROOT / "start.py"), "--print-qr", url], env=dict(os.environ, PYTHONUTF8="1")
    )


def show_ready(python, port, public_url, site_gate):
    say()
    say("Ready.")
    say("  On this computer:  http://localhost:%d" % port)
    ip = lan_ip()
    if ip:
        say("  On the same wifi:  http://%s:%d" % (ip, port))
    if public_url:
        say("  From anywhere:     %s  (changes every start, share it fresh each time)" % public_url)
        if not site_gate:
            say("  WARNING: SITE_PASSWORD is not set. Anyone with this link can use the app and your AI credit.")
        show_qr(python, public_url)
    say()
    say("Keep this window open while students are using it.")
    say("Close this window (or press Ctrl+C) to stop everything.")


def run(args):
    if sys.version_info < MIN_PYTHON:
        raise LaunchError(
            "Python %d.%d or newer is needed (this is %s). Get it from https://www.python.org/downloads/"
            % (MIN_PYTHON + (sys.version.split()[0],))
        )
    say("R Block Coding Buddy")
    say("====================")
    if not (ROOT / "vendor" / "r-block-directory.md").exists():
        raise LaunchError(
            "vendor/r-block-directory.md is missing. Ask HQ for the knowledge pack and unzip it into:\n  %s" % ROOT
        )
    python = prepare_environment()
    if port_in_use(args.port):
        raise LaunchError(
            "Port %d is already in use, probably by an earlier copy of this app. "
            "Close its window, or start with:  --port %d" % (args.port, args.port + 1)
        )

    server = tunnel = None
    try:
        say("Starting the app server on port %d..." % args.port)
        server = start_server(python, args.port)
        health = "http://127.0.0.1:%d/health" % args.port
        wait_for(lambda: server.poll() is not None or url_responds(health), 90)
        if server.poll() is not None or not url_responds(health):
            raise LaunchError("The app server did not start. See the messages above.")
        public_url = None
        if not args.no_tunnel:
            tunnel, public_url = start_tunnel(args.port)
        show_ready(python, args.port, public_url, read_settings(python)["site_gate"])
        if not args.no_browser:
            webbrowser.open("http://localhost:%d" % args.port)

        while True:
            code = server.poll()
            if code == RESTART_EXIT_CODE:
                say("Restarting the app server...")
                server = start_server(python, args.port)
            elif code is not None:
                return code
            # Short sleeps rather than wait(), so Ctrl+C works on Windows too.
            time.sleep(0.5)
    finally:
        if server or tunnel:
            say("Stopping...")
        stop(server)
        stop(tunnel)


def main():
    parser = argparse.ArgumentParser(description="Start R Block Coding Buddy.")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT)
    parser.add_argument("--no-tunnel", action="store_true", help="do not open a public Cloudflare link")
    parser.add_argument("--no-browser", action="store_true", help="do not open the browser")
    parser.add_argument("--print-qr", metavar="URL", help=argparse.SUPPRESS)
    args = parser.parse_args()
    if args.print_qr:
        print_qr(args.print_qr)
        return 0

    # Closing the window sends these; treat them like Ctrl+C so children are stopped.
    def interrupt(signum, frame):
        raise KeyboardInterrupt

    for name in ("SIGTERM", "SIGHUP", "SIGBREAK"):
        if hasattr(signal, name):
            signal.signal(getattr(signal, name), interrupt)

    try:
        return run(args)
    except KeyboardInterrupt:
        return 0
    except LaunchError as problem:
        say()
        say(str(problem))
        return 1
    except subprocess.CalledProcessError as problem:
        say()
        say("A setup step failed: %s" % problem)
        return 1


if __name__ == "__main__":
    sys.exit(main())
