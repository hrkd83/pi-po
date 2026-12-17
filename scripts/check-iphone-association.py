#!/usr/bin/env python3
"""Check a signed pi-po pilot IPA against the public and Apple CDN AASA files on macOS."""

import argparse
import json
import os
import plistlib
import re
import stat
import subprocess
import sys
import tempfile
from http.client import HTTPException, HTTPSConnection
from pathlib import Path
from zipfile import BadZipFile, ZipFile

LABEL = r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?"
PILOT = rf"(?:{LABEL}\.)+[a-z]{{2,63}}"
CDN = "app-site-association.cdn-apple.com"


def require(ok, message):
    if not ok:
        raise ValueError(message)


def check_ipa(ipa, host, team, bundle):
    with tempfile.TemporaryDirectory(prefix="pi-po-") as tmp:
        with ZipFile(ipa) as archive:
            for entry in archive.infolist():
                if not entry.filename.startswith("Payload/"):
                    continue
                mode = entry.external_attr >> 16
                require(
                    ".." not in Path(entry.filename).parts and not stat.S_ISLNK(mode),
                    "Unexpected path or link in pilot IPA",
                )
                path = Path(archive.extract(entry, tmp))
                # zipfile drops the executable bit. Restore it for codesign.
                if mode & 0o111 and not entry.is_dir():
                    path.chmod(0o700)
        apps = list((Path(tmp) / "Payload").glob("*.app"))
        require(len(apps) == 1, "Expected one iPhone app in Payload")
        app = apps[0]
        info = plistlib.loads((app / "Info.plist").read_bytes())
        require(info.get("CFBundleIdentifier") == bundle, "Wrong pilot bundle identifier")
        verify = subprocess.run(
            ["/usr/bin/codesign", "--verify", "--deep", "--strict", app],
            capture_output=True,
            check=False,
        )
        require(verify.returncode == 0, "codesign verification failed")
        # Read the signed executable, not the Xcode project or the profile's allowed capabilities.
        signed = subprocess.run(
            ["/usr/bin/codesign", "--display", "--entitlements", ":-", app],
            capture_output=True,
            check=False,
        )
        require(signed.returncode == 0 and signed.stdout, "Cannot read signed entitlements")
        ent = plistlib.loads(signed.stdout)
        require(ent.get("com.apple.developer.team-identifier") == team, "Wrong signed team")
        require(ent.get("application-identifier") == f"{team}.{bundle}", "Wrong signed app ID")
        domains = ent.get("com.apple.developer.associated-domains", [])
        require(
            set(domains) == {f"webcredentials:{host}", f"applinks:{host}"},
            "Signed Associated Domains do not match POCKET_RP_DOMAIN",
        )
        print(f"OK  IPA build {info['CFBundleVersion']} · signature, app ID, webcredentials, applinks")


def fetch_aasa(host, path):
    # HTTPSConnection performs a single TLS-verified GET and never follows redirects.
    conn = HTTPSConnection(host, timeout=30)
    try:
        conn.request("GET", path, headers={"Accept": "application/json"})
        response = conn.getresponse()
        require(response.status == 200, f"HTTP {response.status} from {host}")
        require(response.headers.get_content_type() == "application/json", f"Expected JSON from {host}")
        body = response.read(131073)
        require(len(body) <= 131072, f"AASA exceeds 128 KiB at {host}")
        return json.loads(body)
    finally:
        conn.close()


def check_aasa(data, app_id):
    require(data["webcredentials"]["apps"] == [app_id], "Unexpected webcredentials app ID")
    details = data["applinks"]["details"]
    require(len(details) == 1 and details[0]["appIDs"] == [app_id], "Unexpected applinks app ID")
    routes = details[0]["components"]
    require({"/": "/"} in routes and {"/": "/enroll"} in routes, "Missing enrollment routes")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("ipa", type=Path)
    args = parser.parse_args()
    host = os.getenv("POCKET_RP_DOMAIN", "")
    team = os.getenv("POCKET_APPLE_TEAM_ID", "")
    bundle = os.getenv("POCKET_IOS_BUNDLE_ID", "")
    if not (
        os.getenv("POCKET_IPHONE_PILOT") == "1"
        and len(host) <= 253
        and re.fullmatch(PILOT, host)
        and os.getenv("POCKET_PILOT_CDN_HOST") == host
        and os.getenv("EXPO_PUBLIC_API_URL") == f"https://{host}"
        and re.fullmatch(r"[A-Z0-9]{10}", team)
        and re.fullmatch(r"[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+", bundle)
    ):
        parser.error("Run source scripts/iphone-env.sh with the pilot settings first")
    check_ipa(args.ipa, host, team, bundle)
    origin = fetch_aasa(host, "/.well-known/apple-app-site-association")
    check_aasa(origin, f"{team}.{bundle}")
    print(f"OK  Public AASA · {host}")
    cached = fetch_aasa(CDN, "/a/v1/" + host)
    require(cached == origin, "Apple CDN AASA differs from the public AASA")
    print("OK  Apple CDN AASA matches the public document. Device cache was not tested.")


if __name__ == "__main__":
    try:
        main()
    except (OSError, HTTPException, BadZipFile, plistlib.InvalidFileException, ValueError) as exc:
        sys.exit(f"FAIL  {exc}")
    except (KeyError, TypeError, IndexError):
        sys.exit("FAIL  Invalid IPA or AASA structure")
