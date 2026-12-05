import json
import struct
from pathlib import Path

import pytest

from safetwin_sim.perception import (
    GlbError,
    box_cxcywh_to_bbox2d,
    build_twin_objects,
    detections_from_fal,
    glb_stats,
    local_bounds,
    normalize_glb,
    read_glb,
    write_glb,
)

FIXTURE = Path(__file__).parent / "fixtures" / "sam3d-test-room.json"


@pytest.fixture
def entries() -> list:
    return json.loads(FIXTURE.read_text(encoding="utf-8"))


@pytest.fixture
def twin(entries) -> dict:
    return build_twin_objects(entries)


def by_label(twin: dict, label: str) -> dict:
    return next(o for o in twin["objects"] if o["label"] == label)


# --- SAM 3 detections -----------------------------------------------------------------


def test_cxcywh_box_becomes_top_left_bbox2d():
    assert box_cxcywh_to_bbox2d([0.5, 0.4, 0.2, 0.6]) == {
        "x": 0.4,
        "y": 0.1,
        "width": 0.2,
        "height": 0.6,
    }


def test_bbox2d_is_clamped_to_the_image():
    box = box_cxcywh_to_bbox2d([0.05, 0.95, 0.2, 0.2])
    assert box == {"x": 0.0, "y": 0.85, "width": 0.15, "height": 0.15}


def test_detections_use_prompt_as_label_and_score_as_confidence():
    response = {
        "metadata": [
            {"index": 1, "score": 0.42, "box": [0.7, 0.5, 0.2, 0.2]},
            {"index": 0, "score": 0.91, "box": [0.3, 0.6, 0.4, 0.3]},
        ]
    }
    detections = detections_from_fal(response, "sofa")
    assert [d["maskIndex"] for d in detections] == [0, 1]  # position, not metadata index
    assert detections[1]["label"] == "sofa"
    assert detections[1]["confidence"] == 0.91
    assert detections[1]["bbox2d"]["x"] == pytest.approx(0.1)
    kept = detections_from_fal(response, "sofa", min_score=0.5)
    assert [d["maskIndex"] for d in kept] == [1]


def test_multi_mask_answer_pairs_by_position_not_metadata_index():
    """Live shape (#105, ``chair`` in view B): ``metadata[k].index`` runs backwards,
    while masks/boxes/scores/metadata at position k describe one instance."""
    office, wooden, armchair = [0.8, 0.6, 0.2, 0.3], [0.5, 0.6, 0.1, 0.2], [0.2, 0.5, 0.25, 0.3]
    response = {
        "masks": [{"url": "m0"}, {"url": "m1"}, {"url": "m2"}],
        "boxes": [office, wooden, armchair],
        "scores": [0.96, 0.96, 0.79],
        "metadata": [
            {"index": 2, "score": 0.96, "box": office},
            {"index": 1, "score": 0.96, "box": wooden},
            {"index": 0, "score": 0.79, "box": armchair},
        ],
    }
    detections = detections_from_fal(response, "chair")
    assert [d["maskIndex"] for d in detections] == [0, 1, 2]
    assert detections[0]["bbox2d"] == box_cxcywh_to_bbox2d(office)  # masks[0] is the office chair
    assert detections[2]["bbox2d"] == box_cxcywh_to_bbox2d(armchair)
    assert [d["confidence"] for d in detections] == [0.96, 0.96, 0.79]


def test_detections_fall_back_to_top_level_lists():
    detections = detections_from_fal({"boxes": [[0.5, 0.5, 0.1, 0.1]], "scores": [0.8]}, "tv")
    assert detections == [
        {
            "label": "tv",
            "maskIndex": 0,
            "confidence": 0.8,
            "bbox2d": {"x": 0.45, "y": 0.45, "width": 0.1, "height": 0.1},
        }
    ]


# --- SAM 3D → room frame --------------------------------------------------------------


