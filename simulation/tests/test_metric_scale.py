"""Issue #78 (ADR-0005): automatic metric scale, wall items, yaw and openings."""

import copy
import json
import math
from pathlib import Path

import pytest

from safetwin_sim.engines.physics_shake import run_physics_shake
from safetwin_sim.layout_fix import fix_layout
from safetwin_sim.perception import (
    apply_metric_scale,
    make_metric_twin,
    openings_from_detections,
    snap_yaw_to_wall,
    yaw_from_rotation,
)

CONTRACTS = Path(__file__).resolve().parents[2] / "contracts"
DEMO35 = CONTRACTS / "fixtures" / "demo35" / "room-session.json"

# Category priors as passed by the backend (backend/app/attributes/categories.py, #56).
PRIORS = {
    "bookshelf": (0.8, 1.9, 0.3),
    "bed": (1.6, 0.5, 2.0),
    "desk": (1.2, 0.75, 0.6),
    "office_chair": (0.65, 1.1, 0.65),
    "armchair": (0.85, 0.9, 0.85),
    "air_conditioner": (0.85, 0.3, 0.22),
    "rug": (1.6, 0.01, 2.3),
    "picture_frame": (0.5, 0.7, 0.03),
    "curtain": (1.4, 2.4, 0.05),
    "door": (0.9, 2.0, 0.05),
}


def obj(oid, label, size, position=(0.0, 0.0, 0.0), yaw=0.0, **extra):
    w, h, d = size
    return {
        "id": oid,
        "label": label,
        "dimensionsM": {"width": w, "height": h, "depth": d, "source": "model_estimate"},
        "transform": {"position": list(position), "rotation": [0.0, yaw, 0.0], "scale": [1, 1, 1]},
        "physics": {"massKg": 20, "anchored": "unknown", "mobility": "static"},
        "attributes": {},
        **extra,
    }


def half(size):
    return tuple(v / 2 for v in size)


ROOM = {"name": "Scanned room", "dimensionsM": {"width": 2.0, "length": 2.0, "height": 1.1}}


# --- Scale -------------------------------------------------------------------------------


def test_anchor_median_recovers_the_scale_and_scales_positions():
    objects = [
        obj("obj_01", "bed", half(PRIORS["bed"]), (-0.5, 0.0, 0.0)),
        obj("obj_02", "bookshelf", half(PRIORS["bookshelf"]), (0.5, 0.0, -0.4)),
        obj("obj_03", "office_chair", half(PRIORS["office_chair"]), (0.3, 0.0, 0.4)),
    ]
    out, room, report = apply_metric_scale(objects, ROOM, PRIORS)
    assert report["scale"] == pytest.approx(2.0) and report["spread"] == pytest.approx(0.0)
    assert set(report["anchors"]) == {"obj_01", "obj_02", "obj_03"}
    bed = out[0]
    assert (bed["dimensionsM"]["width"], bed["dimensionsM"]["depth"]) == pytest.approx((1.6, 2.0))
    assert bed["dimensionsM"]["confidence"] == 0.7 and report["clamped"] == []
    # Positions are scaled by 2 and the footprint is re-centred on the origin.
    assert out[1]["transform"]["position"][0] - out[0]["transform"]["position"][0] == pytest.approx(
        2.0
    )
    assert room["dimensionsM"]["height"] == 2.6
    assert room["dimensionsM"]["width"] >= 2.5 and room["dimensionsM"]["length"] >= 2.5
    assert objects[0]["dimensionsM"]["width"] == 0.8  # input unchanged


def test_fewer_than_two_anchors_means_no_scale_and_a_warning():
    objects = [obj("obj_01", "bed", (0.8, 0.25, 1.0)), obj("obj_02", "rug", (1.0, 0.01, 1.0))]
    out, room, report = apply_metric_scale(objects, ROOM, PRIORS)
    assert report["scale"] is None and "need 2" in report["warnings"][0]
    assert out == objects and room == ROOM


def test_clamp_pulls_implausible_axes_to_the_prior_and_lowers_confidence():
    objects = [
        obj("obj_01", "bed", PRIORS["bed"], (-1.0, 0, 0)),
        obj("obj_02", "bookshelf", PRIORS["bookshelf"], (1.0, 0, 0)),
        obj("obj_03", "desk", (1.2, 0.44, 0.6), (0, 0, 1.0)),  # SAM 3D's flat desk
        obj("obj_04", "rug", (0.9, 0.03, 0.6), (0, 0, -1.0)),
    ]
    out, _, report = apply_metric_scale(objects, ROOM, PRIORS)
    desk, rug = out[2], out[3]
    assert desk["dimensionsM"]["height"] == 0.75
    assert {"objectId": "obj_03", "axis": "height", "fromM": 0.44, "toM": 0.75} in report["clamped"]
    assert desk["dimensionsM"]["confidence"] == pytest.approx(
        out[0]["dimensionsM"]["confidence"] / 2, abs=0.01
    )
    # Rugs come in any footprint: only the height is clamped.
    assert (rug["dimensionsM"]["width"], rug["dimensionsM"]["depth"]) == (0.9, 0.6)
    assert rug["dimensionsM"]["height"] == 0.01


