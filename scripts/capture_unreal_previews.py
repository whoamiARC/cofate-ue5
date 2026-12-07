"""Prepare a native COFATE catalogue capture and publish its rendered results."""

import argparse
import json
from hashlib import sha256
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / "frontend/public/assets/unreal-preview"
INDEX = ROOT / "frontend/src/world/unrealPreviews.json"
OUTFITS = ("blazer", "hoodie", "field", "cardigan", "apron", "scholar", "rider")
RIGS = tuple(range(8))


def prepare(catalogue, working_dir, characters_only=False, scenes_only=False):
    scenes = json.loads(catalogue.read_text(encoding="utf-8-sig"))
    dorm = "compact-loft-dorm"
    ordered = {dorm: scenes[dorm], **scenes}
    shots = []
    for scene, level in ([(dorm, scenes[dorm])] if characters_only else ordered.items()):
        if not characters_only:
            shots.append({"scene": scene, "map": level, "file": "scene-" + scene})
        if scene == dorm and not scenes_only:
            for rig in RIGS:
                for outfit in OUTFITS:
                    for kind in ("look", "portrait"):
                        shots.append({
                            "scene": dorm, "map": level, "file": f"{kind}-{rig}-{outfit}",
                            "appearance": rig, "outfit": outfit, "portrait": kind == "portrait",
                        })
    working_dir.mkdir(parents=True, exist_ok=True)
    output = working_dir / "raw"
    output.mkdir(exist_ok=True)
    (working_dir / "shots.json").write_text(
        json.dumps({"output": output.as_posix(), "shots": shots}, indent=2) + "\n", encoding="utf-8"
    )
    print(f"{len(shots)} render jobs")


def publish(working_dir):
    from PIL import Image, ImageOps, ImageStat

    data = json.loads((working_dir / "shots.json").read_text(encoding="utf-8"))
    output = Path(data["output"])
    existing = json.loads(INDEX.read_text(encoding="utf-8")) if INDEX.exists() else {}
    results = {}
    staged = working_dir / "webp"
    staged.mkdir(exist_ok=True)
    for shot in data["shots"]:
        slug = shot["file"]
        with Image.open(output / (slug + ".png")) as original:
            image = original.convert("RGB")
            if image.width < 600 or image.height < 500 or max(ImageStat.Stat(image).stddev) < 8:
                raise ValueError(f"{slug} has no usable viewport render")
            if slug.startswith("scene-"):
                thumb = ImageOps.contain(image, (720, 600), Image.Resampling.LANCZOS)
            elif shot.get("portrait"):
                width, height = image.size
                half = round(height * .37)
                eye_level = round(height * .47)
                thumb = image.crop((width // 2 - half, eye_level - half, width // 2 + half, eye_level + half))
                thumb.thumbnail((480, 480), Image.Resampling.LANCZOS)
            else:
                thumb = ImageOps.fit(image, (640, 600), Image.Resampling.LANCZOS)
            thumb.save(staged / (slug + ".webp"), "WEBP", quality=85, method=6)
        version = sha256((staged / (slug + ".webp")).read_bytes()).hexdigest()[:10]
        results[slug] = f"/assets/unreal-preview/{slug}.webp?v={version}"
    PUBLIC.mkdir(parents=True, exist_ok=True)
    for slug in results:
        (PUBLIC / (slug + ".webp")).write_bytes((staged / (slug + ".webp")).read_bytes())
    INDEX.write_text(json.dumps({**existing, **results}, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    print(f"Published {len(results)} native viewport previews")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("workspace", type=Path)
    parser.add_argument("--catalogue", type=Path)
    options = parser.add_mutually_exclusive_group()
    options.add_argument("--characters-only", action="store_true")
    options.add_argument("--scenes-only", action="store_true")
    options = parser.parse_args()
    if options.catalogue:
        prepare(options.catalogue, options.workspace.resolve(), options.characters_only, options.scenes_only)
    else:
        publish(options.workspace.resolve())
