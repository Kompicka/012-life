"""Face detection, recognition and clustering for the 012_Life photobook.

Heavy dependencies (face_recognition / dlib) are only needed when build.py is
run with --faces — i.e. in GitHub Actions.  Results are cached per source-file
content hash in _cache/faces/, so only new photos are ever processed.

People are named via people/labels.json: {"labels": {"<face_id>": "Name"}}.
The owner creates it from the admin review page (clusters of unnamed faces),
and names propagate to future photos automatically: a new face inherits the
name of its cluster's majority label, or of the nearest labeled face.
"""
from __future__ import annotations

import hashlib
import json
import os
import sys
from pathlib import Path

import numpy as np

CACHE_VERSION = "v1"          # bump only if detector params change (orphans labels!)
CLUSTER_THRESHOLD = 0.5       # chinese whispers edge distance
MATCH_THRESHOLD = 0.45        # nearest-labeled-face fallback
FACE_CROP_EDGE = 176          # admin review crop size
CHIP_EDGE = 320               # person avatar chip size


def _sha1_file(path: Path) -> str:
    h = hashlib.sha1()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def _face_id(pid: str, photo_id: str, box: tuple) -> str:
    t, r, b, l = box
    return hashlib.sha1(f"{pid}/{photo_id}:{t}:{r}:{b}:{l}".encode()).hexdigest()[:16]


def _detect(web_path: Path, cache_file: Path, model: str) -> dict:
    if cache_file.is_file():
        try:
            return json.loads(cache_file.read_text())
        except Exception:
            pass
    import face_recognition
    img = face_recognition.load_image_file(web_path)
    boxes = face_recognition.face_locations(img, number_of_times_to_upsample=1,
                                            model=model)
    encs = face_recognition.face_encodings(img, boxes, num_jitters=1)
    data = {"size": [img.shape[1], img.shape[0]],
            "boxes": [list(b) for b in boxes],
            "encodings": [e.tolist() for e in encs]}
    cache_file.parent.mkdir(parents=True, exist_ok=True)
    cache_file.write_text(json.dumps(data))
    return data


def _save_crop(web_path: Path, box: tuple, out: Path, edge: int) -> None:
    from PIL import Image
    t, r, b, l = box
    with Image.open(web_path) as im:
        w, h = im.size
        mh, mw = int((b - t) * 0.35), int((r - l) * 0.35)  # margin around face
        crop = im.crop((max(0, l - mw), max(0, t - mh),
                        min(w, r + mw), min(h, b + mh)))
        crop.thumbnail((edge, edge), Image.LANCZOS)
        out.parent.mkdir(parents=True, exist_ok=True)
        crop.convert("RGB").save(out, "JPEG", quality=85)


