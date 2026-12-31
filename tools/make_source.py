#!/usr/bin/env python3
"""Build script matching 34306/jinsb's real repo.json format.

Usage:
  python tools/make_source.py source_template -o public
  python tools/make_source.py source_template --inline default_source.json
"""

import argparse
import base64
import hashlib
import json
import os
import re
import shutil
import sys


def die(msg: str) -> None:
    sys.exit("make_source: " + msg)


def load_json(path: str) -> dict:
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except Exception as e:
        die(f"{path}: {e}")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("folder", nargs="?", default="source_template")
    ap.add_argument("-o", "--out")
    ap.add_argument("--inline")
    args = ap.parse_args()

    if args.out and args.inline:
        die("choose either -o <folder> or --inline <file>")
    if not args.out and not args.inline:
        args.out = "public"

    src = load_json(os.path.join(args.folder, "source.json"))
    if not isinstance(src.get("name"), str) or not src["name"]:
        die('source.json needs "name"')

    valid_kinds = {"switch", "slider", "text", "choice", "note"}
    packages = []
    tweaks_dir = os.path.join(args.folder, "tweaks")

    for name in sorted(os.listdir(tweaks_dir)) if os.path.isdir(tweaks_dir) else []:
        tweak_path = os.path.join(tweaks_dir, name)
        pkg_path = os.path.join(tweak_path, "package.json")
        if not os.path.isfile(pkg_path):
            continue

        p = load_json(pkg_path)
        for k in ("id", "name", "version"):
            if not isinstance(p.get(k), str) or not p[k]:
                die(f'{name}/package.json needs "{k}" (text)')
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,99}", p["id"]):
            die(f'{name}: "id" may hold letters, digits, ".", "-", "_"')
        if any(q["id"] == p["id"] for q, _, _ in packages):
            die(f'{name}: the id {p["id"]} is used twice')
        if p.get("only") not in (None, "duo", "bar"):
            die(f'{name}: "only" must be "duo" or "bar"')
        if "app" in p and not (isinstance(p["app"], str) and re.fullmatch(r"[A-Za-z0-9.-]+", p["app"])):
            die(f'{name}: "app" must be a bundle identifier')

        js_path = os.path.join(tweak_path, "tweak.js")
        if not os.path.isfile(js_path):
            die(f"{name}: missing tweak.js")

        for r in p.get("prefs", []):
            if r.get("kind") not in valid_kinds:
                die(f'{name}: pref "kind" must be one of {sorted(valid_kinds)}')
            if r["kind"] != "note" and not r.get("key"):
                die(f'{name}: pref needs "key"')

        icon_path = os.path.join(tweak_path, "icon.png")
        with open(js_path, encoding="utf-8") as f:
            js_code = f.read()
        packages.append((p, js_code, icon_path if os.path.isfile(icon_path) else None))

    if not packages:
        die("no tweak found in " + tweaks_dir)

    src_icon = os.path.join(args.folder, src.get("icon", "icon.png"))
    index_keys = ("id", "name", "version", "author", "description", "section", "only", "app")

    def b64(path: str) -> str:
        with open(path, "rb") as f:
            return base64.b64encode(f.read()).decode("ascii")

    if args.inline:
        repo = {
            "name": src["name"],
            "description": src.get("description", ""),
            "packages": [],
        }
        if os.path.isfile(src_icon):
            repo["iconData"] = b64(src_icon)
        for p, js, icon in packages:
            entry = {k: p[k] for k in index_keys if k in p}
            entry["prefs"] = p.get("prefs", [])
            entry["script"] = js
            if icon:
                entry["iconData"] = b64(icon)
            repo["packages"].append(entry)
        with open(args.inline, "w", encoding="utf-8", newline="\n") as f:
            json.dump(repo, f, ensure_ascii=False, indent=2)
            f.write("\n")
        print(f"{args.inline}: {len(packages)} tweak(s)")
    else:
        os.makedirs(args.out, exist_ok=True)
        for item in os.listdir(args.out):
            if item == ".gitkeep":
                continue
            full = os.path.join(args.out, item)
            if os.path.isdir(full):
                shutil.rmtree(full)
            else:
                os.remove(full)

        os.makedirs(os.path.join(args.out, "packages"), exist_ok=True)
        os.makedirs(os.path.join(args.out, "icons"), exist_ok=True)

        repo = {
            "name": src["name"],
            "description": src.get("description", ""),
            "packages": [],
        }
        if os.path.isfile(src_icon):
            shutil.copyfile(src_icon, os.path.join(args.out, "icon.png"))
            repo["icon"] = "icon.png"

        for p, js, icon in packages:
            body = {k: p[k] for k in index_keys if k in p}
            body["prefs"] = p.get("prefs", [])
            body["script"] = js
            data = json.dumps(body, ensure_ascii=False, indent=2).encode("utf-8")
            rel = f'packages/{p["id"]}-{p["version"]}.json'
            with open(os.path.join(args.out, rel), "wb") as f:
                f.write(data)

            entry = {k: p[k] for k in index_keys if k in p}
            entry["file"] = rel
            entry["sha256"] = hashlib.sha256(data).hexdigest()
            if icon:
                icon_rel = f'icons/{p["id"]}.png'
                shutil.copyfile(icon, os.path.join(args.out, icon_rel))
                entry["icon"] = icon_rel
            repo["packages"].append(entry)

        repo_path = os.path.join(args.out, "repo.json")
        with open(repo_path, "w", encoding="utf-8", newline="\n") as f:
            json.dump(repo, f, ensure_ascii=False, indent=2)
            f.write("\n")
        print(f"{repo_path}: {len(packages)} tweak(s)")


if __name__ == "__main__":
    main()
