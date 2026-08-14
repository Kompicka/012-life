#!/usr/bin/env python3
"""012_Life photobook build.

Scans parties/ folders, generates optimized images (thumb + web), parses party
dates from Czech folder names (with EXIF disambiguation), optionally runs face
recognition (scripts/faces.py, CI only), and writes a static site into _build/.

Usage:
    python scripts/build.py            # no face recognition (local preview)
    python scripts/build.py --faces    # with face recognition (CI)
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import shutil
import statistics
import sys
import unicodedata
from datetime import date, datetime
from pathlib import Path

from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parent.parent
PARTIES_DIR = ROOT / "parties"
SITE_DIR = ROOT / "site"
BUILD_DIR = ROOT / "_build"
CACHE_DIR = ROOT / "_cache"
LABELS_FILE = ROOT / "people" / "labels.json"

PHOTO_EXTS = {".jpg", ".jpeg", ".png", ".webp"}
IGNORED_FILES = {"desktop.ini", "thumbs.db", "party.json"}
IGNORED_EXTS = {".ini", ".url", ".db", ".json", ".txt"}

THUMB_EDGE = 480     # long edge of grid thumbnails
WEB_EDGE = 1600      # long edge of lightbox images
THUMB_QUALITY = 78
WEB_QUALITY = 82

CZECH_MONTHS_GENITIVE = [
    "", "ledna", "února", "března", "dubna", "května", "června",
    "července", "srpna", "září", "října", "listopadu", "prosince",
]


def slugify(text: str) -> str:
    text = unicodedata.normalize("NFKD", text)
    text = "".join(c for c in text if not unicodedata.combining(c))
    text = re.sub(r"[^A-Za-z0-9]+", "-", text).strip("-").lower()
    return text or "x"


def file_sha1(path: Path) -> str:
    h = hashlib.sha1()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def exif_datetime(img: Image.Image) -> datetime | None:
    try:
        exif = img.getexif()
        raw = exif.get(36867) or exif.get(306)  # DateTimeOriginal, DateTime
        if not raw:
            sub = exif.get_ifd(0x8769)  # Exif IFD
            raw = sub.get(36867) or sub.get(36868)
        if raw:
            return datetime.strptime(str(raw)[:19], "%Y:%m:%d %H:%M:%S")
    except Exception:
        pass
    return None


# ---------------------------------------------------------------------------
# Folder-name date parsing.  Formats seen in the wild (Czech, inconsistent):
#   "2005_4_30 - Name"            year_month_day  OR year_day_month
#   "2009_24_7 - Name"            year_day_month (24 > 12)
#   "2005 - 05.8 - Name"          Czech day.month
#   "2006 - 7.2 Name"             Czech day.month, no second dash
#   "2011_12_31 - Name"           year_month_day
# A party.json {"title": ..., "date": "YYYY-MM-DD"} in the folder overrides.
# ---------------------------------------------------------------------------

def _candidates(year: int, a: int, b: int, dotted: bool) -> list[date]:
    """Possible dates, most likely convention first."""
    order = [(b, a), (a, b)] if dotted else [(a, b), (b, a)]  # dotted = Czech D.M
    out: list[date] = []
    for m, d in order:
        try:
            c = date(year, m, d)
            if c not in out:
                out.append(c)
        except ValueError:
            continue
    return out


def parse_folder_name(name: str) -> tuple[str, list[date]]:
    """Return (title, candidate dates)."""
    m = re.match(r"^(\d{4})\s*-\s*(\d{1,2})[._](\d{1,2})\.?\s*-?\s*(.+)$", name)
    if m:
        year, a, b, title = int(m[1]), int(m[2]), int(m[3]), m[4].strip()
        return title, _candidates(year, a, b, dotted=True)
    m = re.match(r"^(\d{4})[_\s.-]+(\d{1,2})[_\s.-]+(\d{1,2})\s*-\s*(.+)$", name)
    if m:
        year, a, b, title = int(m[1]), int(m[2]), int(m[3]), m[4].strip()
        return title, _candidates(year, a, b, dotted=False)
    m = re.match(r"^(\d{4})\s*-\s*(.+)$", name)
    if m:
        return m[2].strip(), [date(int(m[1]), 1, 1)]
    return name, []


def pick_date(candidates: list[date], exif_dates: list[datetime]) -> date | None:
    if not candidates:
        if exif_dates:
            return statistics.median_low(sorted(d.date() for d in exif_dates))
        return None
    if len(candidates) == 1 or not exif_dates:
        return candidates[0]
    med = statistics.median_low(sorted(d.date() for d in exif_dates))
    return min(candidates, key=lambda c: abs((c - med).days))


def format_date_cz(d: date | None) -> str:
    if d is None:
        return ""
    return f"{d.day}. {CZECH_MONTHS_GENITIVE[d.month]} {d.year}"


# ---------------------------------------------------------------------------
# Image processing
# ---------------------------------------------------------------------------

def process_image(src: Path, thumb_out: Path, web_out: Path) -> dict | None:
    try:
        with Image.open(src) as im:
            im = ImageOps.exif_transpose(im)
            taken = exif_datetime(im)
            if im.mode not in ("RGB", "L"):
                im = im.convert("RGB")
            w, h = im.size

            def save_resized(out: Path, edge: int, quality: int) -> tuple[int, int]:
                img = im.copy()
                img.thumbnail((edge, edge), Image.LANCZOS)
                out.parent.mkdir(parents=True, exist_ok=True)
                img.convert("RGB").save(out, "JPEG", quality=quality,
                                        progressive=True, optimize=True)
                return img.size

            save_resized(thumb_out, THUMB_EDGE, THUMB_QUALITY)
            ww, wh = save_resized(web_out, WEB_EDGE, WEB_QUALITY)
            return {"w": ww, "h": wh, "ar": round(w / h, 4),
                    "taken": taken.isoformat() if taken else None}
    except Exception as e:
        print(f"  !! skipping unreadable image {src}: {e}", file=sys.stderr)
        return None


# ---------------------------------------------------------------------------
# Main build
# ---------------------------------------------------------------------------

def build(with_faces: bool) -> None:
    if not PARTIES_DIR.is_dir():
        sys.exit("parties/ directory not found")

    if BUILD_DIR.exists():
        shutil.rmtree(BUILD_DIR)
    BUILD_DIR.mkdir(parents=True)

    # 1. static site files
    shutil.copytree(SITE_DIR, BUILD_DIR, dirs_exist_ok=True)
    (BUILD_DIR / ".nojekyll").write_text("")

    parties = []
    photo_jobs = []  # (party, photo_dict, src_path) for the faces pass

    folders = sorted(p for p in PARTIES_DIR.iterdir() if p.is_dir())
    for folder in folders:
        title, candidates = parse_folder_name(folder.name)
        override = {}
        pj = folder / "party.json"
        if pj.is_file():
            try:
                override = json.loads(pj.read_text(encoding="utf-8"))
            except Exception as e:
                print(f"  !! bad party.json in {folder.name}: {e}", file=sys.stderr)

        pid = slugify(folder.name)[:60]
        photos = []
        exif_dates: list[datetime] = []

        files = sorted(f for f in folder.rglob("*") if f.is_file()
                       and f.name.lower() not in IGNORED_FILES
                       and f.suffix.lower() in PHOTO_EXTS)
        print(f"[{folder.name}] {len(files)} photos")
        used_names: set[str] = set()
        for f in files:
            base = slugify(f.stem)[:48]
            n, i = base, 1
            while n in used_names:
                i += 1
                n = f"{base}-{i}"
            used_names.add(n)
            rel_thumb = f"img/{pid}/t/{n}.jpg"
            rel_web = f"img/{pid}/w/{n}.jpg"
            rel_orig = f"img/{pid}/o/{n}{f.suffix.lower()}"
            meta = process_image(f, BUILD_DIR / rel_thumb, BUILD_DIR / rel_web)
            if meta is None:
                continue
            orig_out = BUILD_DIR / rel_orig
            orig_out.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(f, orig_out)
            if meta["taken"]:
                exif_dates.append(datetime.fromisoformat(meta["taken"]))
            photo = {"id": n, "t": rel_thumb, "w": rel_web, "o": rel_orig,
                     "ar": meta["ar"], "taken": meta["taken"], "faces": []}
            photos.append(photo)
            photo_jobs.append((pid, photo, f))

        if not photos:
            continue

        d = pick_date(candidates, exif_dates)
        if override.get("date"):
            d = date.fromisoformat(override["date"])
        if override.get("title"):
            title = override["title"]

        photos.sort(key=lambda p: (p["taken"] or "9999", p["id"]))
        parties.append({
            "id": pid,
            "folder": folder.name,
            "title": title,
            "date": d.isoformat() if d else None,
            "dateCz": format_date_cz(d),
            "year": d.year if d else None,
            "count": len(photos),
            "cover": photos[len(photos) // 3]["t"],
            "photos": photos,
        })

    parties.sort(key=lambda p: p["date"] or "0000")

    # 2. faces (optional)
    people = []
    if with_faces:
        from faces import run_faces  # noqa: deferred import, heavy deps
        people = run_faces(photo_jobs, parties, BUILD_DIR, CACHE_DIR, LABELS_FILE)
    else:
        print("-- face recognition skipped (run with --faces in CI)")

    manifest = {
        "generated": datetime.now().isoformat(timespec="seconds"),
        "title": "012 Life",
        "parties": parties,
        "people": people,
    }
    data_dir = BUILD_DIR / "data"
    data_dir.mkdir(exist_ok=True)
    (data_dir / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8")

    total = sum(p["count"] for p in parties)
    print(f"\nOK: {len(parties)} parties, {total} photos, "
          f"{len(people)} named people -> {BUILD_DIR}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--faces", action="store_true", help="run face recognition")
    args = ap.parse_args()
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    build(args.faces)
