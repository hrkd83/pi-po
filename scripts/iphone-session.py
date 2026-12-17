"""Run only the isolated iPhone stack for a bounded, foreground test session."""

import argparse
import fcntl
import json
import os
import signal
import subprocess
import sys
import time
from pathlib import Path
from urllib.request import ProxyHandler, build_opener

ROOT = Path(__file__).resolve().parent.parent
PRIVATE = ROOT / ".pocket-local"
COMPOSE = [
    "docker",
    "compose",
    "--project-name",
    "pocket-iphone",
    "--env-file",
    ".env.iphone",
    "-f",
    "compose.yaml",
    "-f",
    "compose.iphone.yaml",
]


def get_local(path):
    with build_opener(ProxyHandler({})).open(
        "http://127.0.0.1:3310" + path, timeout=5
    ) as response:
        return json.load(response)


def check_stack():
    # Fail closed if a demo or a different HTTPS relying party is running.
    session = get_local("/api/session")
    if session.get("demoMode") is not False or session.get("entraEnabled") is not True:
        raise SystemExit("Expected Entra with demo mode disabled.")
    apps = get_local("/.well-known/apple-app-site-association")["webcredentials"][
        "apps"
    ]
    config = json.loads(subprocess.check_output([*COMPOSE, "config", "--format", "json"]))
    expected = config["services"]["pocket"]["environment"]["IOS_APP_IDS"]
    if not expected or apps != [expected]:
        raise SystemExit("Missing iPhone pilot association.")


def run(args):
    # Keep compose away from remote Docker contexts, including ambient DOCKER_HOST.
    host = (
        os.getenv("DOCKER_HOST")
        or subprocess.check_output(
            ["docker", "context", "inspect", "--format", "{{.Endpoints.docker.Host}}"],
            text=True,
        ).strip()
    )
    if not host.startswith("unix://") or (
        os.getenv("DOCKER_HOST") and os.getenv("DOCKER_CONTEXT")
    ):
        raise SystemExit("Select a local Docker context without conflicting overrides.")
    active = subprocess.check_output(
        [*COMPOSE, "ps", "-q", "--status", "running"], text=True
    )
    if active.strip():
        raise SystemExit(
            "pocket-iphone is already running. Stop the previous session first."
        )
    try:
        subprocess.run([*COMPOSE, "up", "-d", "--wait", "--no-build"], check=True)
        check_stack()
        print(f"pi-po · local only · {args.minutes} min · Ctrl+C to stop", flush=True)
        time.sleep(args.minutes * 60)
    finally:
        for sig in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
            signal.signal(sig, signal.SIG_IGN)
        # No down -v. Retain the isolated DB and the enrolled credentials.
        subprocess.run([*COMPOSE, "stop"], check=True)


def interrupted(*_):
    raise KeyboardInterrupt


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--minutes", type=int, default=180, metavar="1..360")
    options = parser.parse_args()
    if not 1 <= options.minutes <= 360:
        parser.error("Choose 1–360 minutes.")
    os.chdir(ROOT)
    PRIVATE.mkdir(mode=0o700, exist_ok=True)
    for sig in (signal.SIGTERM, signal.SIGHUP):
        signal.signal(sig, interrupted)
    with (PRIVATE / "session.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            sys.exit("Another iPhone session is active.")
        try:
            run(options)
        except KeyboardInterrupt:
            pass
