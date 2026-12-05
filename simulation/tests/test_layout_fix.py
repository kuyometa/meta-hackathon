import copy
import json

import pytest

from safetwin_sim.layout_fix import GAP_M, fix_layout


def box(obj_id, label, x, y, z, w, h, d, yaw=0.0, mount=None):
    obj = {
        "id": obj_id,
        "label": label,
        "transform": {"position": [x, y, z], "rotation": [0.0, yaw, 0.0], "scale": [1, 1, 1]},
        "dimensionsM": {"width": w, "height": h, "depth": d, "source": "model_estimate"},
        "attributes": {},
    }
    if mount:
        obj["attributes"]["mount"] = mount
    return obj


def pos(result, obj_id):
    return next(o for o in result["objects"] if o["id"] == obj_id)["transform"]["position"]


def test_floor_objects_snap_to_floor_and_wall_objects_stay():
    objects = [
        box("obj_01", "sofa", -1.0, 0.04, 0.0, 1.4, 0.6, 0.5),
        box("obj_02", "television", 1.0, 0.7, -1.0, 0.6, 0.35, 0.05),
        box("obj_03", "lamp", 0.5, 0.9, 1.0, 0.3, 0.3, 0.3, mount="wall"),
    ]
    result = fix_layout(objects)
    assert pos(result, "obj_01")[1] == 0.0
    assert pos(result, "obj_02") == [1.0, 0.7, -1.0]
    assert pos(result, "obj_03") == [0.5, 0.9, 1.0]
    assert result["moves"] == [
        {"objectId": "obj_01", "axis": "y", "deltaM": -0.04, "reason": "floor_snap"}
    ]


def test_mount_floor_overrides_wall_label():
    result = fix_layout([box("obj_01", "shelf", 0, 0.2, 0, 1, 1, 0.3, mount="floor")])
    assert pos(result, "obj_01")[1] == 0.0


def test_smaller_object_moves_along_least_overlap_axis_with_gap():
    sofa = box("obj_01", "sofa", 0.0, 0.0, 0.0, 2.0, 0.8, 1.0)
    table = box("obj_02", "coffee_table", 0.3, 0.0, 0.6, 1.0, 0.45, 0.6)
    result = fix_layout([sofa, table])
    # table spans x -0.2..0.8, z 0.3..0.9; sofa x -1..1, z -0.5..0.5
    # overlap x = 1.0, z = 0.2 → move along z, away from the sofa (+z) by 0.2 + gap
    assert pos(result, "obj_01") == [0.0, 0.0, 0.0]
    assert pos(result, "obj_02") == pytest.approx([0.3, 0.0, 0.6 + 0.2 + GAP_M])
    assert result["moves"] == [
        {"objectId": "obj_02", "axis": "z", "deltaM": 0.23, "reason": "overlap"}
    ]
    sofa_front = 0.5
    table_back = pos(result, "obj_02")[2] - 0.3
    assert table_back - sofa_front == pytest.approx(GAP_M)


def test_largest_never_moves_and_chain_resolves():
    objects = [
        box("obj_01", "wardrobe", 0.0, 0.0, 0.0, 2.0, 2.0, 0.6),
        box("obj_02", "chair", 0.8, 0.0, 0.2, 0.5, 0.9, 0.5),
        box("obj_03", "plant", 1.0, 0.0, 0.3, 0.3, 0.5, 0.3),
    ]
    result = fix_layout(objects)
    assert pos(result, "obj_01") == [0.0, 0.0, 0.0]
    assert result["warnings"] == []
    assert all(m["objectId"] != "obj_01" for m in result["moves"])


def test_yaw_turns_the_footprint():
    # a 2 × 0.4 m bench turned 90° occupies 0.4 in x and 2 in z
    bench = box("obj_01", "bench", 0.0, 0.0, 0.0, 2.0, 0.5, 0.4, yaw=1.5708)
    stool = box("obj_02", "stool", 0.5, 0.0, 0.0, 0.3, 0.5, 0.3)
    result = fix_layout([bench, stool])
    assert result["moves"] == []


def test_room_bounds_are_respected():
    objects = [
        box("obj_01", "sofa", 1.0, 0.0, 0.0, 2.0, 0.8, 1.0),
        box("obj_02", "table", 1.7, 0.0, 0.0, 0.6, 0.5, 0.6),
    ]
    result = fix_layout(objects, {"width": 4.0, "length": 5.0})
    x = pos(result, "obj_02")[0]
    assert x + 0.3 <= 2.0 + 1e-9  # stays inside the 4 m wide room