def test_decor_keeps_its_scanned_shape_and_bed_headboards_are_plausible():
    objects = [
        obj("obj_01", "bed", (1.6, 1.04, 2.0), (-1.0, 0, 0)),  # headboard: within 0.3-1.3
        obj("obj_02", "bookshelf", PRIORS["bookshelf"], (1.0, 0, 0)),
        obj("obj_03", "picture_frame", (0.35, 0.35, 0.017), (0, 1.2, 1.0)),  # decor
        obj("obj_04", "curtain", (1.8, 2.3, 0.24), (0, 0, -1.0)),  # depth impossible
        obj("obj_05", "office_chair", PRIORS["office_chair"], (0, 0, 0.5)),
    ]
    out, _, report = apply_metric_scale(objects, ROOM, PRIORS)
    by_id = {o["id"]: o["dimensionsM"] for o in out}
    assert by_id["obj_01"]["height"] == pytest.approx(1.04)
    assert (by_id["obj_03"]["width"], by_id["obj_03"]["height"]) == pytest.approx((0.35, 0.35))
    assert by_id["obj_04"]["depth"] == 0.05 and by_id["obj_04"]["height"] == pytest.approx(2.3)
    assert [(c["objectId"], c["axis"]) for c in report["clamped"]] == [("obj_04", "depth")]


def test_bed_height_outside_its_range_is_clamped():
    objects = [
        obj("obj_01", "bed", (1.6, 1.6, 2.0), (-1.0, 0, 0)),
        obj("obj_02", "bookshelf", PRIORS["bookshelf"], (1.0, 0, 0)),
        obj("obj_03", "office_chair", PRIORS["office_chair"], (0, 0, 0.5)),
    ]
    out, _, report = apply_metric_scale(objects, ROOM, PRIORS)
    assert out[0]["dimensionsM"]["height"] == 0.5
    assert {"objectId": "obj_01", "axis": "height", "fromM": 1.6, "toM": 0.5} in report["clamped"]


def test_room_box_touches_the_outermost_objects():
    objects = [
        obj("obj_01", "bed", PRIORS["bed"], (-1.5, 0, 0)),  # x -2.3 … -0.7, z -1 … 1
        obj("obj_02", "bookshelf", PRIORS["bookshelf"], (1.6, 0, -0.5)),  # x 1.2 … 2.0
        obj("obj_03", "office_chair", PRIORS["office_chair"], (0.5, 0, 0.5)),
        obj("obj_04", "rug", (2.5, 0.01, 2.5), (0, 0, 0)),  # floor covering: ignored
    ]
    _, room, _ = apply_metric_scale(objects, ROOM, PRIORS)
    dims = room["dimensionsM"]
    assert dims["width"] == pytest.approx(4.3 + 0.2)  # span 4.3 m + 0.1 m per side
    assert dims["length"] == 2.5  # span 2.0 + 0.2 = 2.2 m < the 2.5 m minimum


def test_wall_items_take_the_wall_nearest_to_the_furniture_not_the_room_box():
    """#103 finding 2: with a wide room box the frame snapped to the camera wall."""
    objects = [
        obj("obj_01", "bed", PRIORS["bed"], (-1.5, 0, 0)),
        obj("obj_02", "bookshelf", PRIORS["bookshelf"], (1.6, 0, -0.5)),
        obj("obj_03", "office_chair", PRIORS["office_chair"], (0.5, 0, 0.5)),
        obj("obj_04", "picture_frame", (0.35, 0.35, 0.02), (1.95, 1.6, 0.7)),  # right wall
        obj("obj_05", "air_conditioner", (0.85, 0.28, 0.24), (1.7, 2.2, -0.4)),
        obj("obj_06", "curtain", (1.8, 2.3, 0.05), (-0.5, 0.2, -1.05)),
    ]
    out, room, _ = apply_metric_scale(objects, ROOM, PRIORS)
    walls = {o["id"]: o["attributes"].get("wall") for o in out}
    assert walls["obj_04"] == "+x" and walls["obj_05"] == "+x" and walls["obj_06"] == "-z"
    fixed = {o["id"]: o for o in fix_layout(out, room["dimensionsM"])["objects"]}
    half_w = room["dimensionsM"]["width"] / 2
    frame = fixed["obj_04"]["transform"]
    assert frame["position"][0] == pytest.approx(half_w - 0.01, abs=0.01)  # on the +x wall
    assert frame["rotation"][1] == pytest.approx(-math.pi / 2)  # facing into the room


