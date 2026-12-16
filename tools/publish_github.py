#!/usr/bin/env python3
"""Publish 龙游十一味 to GitHub: create repo, push main, create Release, upload demo video.

Usage:
    ./tools/publish_github.sh                 # uses $GITHUB_TOKEN, or `gh auth token`
    GITHUB_TOKEN=ghp_xxx ./tools/publish_github.sh
    ./tools/publish_github.sh --dry-run       # print plan only; no network / no writes

Requires: git, curl, python3. The token needs repo (or public_repo) + workflow scopes.
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
import urllib.parse
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_REPO = "longyou-eleven-tastes"
DEFAULT_TAG = "v1.0.0"
DEFAULT_VIDEO = ROOT.parent / "龙游十一味-BGM纯享剪辑.mp4"
DEFAULT_ASSET = "longyou-eleven-tastes-demo-bgm.mp4"
DEFAULT_NOTES = ROOT / "docs" / "release-notes-v1.0.0.md"
DESCRIPTION = (
    "龙游十一味 · A Taste of Longyou — an immersive, hand-painted Chinese food web experience "
    "with 11 dishes, original BGM, three-track mixer and procedural Web Audio ASMR."
)
TOPICS = [
    "chinese-food", "food", "web-audio", "interactive-design", "creative-coding",
    "digital-art", "vite", "gsap", "longyou", "asmr",
]


def log(msg: str) -> None:
    print(msg, flush=True)


def run(cmd, *, env=None, check=True, capture=True):
    p = subprocess.run(cmd, cwd=str(ROOT), env=env, text=True,
                       stdout=subprocess.PIPE if capture else None,
                       stderr=subprocess.PIPE if capture else None)
    if check and p.returncode != 0:
        raise RuntimeError(
            f"command failed ({p.returncode}): {' '.join(cmd)}\n"
            f"{(p.stdout or '')[-1200:]}\n{(p.stderr or '')[-1200:]}"
        )
    return p


def curl_json(method, url, token, payload=None, timeout=90):
    cmd = [
        "curl", "-sS", "--max-time", str(timeout), "-X", method, url,
        "-H", f"Authorization: Bearer {token}",
        "-H", "Accept: application/vnd.github+json",
        "-H", "User-Agent: longyou-eleven-tastes-publisher",
        "-w", "\n%{http_code}",
    ]
    if payload is not None:
        cmd += ["-H", "Content-Type: application/json", "--data-binary", json.dumps(payload, ensure_ascii=False)]
    p = run(cmd, check=False)
    out = p.stdout or ""
    body, _, code = out.rpartition("\n")
    try:
        status = int(code.strip())
    except ValueError:
        status = 0
    try:
        data = json.loads(body) if body.strip() else {}
    except json.JSONDecodeError:
        data = {"raw": body[:1000]}
    if p.returncode != 0 and status == 0:
        raise RuntimeError(f"curl failed: {p.stderr[-800:]}")
    return status, data


def upload_asset(url, token, video: Path, timeout=900):
    cmd = [
        "curl", "-sS", "--max-time", str(timeout), "-X", "POST", url,
        "-H", f"Authorization: Bearer {token}",
        "-H", "Accept: application/vnd.github+json",
        "-H", "Content-Type: video/mp4",
        "-H", "User-Agent: longyou-eleven-tastes-publisher",
        "--data-binary", f"@{video}",
        "-w", "\n%{http_code}",
    ]
    p = run(cmd, check=False)
    out = p.stdout or ""
    body, _, code = out.rpartition("\n")
    try:
        status = int(code.strip())
    except ValueError:
        status = 0
    try:
        data = json.loads(body) if body.strip() else {}
    except json.JSONDecodeError:
        data = {"raw": body[:1000]}
    if p.returncode != 0 and status == 0:
        raise RuntimeError(f"upload failed: {p.stderr[-800:]}")
    return status, data


def resolve_token():
    token = os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN")
    source = "env"
    if not token and shutil.which("gh"):
        p = run(["gh", "auth", "token"], check=False)
        if p.returncode == 0 and (p.stdout or "").strip():
            token = p.stdout.strip()
            source = "gh auth token"
    return token, source


def git_info():
    branch = run(["git", "rev-parse", "--abbrev-ref", "HEAD"], check=False)
    branch_s = (branch.stdout or "").strip() if branch.returncode == 0 else ""
    if not branch_s:
        sym = run(["git", "symbolic-ref", "--short", "HEAD"], check=False)
        branch_s = (sym.stdout or "").strip() if sym.returncode == 0 else ""
    commit = run(["git", "rev-parse", "--short", "HEAD"], check=False)
    status = run(["git", "status", "--porcelain"], check=False)
    return (
        branch_s,
        (commit.stdout or "").strip() if commit.returncode == 0 else "",
        (status.stdout or "").strip() if status.returncode == 0 else "",
    )


def main() -> int:
    ap = argparse.ArgumentParser(description="Publish 龙游十一味 to GitHub")
    ap.add_argument("--repo", default=os.environ.get("REPO", DEFAULT_REPO))
    ap.add_argument("--tag", default=os.environ.get("TAG", DEFAULT_TAG))
    ap.add_argument("--visibility", choices=["public", "private"], default=os.environ.get("VISIBILITY", "public"))
    ap.add_argument("--video", default=os.environ.get("VIDEO", str(DEFAULT_VIDEO)))
    ap.add_argument("--asset-name", default=os.environ.get("ASSET_NAME", DEFAULT_ASSET))
    ap.add_argument("--notes", default=str(DEFAULT_NOTES))
    ap.add_argument("--dry-run", action="store_true", help="print plan, no network or git writes")
    ap.add_argument("--skip-release", action="store_true")
    args = ap.parse_args()

    repo = args.repo.strip()
    video = Path(args.video).expanduser()
    notes_path = Path(args.notes)
    branch, commit, dirty = git_info()

    log("— 龙游十一味 · GitHub 发布 —")
    log(f"repo dir : {ROOT}")
    log(f"branch   : {branch or '(no git)'}  commit: {commit or '(none)'}")
    if dirty:
        log("warning  : working tree has uncommitted changes; only committed content will be pushed")
    if not commit:
        log("error    : no git commit found. Run: git add -A && git commit -m '…'")
        return 2
    if branch != "main":
        log("warning  : current branch is not main; will push HEAD:main")
    log(f"target   : {args.visibility} repo {repo} (tag {args.tag})")
    if video.exists():
        log(f"video    : {video} ({video.stat().st_size / 1024 / 1024:.1f} MB) → release asset {args.asset_name}")
    else:
        log(f"video    : not found at {video} (release will be created without video)")
    if not notes_path.exists():
        log(f"warning  : release notes not found: {notes_path}")

    token, token_source = resolve_token()
    if args.dry_run:
        log("dry-run  : would authenticate via " + (token_source if token else "missing token") + " and:")
        log(f"          1. GET /user → owner; create/confirm repo {repo}")
        log("          2. add/update git remote origin and push main")
        log("          3. set repository topics")
        log("          4. create release " + args.tag + (" and upload video" if video.exists() and not args.skip_release else ""))
        return 0
    if not token:
        log("error: no GitHub token.")
        log("  Option A (recommended): brew install gh && gh auth login && ./tools/publish_github.sh")
        log("  Option B: create a Personal Access Token with `repo` + `workflow` scopes and run:")
        log("            GITHUB_TOKEN=... ./tools/publish_github.sh")
        log("  See docs/publishing.md.")
        return 2

    status, me = curl_json("GET", "https://api.github.com/user", token)
    if status != 200 or "login" not in me:
        log(f"error: GitHub auth failed (HTTP {status}): {me.get('message', me)}")
        return 3
    owner = me["login"]
    log(f"auth     : {owner} ({me.get('name') or 'no display name'}) via {token_source}")

    # 1) repo exists?
    status, info = curl_json("GET", f"https://api.github.com/repos/{owner}/{repo}", token)
    created = False
    if status == 404:
        payload = {
            "name": repo, "description": DESCRIPTION, "private": args.visibility == "private",
            "has_issues": True, "has_wiki": False, "auto_init": False,
        }
        status, info = curl_json("POST", "https://api.github.com/user/repos", token, payload)
        if status not in (201, 200):
            log(f"error: could not create repo (HTTP {status}): {info.get('message', info)}")
            if isinstance(info.get("errors"), list):
                log(json.dumps(info["errors"], ensure_ascii=False))
            return 4
        created = True
        log(f"repo     : created https://github.com/{owner}/{repo}")
    elif status == 200:
        if (info.get("owner") or {}).get("login", "").lower() != owner.lower():
            log(f"error: {owner}/{repo} exists but is owned by {info.get('owner', {}).get('login')}")
            return 4
        log(f"repo     : exists https://github.com/{owner}/{repo}")
    else:
        log(f"error: repo lookup failed (HTTP {status}): {info.get('message', info)}")
        return 4

    # 2) remote + push
    remote_url = f"https://github.com/{owner}/{repo}.git"
    cur = run(["git", "remote", "get-url", "origin"], check=False)
    if cur.returncode != 0:
        run(["git", "remote", "add", "origin", remote_url])
    else:
        old = (cur.stdout or "").strip()
        if old != remote_url and f"github.com/{owner}/{repo}" not in old:
            log(f"error: existing origin points elsewhere: {old}")
            log("       remove it or set it to " + remote_url + " then rerun.")
            return 5
        run(["git", "remote", "set-url", "origin", remote_url])

    fd, askpass = tempfile.mkstemp(prefix="longyou-askpass-")
    try:
        with os.fdopen(fd, "w") as f:
            f.write("#!/bin/sh\ncase \"$1\" in\n  *Username*) printf '%s\\n' x-access-token ;;\n  *Password*) printf '%s\\n' \"$GITHUB_TOKEN\" ;;\nesac\n")
        os.chmod(askpass, 0o700)
        env = os.environ.copy()
        env.update({"GIT_ASKPASS": askpass, "GIT_TERMINAL_PROMPT": "0", "GITHUB_TOKEN": token})
        refspec = "main" if branch == "main" else "HEAD:main"
        p = run(["git", "push", "-u", "origin", refspec], env=env, check=False)
        if p.returncode != 0:
            err = (p.stderr or "")[-1500:]
            log("error: git push failed")
            log(err)
            if "workflow" in err.lower():
                log("hint: the repo contains .github/workflows/build.yml; your token needs the `workflow` scope.")
            return 6
        log("push     : main pushed")
    finally:
        try:
            os.unlink(askpass)
        except OSError:
            pass

    # 3) topics (best effort)
    status, t = curl_json("PUT", f"https://api.github.com/repos/{owner}/{repo}/topics", token, {"names": TOPICS})
    log("topics   : " + ("ok" if status == 200 else f"skipped (HTTP {status}: {t.get('message', '')})"))

    # 4) release + video asset
    if args.skip_release:
        log("release  : skipped (--skip-release)")
    else:
        status, rel = curl_json("GET", f"https://api.github.com/repos/{owner}/{repo}/releases/tags/{urllib.parse.quote(args.tag)}", token)
        if status == 404:
            body = notes_path.read_text(encoding="utf-8") if notes_path.exists() else ""
            payload = {
                "tag_name": args.tag, "target_commitish": "main",
                "name": f"龙游十一味 · A Taste of Longyou — {args.tag}",
                "body": body, "draft": False, "prerelease": False,
            }
            status, rel = curl_json("POST", f"https://api.github.com/repos/{owner}/{repo}/releases", token, payload)
        if status not in (200, 201):
            log(f"error: release failed (HTTP {status}): {rel.get('message', rel)}")
            return 7
        rel_id = rel["id"]
        log(f"release  : {rel.get('html_url', '')}")

        if video.exists():
            assets = rel.get("assets") or []
            existing = next((a for a in assets if a.get("name") == args.asset_name and a.get("state") == "uploaded"), None)
            if existing:
                log(f"video    : already uploaded → {existing.get('browser_download_url')}")
            else:
                log(f"video    : uploading {video.stat().st_size / 1024 / 1024:.1f} MB …")
                up_url = (
                    "https://uploads.github.com/repos/"
                    f"{owner}/{repo}/releases/{rel_id}/assets?name={urllib.parse.quote(args.asset_name)}"
                )
                status, asset = upload_asset(up_url, token, video)
                if status not in (200, 201):
                    log(f"error: video upload failed (HTTP {status}): {asset.get('message', asset)}")
                    log("       the repo and release are published; upload the video manually in the GitHub UI.")
                    return 8
                log(f"video    : uploaded → {asset.get('browser_download_url')}")
        else:
            log("video    : skipped (file not found)")

    log("")
    log(f"done ✓  repo   : https://github.com/{owner}/{repo}")
    log(f"        release: https://github.com/{owner}/{repo}/releases/tag/{urllib.parse.quote(args.tag)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