def test_blocked_by_wall_falls_back_to_other_axis():
    # the table should move +z, but the wall at z = 1.0 stops it; it moves along x instead
    sofa = box("obj_01", "sofa", -0.5, 0.0, 0.5, 1.4, 0.6, 0.5)
    table = box("obj_02", "table", 0.1, 0.0, 0.6, 0.8, 0.2, 0.4)
    result = fix_layout([sofa, table], {"width": 4.0, "length": 2.0})
    assert result["warnings"] == []
    assert [m["axis"] for m in result["moves"]] == ["x"]
    assert pos(result, "obj_02")[0] - 0.4 == pytest.approx(0.2 + GAP_M)


def test_clean_room_has_no_moves():
    objects = [
        box("obj_01", "sofa", -1.0, 0.0, 0.0, 1.4, 0.6, 0.5),
        box("obj_02", "table", 1.0, 0.0, 0.0, 0.8, 0.4, 0.5),
    ]
    result = fix_layout(objects)
    assert result["moves"] == [] and result["warnings"] == []
    assert result["objects"] == objects


def test_input_not_modified_and_deterministic():
    objects = [
        box("obj_01", "sofa", 0.0, 0.05, 0.0, 2.0, 0.8, 1.0),
        box("obj_02", "table", 0.2, 0.0, 0.3, 1.0, 0.45, 0.6),
    ]
    before = copy.deepcopy(objects)
    first = fix_layout(objects)
    assert objects == before
    assert json.dumps(first, sort_keys=True) == json.dumps(fix_layout(objects), sort_keys=True)


def test_unresolvable_overlap_is_reported():
    # room too small: both 2 m wide in a 2 m wide room
    objects = [
        box("obj_01", "sofa", 0.0, 0.0, 0.0, 2.0, 0.8, 1.0),
        box("obj_02", "bench", 0.0, 0.0, 0.1, 2.0, 0.5, 0.9),
    ]
    result = fix_layout(objects, {"width": 2.0, "length": 1.0})
    assert result["warnings"]


def test_an_object_on_top_of_furniture_rests_on_it_and_moves_with_it():
    """#105 view B: the skateboard stands on the bookshelf, it is not on the floor."""
    room = {"width": 3.0, "length": 3.0, "height": 2.6}
    objects = [
        box("obj_01", "bookshelf", 0.6, 0.5, -1.0, 0.8, 1.6, 0.5),  # base 0.5 before the snap
        box("obj_02", "skateboard", 0.7, 2.18, -1.0, 0.18, 0.1, 0.6),  # base 0.08 above the top
        box("obj_03", "desk", 0.6, 0.1, -0.5, 1.2, 0.75, 0.6),  # overlaps: pushes the shelf
        box("obj_04", "office_chair", -0.8, 0.0, 0.5, 0.6, 1.0, 0.6),  # far from the shelf
    ]
    result = fix_layout(objects, room)
    by_id = {o["id"]: o for o in result["objects"]}
    shelf, board = pos(result, "obj_01"), pos(result, "obj_02")
    assert shelf[1] == 0.0 and pos(result, "obj_04")[1] == 0.0
    assert board[1] == pytest.approx(1.6)  # on the shelf's top, not the floor
    assert (board[0] - shelf[0], board[2] - shelf[2]) == pytest.approx((0.1, 0.0))
    assert by_id["obj_02"]["attributes"]["supportedBy"] == "obj_01"
    assert by_id["obj_02"]["attributes"]["heightFromFloorM"] == pytest.approx(1.6)
    assert {m["reason"] for m in result["moves"] if m["objectId"] == "obj_02"} == {"stack"}
    assert not result["warnings"]


def test_no_stacking_when_the_base_is_far_from_the_top_or_mostly_outside():
    objects = [
        box("obj_01", "bookshelf", 0.0, 0.0, 0.0, 0.8, 1.6, 0.4),
        box("obj_02", "skateboard", 0.0, 1.0, 0.0, 0.18, 0.1, 0.6),  # 0.6 m below the top
        box("obj_03", "lamp", 0.5, 1.6, 0.0, 0.3, 0.4, 0.3),  # at the top, 2/3 outside
    ]
    result = fix_layout(objects)
    assert pos(result, "obj_02")[1] == 0.0 and pos(result, "obj_03")[1] == 0.0
    assert all("supportedBy" not in o["attributes"] for o in result["objects"])