def test_a_wall_item_above_furniture_takes_that_furniture_s_wall():
    """#105 view B: the AC hangs above the bookshelf on the back wall, but its centre is
    nearer the right side of the footprint."""
    objects = [
        obj("obj_01", "desk", PRIORS["desk"], (0.9, 0, 0.3)),  # x up to 1.5 m
        obj("obj_02", "bookshelf", (0.8, 1.6, 0.4), (0.9, 0, -0.9)),  # back edge z -1.1
        obj("obj_03", "office_chair", PRIORS["office_chair"], (-0.8, 0, -0.2)),
        obj("obj_04", "air_conditioner", (0.85, 0.3, 0.24), (1.35, 2.1, -0.9)),  # +x 0.15, -z 0.2
        obj("obj_05", "picture_frame", (0.35, 0.35, 0.02), (1.45, 1.4, 0.9)),  # not above
    ]
    out, room, _ = apply_metric_scale(objects, ROOM, PRIORS)
    walls = {o["id"]: o["attributes"].get("wall") for o in out}
    assert walls["obj_04"] == "-z"  # the bookshelf's wall; the nearest side would be +x
    assert walls["obj_05"] == "+x"  # nothing below: the nearest side
    fixed = {o["id"]: o for o in fix_layout(out, room["dimensionsM"])["objects"]}
    ac = fixed["obj_04"]["transform"]
    assert ac["position"][2] == pytest.approx(-room["dimensionsM"]["length"] / 2 + 0.12, abs=0.01)
    assert ac["rotation"][1] == pytest.approx(0.0)


def test_standard_furniture_clamps_height_only_and_doors_every_axis():
    objects = [
        obj("obj_01", "bed", PRIORS["bed"], (-1.0, 0, 0)),
        obj("obj_02", "bookshelf", (0.8, 1.9, 0.5), (1.0, 0, 0)),  # deep, seen at an angle
        obj("obj_03", "office_chair", PRIORS["office_chair"], (0, 0, 0.5)),
        obj("obj_04", "door", (0.39, 1.0, 0.11), (1.5, 0, 1.0)),  # half-visible door
    ]
    out, _, report = apply_metric_scale(objects, ROOM, PRIORS)
    by_id = {o["id"]: o["dimensionsM"] for o in out}
    assert by_id["obj_02"]["depth"] == 0.5  # plausible: no mesh stretch
    assert (by_id["obj_04"]["width"], by_id["obj_04"]["height"]) == (0.9, 2.0)
    assert {c["objectId"] for c in report["clamped"]} == {"obj_04"}


# --- Openings ----------------------------------------------------------------------------


def test_doors_and_windows_become_openings_on_the_nearest_wall():
    room = {"width": 4.0, "length": 3.0}
    objects = [
        obj("obj_01", "bed", (1.6, 0.5, 2.0)),
        obj("obj_02", "door", (0.05, 2.0, 0.9), (1.9, 0.1, 0.4)),  # thin along x: +x wall
        obj("obj_03", "window", (1.2, 1.2, 0.1), (-0.5, 0.9, -1.4)),
    ]
    remaining, openings, warnings = openings_from_detections(objects, room)
    assert [o["id"] for o in remaining] == ["obj_01"] and warnings == []
    door, window = openings
    assert door == {
        "id": "door_01",
        "kind": "door",
        "position": [2.0, 0.0, 0.4],
        "widthM": 0.9,
        "heightM": 2.0,
    }
    assert window["id"] == "window_01" and window["position"] == [-0.5, 0.9, -1.5]


def test_no_door_is_a_warning_and_marked_doors_are_kept():
    marked = [{"id": "door_01", "kind": "door", "position": [0, 0, 1.5], "widthM": 0.9}]
    _, openings, warnings = openings_from_detections([], {"width": 4, "length": 3}, existing=marked)
    assert openings == marked and warnings == []
    assert "No door" in openings_from_detections([], {"width": 4, "length": 3})[2][0]


# --- Wall items in the layout fix ------------------------------------------------------


