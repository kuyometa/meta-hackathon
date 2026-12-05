"""Issue #105: merge per-photo twins into one metric twin (synthetic views)."""

import copy
import math

import pytest

from safetwin_sim.perception.merge_views import MergeError, _rotate, merge_views


def obj(oid, label, size, x, z, y=0.0, conf=0.8, box=0.1):
    w, h, d = size
    return {
        "id": oid,
        "label": label,
        "confidence": conf,
        "bbox2d": {"x": 0, "y": 0, "width": box, "height": box},
        "dimensionsM": {"width": w, "height": h, "depth": d, "source": "model_estimate"},
        "transform": {"position": [x, y, z], "rotation": [0.0, 0.0, 0.0], "scale": [1, 1, 1]},
        "physics": {"massKg": 20, "anchored": "unknown", "mobility": "static"},
        "attributes": {"mount": "floor"},
    }


# The true room (reference frame).
ROOM = [
    obj("r1", "bed", (1.6, 0.9, 2.0), -1.4, -0.8),
    obj("r2", "armchair", (0.8, 0.95, 0.75), 0.2, -1.4),
    obj("r3", "chair", (0.45, 0.9, 0.5), 0.9, -1.3),
    obj("r4", "rug", (1.6, 0.01, 1.0), 0.3, -0.4),
    obj("r5", "desk", (1.2, 0.75, 0.6), 1.7, 0.6),
    obj("r6", "bookshelf", (0.8, 1.9, 0.3), 1.9, -0.4),
    obj("r7", "wardrobe", (1.0, 2.0, 0.6), -1.5, 1.4),
]


def session(objects, openings=()):
    return {
        "apiVersion": "v1",
        "sessionId": "sess_test",
        "room": {"name": "t", "dimensionsM": {"width": 5, "length": 5, "height": 2.6}},
        "objects": objects,
        "openings": list(openings),
    }


def view_of(ids, yaw, tx, tz, prefix):
    """The given room objects as another camera sees them: p_view = R(yaw)ᵀ·(p − t)."""
    out = []
    for k, o in enumerate(o for o in ROOM if o["id"] in ids):
        v = copy.deepcopy(o)
        x, z = o["transform"]["position"][0] - tx, o["transform"]["position"][2] - tz
        v["transform"]["position"][0], v["transform"]["position"][2] = _rotate((x, z), -yaw)
        v["transform"]["rotation"][1] = -yaw
        v["id"] = f"{prefix}{k + 1}"
        out.append(v)
    return out


def labels(twin):
    return sorted(o["label"] for o in twin["objects"])


def test_known_transform_is_recovered_and_duplicates_merge():
    a = view_of({"r1", "r2", "r3", "r4"}, 0.0, 0.0, 0.0, "a")  # bed view (reference frame)
    b = view_of({"r2", "r3", "r4", "r5", "r6"}, math.radians(35), 0.4, 1.1, "b")  # desk view
    twin, report = merge_views(
        [{"viewId": "A", "roomSession": session(a)}, {"viewId": "B", "roomSession": session(b)}],
        reference="A",
    )
    vb = report["views"]["B"]
    assert vb["method"] == "least_squares"
    assert vb["transform"]["yawDeg"] == pytest.approx(35, abs=0.1)
    assert (vb["transform"]["x"], vb["transform"]["z"]) == pytest.approx((0.4, 1.1), abs=1e-3)
    assert vb["residualM"] < 1e-3 and len(vb["matches"]) == 3  # armchair, chair, rug
    assert labels(twin) == ["armchair", "bed", "bookshelf", "chair", "desk", "rug"]
    assert [o["id"] for o in twin["objects"]] == [f"obj_{k:02d}" for k in range(1, 7)]
    merged = [o for o in twin["objects"] if "viewIds" in o["attributes"]]
    assert sorted(o["label"] for o in merged) == ["armchair", "chair", "rug"]
    assert all(o["attributes"]["viewIds"] == ["A", "B"] for o in merged)
    desk = next(o for o in twin["objects"] if o["label"] == "desk")
    assert desk["attributes"]["viewId"] == "B"
    assert desk["transform"]["rotation"][1] == pytest.approx(0.0, abs=1e-3)  # back in A's frame


def test_reference_defaults_to_most_anchors_and_third_view_joins_via_the_second():
    a = view_of({"r1", "r2", "r3", "r4"}, 0.0, 0.0, 0.0, "a")
    b = view_of({"r2", "r3", "r4", "r5", "r6"}, math.radians(-20), -0.3, 0.8, "b")
    c = view_of({"r1", "r7", "r3"}, math.radians(150), 0.5, -0.5, "c")
    views = [
        {"viewId": "A", "roomSession": session(a)},
        {"viewId": "B", "roomSession": session(b)},
        {"viewId": "C", "roomSession": session(c)},
    ]
    twin, report = merge_views(views)
    assert report["reference"] == "B"  # armchair, chair, desk, bookshelf: 4 anchors
    assert report["views"]["C"]["residualM"] < 1e-3
    assert labels(twin) == sorted(o["label"] for o in ROOM)