def test_photo_left_becomes_room_minus_x(twin, entries):
    sofa_camera_x = entries[0]["translation"][0]
    assert sofa_camera_x > 0  # photo-left in fal's camera frame
    assert by_label(twin, "sofa")["transform"]["position"][0] < 0


def test_farthest_object_from_camera_has_lowest_room_z(twin):
    curtain_z = by_label(twin, "curtain")["transform"]["position"][2]
    assert curtain_z == min(o["transform"]["position"][2] for o in twin["objects"])


def test_floor_is_lowest_floor_object_bottom_and_footprint_is_centred(twin):
    floor_objects = [o for o in twin["objects"] if o["attributes"]["mount"] == "floor"]
    assert min(o["transform"]["position"][1] for o in floor_objects) == 0.0
    xs, zs = [], []
    for o in twin["objects"]:
        x, _, z = o["transform"]["position"]
        w, d = o["dimensionsM"]["width"], o["dimensionsM"]["depth"]
        xs += [x - w / 2, x + w / 2]
        zs += [z - d / 2, z + d / 2]
    assert (min(xs) + max(xs)) / 2 == pytest.approx(0.0, abs=2e-3)
    assert (min(zs) + max(zs)) / 2 == pytest.approx(0.0, abs=2e-3)


def test_wall_objects_keep_their_height(twin):
    assert by_label(twin, "television")["attributes"]["mount"] == "wall"
    assert by_label(twin, "television")["transform"]["position"][1] > 0.5
    assert by_label(twin, "shelf")["transform"]["position"][1] > 0.5


def test_object_fields_follow_spec_and_are_plausible(twin, entries):
    sofa = by_label(twin, "sofa")
    s = entries[0]["scale"][0]
    b = entries[0]["boundsLocal"]
    assert sofa["dimensionsM"]["width"] == pytest.approx(s * (b["max"][0] - b["min"][0]), abs=1e-3)
    assert sofa["dimensionsM"]["source"] == "model_estimate"
    assert sofa["dimensionsM"]["confidence"] is None
    assert sofa["source"] == "sam3"
    assert sofa["physics"] == {"massKg": None, "anchored": "unknown", "mobility": "static"}
    assert sofa["transform"]["rotation"] == [0.0, 0.0, 0.0]
    assert sofa["asset"] == {"kind": "sam3d", "url": None}
    assert by_label(twin, "coffee_table")["displayName"] == "Coffee table"
    for obj in twin["objects"]:
        dims = obj["dimensionsM"]
        assert 0 < dims["width"] < 3 and 0 < dims["height"] < 3 and 0 < dims["depth"] < 3
    room = twin["room"]["dimensionsM"]
    assert 1 < room["width"] < 8 and 1 < room["length"] < 8 and 1 < room["height"] < 4


def test_detections_attach_by_index(entries):
    detections = [{"confidence": 0.9, "bbox2d": {"x": 0, "y": 0, "width": 0.5, "height": 0.5}}]
    twin = build_twin_objects(entries, detections)
    assert twin["objects"][0]["confidence"] == 0.9
    assert twin["objects"][1]["confidence"] is None


def test_root_transform_puts_glb_in_object_frame(twin, entries):
    """s⊙v + translation (no rotation, #103) maps the GLB bounds onto the footprint box."""
    for entry, obj in zip(entries, twin["objects"]):
        root = twin["glbRoots"][obj["id"]]
        s, t = root["scale"], root["translation"]
        assert root["rotation"] == [0.0, 0.0, 0.0, 1.0]
        lo, hi = entry["boundsLocal"]["min"], entry["boundsLocal"]["max"]
        xs = sorted([s[0] * lo[0] + t[0], s[0] * hi[0] + t[0]])
        ys = sorted([s[1] * lo[1] + t[1], s[1] * hi[1] + t[1]])
        zs = sorted([s[2] * lo[2] + t[2], s[2] * hi[2] + t[2]])
        w, h, d = (obj["dimensionsM"][k] for k in ("width", "height", "depth"))
        assert xs == pytest.approx([-w / 2, w / 2], abs=2e-3)
        assert ys == pytest.approx([0.0, h], abs=2e-3)
        assert zs == pytest.approx([-d / 2, d / 2], abs=2e-3)