def test_wall_items_go_onto_their_wall_facing_the_room_and_are_static():
    room = {"width": 4.0, "length": 3.0, "height": 2.6}
    objects = [
        obj(
            "obj_01",
            "air_conditioner",
            (0.85, 0.3, 0.24),
            (1.7, 2.1, 0.2),
            attributes={"mount": "floor"},
        ),
        obj("obj_02", "picture_frame", (0.5, 0.7, 0.03), (0.0, 1.4, 1.3)),
        obj("obj_03", "curtain", (1.8, 2.4, 0.05), (-0.3, 0.5, -1.4)),
    ]
    out = {o["id"]: o for o in fix_layout(objects, room)["objects"]}
    ac, frame, curtain = out["obj_01"], out["obj_02"], out["obj_03"]
    # The label wins over a stale "floor" mount; back against +x, front facing −x.
    assert ac["transform"]["position"] == pytest.approx([2.0 - 0.12, 2.1, 0.2])
    assert ac["transform"]["rotation"][1] == pytest.approx(-math.pi / 2)
    assert frame["transform"]["position"][2] == pytest.approx(1.5 - 0.015)
    assert frame["transform"]["rotation"][1] == pytest.approx(math.pi)
    # Capped below the ceiling: 2.6 − 2.4 = 0.2 m.
    assert curtain["transform"]["position"] == pytest.approx([-0.3, 0.2, -1.5 + 0.025])
    for item in out.values():
        assert item["physics"]["mobility"] == "static" and item["attributes"]["mount"] == "wall"
        assert item["transform"]["position"][1] > 0


def test_rug_under_furniture_is_not_an_overlap():
    objects = [obj("obj_01", "bed", (1.6, 0.5, 2.0)), obj("obj_02", "rug", (2.0, 0.01, 1.5))]
    result = fix_layout(objects, {"width": 4, "length": 4, "height": 2.6})
    assert result["moves"] == [] and result["warnings"] == []


def test_wall_items_are_fixed_in_physics_shake():
    room = json.loads((CONTRACTS / "fixtures" / "demo-room.json").read_text(encoding="utf-8"))
    room = copy.deepcopy(room)
    room["objects"] = [
        obj(
            "obj_01",
            "air_conditioner",
            (0.85, 0.3, 0.24),
            (1.8, 2.0, 0.0),
            attributes={"mount": "wall"},
        )
    ]
    scenario = {
        "id": "s",
        "durationSec": 5,
        "groundMotion": {
            "type": "synthetic_sine",
            "amplitudeM": 0.2,
            "frequencyHz": 1.5,
            "seed": 1,
        },
    }
    assert run_physics_shake(room, scenario)["events"] == []


# --- Yaw ---------------------------------------------------------------------------------


@pytest.mark.parametrize(
    "rotation, expected",
    [
        ([0, 0, 0, 1], math.pi),  # camera identity: front away from camera = room −z
        ([0, 1, 0, 0], 0.0),  # 180° about y: front toward the camera = room +z
        ([0, math.sin(math.pi / 4), 0, math.cos(math.pi / 4)], -math.pi / 2),
        ([[0, 1, 0, 0]], 0.0),  # fal's batch row
    ],
)
def test_yaw_from_sam3d_rotation(rotation, expected):
    assert yaw_from_rotation(rotation) == pytest.approx(expected, abs=1e-6)


def test_yaw_snaps_to_face_away_from_the_nearest_wall_within_20_degrees():
    room = {"width": 4.0, "length": 3.0}
    near_px = [1.6, 0.0, 0.0]  # nearest wall +x → facing yaw −π/2
    assert snap_yaw_to_wall(math.radians(-80), near_px, room) == pytest.approx(-math.pi / 2)
    assert snap_yaw_to_wall(math.radians(-60), near_px, room) == pytest.approx(math.radians(-60))


# --- Acceptance on the real scan (#35 / #77) ----------------------------------------------


@pytest.mark.skipif(not DEMO35.is_file(), reason="contracts/fixtures/demo35 not on this branch")
def test_demo35_acceptance():
    session = json.loads(DEMO35.read_text(encoding="utf-8"))
    result = make_metric_twin(session, PRIORS)
    report, twin = result["report"], result["roomSession"]
    by_label = {o["label"]: o for o in twin["objects"]}
    assert 1.45 <= report["scale"] <= 1.55  # leader's prototype: ≈ 1.52
    assert 1.8 <= by_label["bed"]["dimensionsM"]["depth"] <= 2.2
    assert 0.9 <= by_label["office_chair"]["dimensionsM"]["height"] <= 1.2
    assert 0.65 <= by_label["desk"]["dimensionsM"]["height"] <= 0.85
    assert by_label["bed"]["dimensionsM"]["height"] == pytest.approx(1.04, abs=0.01)
    assert by_label["picture_frame"]["dimensionsM"]["height"] == pytest.approx(0.35, abs=0.01)
    assert twin["room"]["dimensionsM"]["height"] == 2.6
    for label in ("air_conditioner", "picture_frame"):
        assert by_label[label]["physics"]["mobility"] == "static"
        assert by_label[label]["attributes"]["mount"] == "wall"
    assert not any("obj_01" in w and "obj_07" in w for w in report["warnings"])