def test_more_completely_seen_copy_supplies_the_size():
    a = view_of({"r1", "r2", "r4"}, 0.0, 0.0, 0.0, "a")
    b = view_of({"r1", "r2", "r4"}, math.radians(90), 0.0, 0.0, "b")
    b[0]["dimensionsM"]["height"] = 1.05  # bed seen bigger and more completely in B
    b[0]["bbox2d"]["width"] = 0.5
    twin, _ = merge_views(
        [{"viewId": "A", "roomSession": session(a)}, {"viewId": "B", "roomSession": session(b)}],
        reference="A",
    )
    bed = next(o for o in twin["objects"] if o["label"] == "bed")
    assert bed["dimensionsM"]["height"] == 1.05 and bed["attributes"]["viewId"] == "B"


def test_one_shared_object_uses_the_axis_aligned_yaw():
    a = view_of({"r1", "r2"}, 0.0, 0.0, 0.0, "a")
    c = view_of({"r1", "r7"}, math.radians(180), 0.2, 0.3, "c")
    twin, report = merge_views(
        [{"viewId": "A", "roomSession": session(a)}, {"viewId": "C", "roomSession": session(c)}],
        reference="A",
    )
    vc = report["views"]["C"]
    assert vc["method"] == "single_match" and len(vc["matches"]) == 1
    assert vc["transform"]["yawDeg"] % 90 == pytest.approx(0, abs=1e-6)
    assert labels(twin) == ["armchair", "bed", "wardrobe"]


def test_no_shared_object_or_a_poor_fit_fails_loudly():
    a = view_of({"r1", "r2"}, 0.0, 0.0, 0.0, "a")
    c = view_of({"r5", "r6"}, 0.0, 0.0, 0.0, "c")
    with pytest.raises(MergeError, match="shares no object"):
        merge_views(
            [
                {"viewId": "A", "roomSession": session(a)},
                {"viewId": "C", "roomSession": session(c)},
            ],
            reference="A",
        )


def test_residual_above_half_a_metre_raises():
    a = view_of({"r2", "r3"}, 0.0, 0.0, 0.0, "a")
    b = view_of({"r2", "r3"}, 0.0, 0.0, 0.0, "b")
    # Stretch B: same objects, distances 1.4 m further apart → no rigid fit within 0.5 m.
    b[1]["transform"]["position"][0] += 1.4
    with pytest.raises(MergeError):
        merge_views(
            [
                {"viewId": "A", "roomSession": session(a)},
                {"viewId": "B", "roomSession": session(b)},
            ],
            reference="A",
        )


def test_openings_are_merged_and_deterministic():
    door = {
        "id": "door_01",
        "kind": "door",
        "position": [0.0, 0.0, 2.0],
        "widthM": 0.9,
        "heightM": 2.0,
    }
    a = view_of({"r1", "r2", "r3", "r4"}, 0.0, 0.0, 0.0, "a")
    b = view_of({"r2", "r3", "r4", "r5"}, math.radians(90), 0.0, 0.0, "b")
    door_b = dict(door, position=[*_xz_rot((0.0, 2.0), -math.radians(90))])
    views = [
        {"viewId": "A", "roomSession": session(a, [door])},
        {"viewId": "B", "roomSession": session(b, [door_b])},
    ]
    first = merge_views(views, reference="A")
    assert first == merge_views(copy.deepcopy(views), reference="A")
    twin = first[0]
    assert [o["id"] for o in twin["openings"]] == ["door_01"]


def _xz_rot(p, yaw):
    x, z = _rotate(p, yaw)
    return [x, 0.0, z]


def test_two_chairs_of_the_same_label_match_by_position_not_order():
    extra = obj("r8", "chair", (0.45, 0.9, 0.5), -0.3, 0.4)
    ROOM.append(extra)
    try:
        a = view_of({"r2", "r3", "r8", "r1"}, 0.0, 0.0, 0.0, "a")
        b = view_of({"r8", "r3", "r2", "r5"}, math.radians(60), 0.3, -0.2, "b")
        b.reverse()  # the chairs come in the other order in B
        twin, report = merge_views(
            [
                {"viewId": "A", "roomSession": session(a)},
                {"viewId": "B", "roomSession": session(b)},
            ],
            reference="A",
        )
    finally:
        ROOM.remove(extra)
    assert report["views"]["B"]["residualM"] < 1e-3
    assert labels(twin) == ["armchair", "bed", "chair", "chair", "desk"]