def test_deterministic(entries):
    assert json.dumps(build_twin_objects(entries)) == json.dumps(build_twin_objects(entries))


def test_rejects_empty_and_bad_input(entries):
    with pytest.raises(ValueError):
        build_twin_objects([])
    bad = dict(entries[0], scale=[1, 0, 1])
    with pytest.raises(ValueError, match="scale"):
        build_twin_objects([bad])


# --- GLB --------------------------------------------------------------------------------


def make_glb(node_translation=(0.0, 0.0, 0.0), image=b"", triangles=1) -> bytes:
    """One mesh: a box POSITION accessor (min/max only) under a translated node."""
    gltf = {
        "asset": {"version": "2.0"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0, "translation": list(node_translation)}],
        "meshes": [{"primitives": [{"attributes": {"POSITION": 0}, "indices": 1}]}],
        "accessors": [
            {
                "componentType": 5126,
                "count": 8,
                "type": "VEC3",
                "min": [-0.5, -0.25, -0.1],
                "max": [0.5, 0.25, 0.1],
            },
            {"componentType": 5123, "count": 3 * triangles, "type": "SCALAR"},
        ],  # fmt: skip
    }
    if image:
        gltf["bufferViews"] = [{"buffer": 0, "byteOffset": 0, "byteLength": len(image)}]
        gltf["images"] = [{"bufferView": 0, "mimeType": "image/png"}]
        gltf["buffers"] = [{"byteLength": len(image)}]
    return write_glb(gltf, image)


def png_header(width: int, height: int) -> bytes:
    return (
        b"\x89PNG\r\n\x1a\n" + struct.pack(">I", 13) + b"IHDR" + struct.pack(">II", width, height)
    )


def test_glb_round_trip_and_bounds_include_node_transform():
    data = make_glb(node_translation=(1.0, 0.0, 0.0))
    gltf, _ = read_glb(data)
    assert gltf["asset"]["version"] == "2.0"
    assert len(data) % 4 == 0
    assert local_bounds(data) == {"min": [0.5, -0.25, -0.1], "max": [1.5, 0.25, 0.1]}


def test_normalize_wraps_scene_in_root_node_without_touching_bin():
    image = png_header(512, 256) + b"\x00" * 7
    data = make_glb(image=image)
    out = normalize_glb(data, [0.0, 0.5, 0.0], [0.0, 1.0, 0.0, 0.0], [2.0, 2.0, 2.0])
    gltf, binary = read_glb(out)
    assert gltf["scenes"][0]["nodes"] == [1]
    assert gltf["nodes"][1]["children"] == [0]
    assert binary[: len(image)] == image
    # scaled ×2, turned 180° about y, lifted so the base is at y = 0
    assert local_bounds(out) == {"min": [-1.0, 0.0, -0.2], "max": [1.0, 1.0, 0.2]}


def test_stats_report_triangles_textures_and_budget_warnings():
    small = glb_stats(make_glb(image=png_header(1024, 1024), triangles=12))
    assert small["triangles"] == 12
    assert small["textures"] == [{"mimeType": "image/png", "size": [1024, 1024]}]
    assert small["warnings"] == []
    big = glb_stats(make_glb(image=png_header(2048, 1024), triangles=20_001))
    assert len(big["warnings"]) == 2


def test_jpeg_texture_size():
    from safetwin_sim.perception.glb import image_size

    sof = b"\xff\xc0" + struct.pack(">HBHH", 17, 8, 600, 800) + b"\x00" * 12
    jpeg = b"\xff\xd8" + b"\xff\xe0" + struct.pack(">H", 4) + b"\x00\x00" + sof
    assert image_size(jpeg) == (800, 600)


def test_invalid_glb_is_rejected():
    with pytest.raises(GlbError):
        read_glb(b"not a glb at all, sorry")