def run_faces(photo_jobs, parties, build_dir: Path, cache_dir: Path,
              labels_file: Path) -> list[dict]:
    import dlib

    model = os.environ.get("FACE_MODEL", "hog")
    labels: dict[str, str] = {}
    if labels_file.is_file():
        labels = json.loads(labels_file.read_text(encoding="utf-8")).get("labels", {})
    print(f"-- faces: model={model}, {len(labels)} labeled faces on record")

    faces = []  # {fid, pid, photo, box(t,r,b,l), size(w,h), enc, web_path}
    for pid, photo, src in photo_jobs:
        web_path = build_dir / photo["w"]
        cache_file = cache_dir / "faces" / CACHE_VERSION / f"{_sha1_file(src)}.json"
        fresh = not cache_file.is_file()
        data = _detect(web_path, cache_file, model)
        if fresh:
            print(f"  detected {len(data['boxes']):2d} faces in {pid}/{photo['id']}")
        for box, enc in zip(data["boxes"], data["encodings"]):
            faces.append({"fid": _face_id(pid, photo["id"], tuple(box)),
                          "pid": pid, "photo": photo, "box": tuple(box),
                          "size": data["size"], "enc": np.array(enc),
                          "web_path": web_path})

    print(f"-- faces: {len(faces)} faces total in {len(photo_jobs)} photos")
    if not faces:
        return []

    # cluster
    dvecs = [dlib.vector(f["enc"].tolist()) for f in faces]
    cluster_ids = dlib.chinese_whispers_clustering(dvecs, CLUSTER_THRESHOLD)
    clusters: dict[int, list[dict]] = {}
    for f, cid in zip(faces, cluster_ids):
        f["cluster"] = int(cid)
        clusters.setdefault(int(cid), []).append(f)

    # name clusters by majority of labeled members
    labeled = [f for f in faces if f["fid"] in labels]
    cluster_name: dict[int, str] = {}
    for cid, members in clusters.items():
        votes: dict[str, int] = {}
        for f in members:
            if f["fid"] in labels:
                votes[labels[f["fid"]]] = votes.get(labels[f["fid"]], 0) + 1
        if votes:
            cluster_name[cid] = max(votes, key=votes.get)

    # assign names; fallback = nearest labeled face
    lab_encs = np.array([f["enc"] for f in labeled]) if labeled else None
    lab_names = [labels[f["fid"]] for f in labeled]
    for f in faces:
        name = labels.get(f["fid"]) or cluster_name.get(f["cluster"])
        if name is None and lab_encs is not None:
            dists = np.linalg.norm(lab_encs - f["enc"], axis=1)
            i = int(dists.argmin())
            if dists[i] < MATCH_THRESHOLD:
                name = lab_names[i]
        f["name"] = name

    # write per-photo face data (normalized x,y,w,h) + admin crops
    admin_clusters = []
    for cid, members in sorted(clusters.items(), key=lambda kv: -len(kv[1])):
        entry = {"id": cid, "name": cluster_name.get(cid), "faces": []}
        for f in members:
            t, r, b, l = f["box"]
            iw, ih = f["size"]
            f["photo"]["faces"].append({
                "n": f["name"], "fid": f["fid"],
                "b": [round(l / iw, 4), round(t / ih, 4),
                      round((r - l) / iw, 4), round((b - t) / ih, 4)],
            })
            crop_rel = f"img/faces/{f['fid']}.jpg"
            _save_crop(f["web_path"], f["box"], build_dir / crop_rel, FACE_CROP_EDGE)
            entry["faces"].append({"fid": f["fid"], "crop": crop_rel,
                                   "party": f["pid"], "photo": f["photo"]["id"],
                                   "name": f["name"]})
        admin_clusters.append(entry)

    data_dir = build_dir / "data"
    data_dir.mkdir(exist_ok=True)
    (data_dir / "faces.json").write_text(
        json.dumps({"clusters": admin_clusters}, ensure_ascii=False),
        encoding="utf-8")

    # people summary + avatar chips (largest named face per person)
    people: dict[str, dict] = {}
    for f in faces:
        if not f["name"]:
            continue
        p = people.setdefault(f["name"], {"name": f["name"], "photos": set(),
                                          "parties": set(), "best": None})
        p["photos"].add((f["pid"], f["photo"]["id"]))
        p["parties"].add(f["pid"])
        t, r, b, l = f["box"]
        area = (r - l) * (b - t)
        if p["best"] is None or area > p["best"][0]:
            p["best"] = (area, f)

    out = []
    for name, p in sorted(people.items(), key=lambda kv: -len(kv[1]["photos"])):
        import unicodedata, re
        slug = unicodedata.normalize("NFKD", name)
        slug = "".join(c for c in slug if not unicodedata.combining(c))
        slug = re.sub(r"[^A-Za-z0-9]+", "-", slug).strip("-").lower() or "x"
        chip_rel = f"img/chips/{slug}.jpg"
        bf = p["best"][1]
        _save_crop(bf["web_path"], bf["box"], build_dir / chip_rel, CHIP_EDGE)
        out.append({"name": name, "slug": slug, "chip": chip_rel,
                    "count": len(p["photos"]),
                    "parties": sorted(p["parties"])})
    print(f"-- faces: {len(out)} named people, "
          f"{sum(1 for f in faces if not f['name'])} unnamed faces "
          f"(label them on admin.html)")
    return out
