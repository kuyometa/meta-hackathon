"""Issue #54: physics prep (metric scale, CoACD hulls, mass/inertia, room MJCF).

Test meshes are generated in code (trimesh boxes exported as GLB), so no binary
fixtures are committed and nothing is downloaded.
"""

import copy
import json
import math
from pathlib import Path

import mujoco
import numpy as np
import pytest
import trimesh

from safetwin_sim.engines.physics_mujoco import FloorMotion
from safetwin_sim.physics_prep import (
    MeshError,
    PhysicsPrepError,
    body_inertial,
    coacd_collision,
    load_mesh,
    metric_scale,
    prepare_object,
    prepare_room,
    to_object_frame,
)

CONTRACTS = Path(__file__).resolve().parents[2] / "contracts"
# Masses as in contract v1.2 (#64) demo-room.json; only used where a fixture has null.
MASSES = {
    "obj_01": 45,
    "obj_02": 25,
    "obj_03": 15,
    "obj_04": 60,
    "obj_05": 18,
    "obj_06": 55,
    "obj_07": 0.1,
}


def demo_room():
    room = json.loads((CONTRACTS / "fixtures" / "demo-room.json").read_text(encoding="utf-8"))
    for obj in room["objects"]:
        if obj["physics"].get("massKg") is None:
            obj["physics"]["massKg"] = MASSES[obj["id"]]
    return room


def sofa_glb(scale=0.5):
    """L-shaped sofa (seat + back, not overlapping), deliberately at the wrong size."""
    seat = trimesh.creation.box((2.0, 0.45, 0.7))
    seat.apply_translation((0, 0.225, 0.1))
    back = trimesh.creation.box((2.0, 0.85, 0.2))
    back.apply_translation((0, 0.425, -0.35))
    mesh = trimesh.util.concatenate([seat, back])
    mesh.apply_scale(scale)
    return mesh.export(file_type="glb")


def sofa_object(**physics):
    return {
        "id": "obj_04",
        "dimensionsM": {"width": 2.0, "height": 0.85, "depth": 0.9},
        "transform": {"position": [0.0, 0.0, 0.9], "rotation": [0, math.pi, 0], "scale": [1, 1, 1]},
        "physics": {"massKg": 60, "anchored": "unknown", "mobility": "movable", **physics},
    }


# --- Metric scale ------------------------------------------------------------------------


def test_metric_scale_brings_bbox_to_confirmed_dimensions():
    mesh = load_mesh(sofa_glb(scale=0.5))
    assert metric_scale(mesh, {"width": 2.0, "height": 0.85, "depth": 0.9}) == pytest.approx(
        (2, 2, 2)
    )
    scaled = to_object_frame(mesh, {"width": 2.2, "height": 0.85, "depth": 0.9})
    lo, hi = scaled.bounds
    assert hi - lo == pytest.approx([2.2, 0.85, 0.9])
    assert lo[1] == pytest.approx(0.0) and (lo[0] + hi[0]) == pytest.approx(0.0, abs=1e-9)
    assert (lo[2] + hi[2]) == pytest.approx(0.0, abs=1e-9)


def test_unreadable_or_flat_mesh_is_a_mesh_error():
    with pytest.raises(MeshError):
        load_mesh(b"not a glb")
    flat = trimesh.Trimesh(vertices=[[0, 0, 0], [1, 0, 0], [0, 0, 1]], faces=[[0, 1, 2]])
    with pytest.raises(MeshError, match="flat"):
        metric_scale(flat, {"width": 1, "height": 1, "depth": 1})


# --- Collision ---------------------------------------------------------------------------


def test_coacd_splits_the_l_shape_and_caches_by_mesh_hash(tmp_path):
    mesh = to_object_frame(load_mesh(sofa_glb()), sofa_object()["dimensionsM"])
    first = coacd_collision(mesh, cache_dir=tmp_path)
    assert first.method == "coacd" and 2 <= first.hull_count <= 8 and not first.cached
    assert len(list(tmp_path.glob("*.json"))) == 1
    second = coacd_collision(mesh, cache_dir=tmp_path)
    assert second.cached and second.hulls == first.hulls
    # Hull volume close to the true volume 0.97 m³ (no voxel pre-pass, see collision.py).
    hull_volume = sum(abs(trimesh.Trimesh(v, f).volume) for v, f in first.hulls)
    assert hull_volume == pytest.approx(mesh.volume, rel=0.02)


def test_non_watertight_mesh_still_decomposes():
    mesh = to_object_frame(load_mesh(sofa_glb()), sofa_object()["dimensionsM"])
    holed = trimesh.Trimesh(mesh.vertices, mesh.faces[1:], process=False)
    assert not holed.is_watertight
    result = coacd_collision(holed)
    assert result.method == "coacd"
    hull_volume = sum(abs(trimesh.Trimesh(v, f).volume) for v, f in result.hulls)
    assert hull_volume == pytest.approx(0.97, rel=0.02)


def test_time_budget_and_missing_mesh_fall_back_to_a_box():
    mesh = to_object_frame(load_mesh(sofa_glb()), sofa_object()["dimensionsM"])
    slow = coacd_collision(mesh, budget_s=0.001)
    assert slow.method == "box" and "budget" in slow.reason and slow.hull_count == 1
    assert coacd_collision(None).method == "box"


def test_primitive_fallback_asset_uses_a_box_without_running_coacd():
    obj = {**sofa_object(), "asset": {"kind": "primitive"}}  # contract v1.2 value
    prepared = prepare_object(obj, sofa_glb())
    assert prepared.collision.method == "box" and prepared.metric_scale is None


# --- Mass, COM, inertia, friction -------------------------------------------------------


def test_box_inertia_matches_the_solid_box_formula():
    obj = sofa_object(inertiaFrom="box")
    inertial = body_inertial(obj, None)
    m, w, h, d = 60, 2.0, 0.85, 0.9
    assert inertial.method == "box" and inertial.com == (0.0, h / 2, 0.0)
    assert inertial.inertia[:3] == pytest.approx(
        (m * (h * h + d * d) / 12, m * (w * w + d * d) / 12, m * (w * w + h * h) / 12)
    )
    assert inertial.friction == 0.4


def test_mesh_inertia_of_a_box_mesh_equals_the_box_formula():
    dims = {"width": 0.8, "height": 1.9, "depth": 0.3}
    mesh = to_object_frame(trimesh.creation.box((1, 1, 1)), dims)
    obj = {"id": "obj_01", "dimensionsM": dims, "physics": {"massKg": 45}}
    from_mesh, from_box = body_inertial(obj, mesh), body_inertial(obj, None)
    assert from_mesh.method == "mesh_volume"
    assert from_mesh.inertia == pytest.approx(from_box.inertia, rel=1e-9, abs=1e-9)
    assert from_mesh.com == pytest.approx(from_box.com)


def test_top_heavy_contents_raise_the_com_and_friction_is_taken_from_the_twin():
    obj = {
        "id": "obj_01",
        "dimensionsM": {"width": 0.8, "height": 1.9, "depth": 0.3},
        "physics": {"massKg": 45, "comHeightM": 1.05, "friction": 0.3},
    }
    inertial = body_inertial(obj, None)
    assert inertial.com[1] == 1.05 and inertial.friction == 0.3


def test_missing_mass_or_impossible_com_is_an_error():
    with pytest.raises(PhysicsPrepError, match="massKg"):
        body_inertial(sofa_object(massKg=None), None)
    with pytest.raises(PhysicsPrepError, match="comHeightM"):
        body_inertial(sofa_object(comHeightM=2.0), None)


# --- Room MJCF ---------------------------------------------------------------------------


def test_demo_room_mjcf_compiles_and_objects_rest_in_place():
    out = prepare_room(demo_room())
    model = mujoco.MjModel.from_xml_string(out["mjcf"])
    data = mujoco.MjData(model)
    for _ in range(500):
        mujoco.mj_step(model, data)
    room = demo_room()
    for obj in room["objects"]:
        body = model.body(obj["id"])
        assert data.xpos[body.id] == pytest.approx(obj["transform"]["position"], abs=2e-3), obj[
            "id"
        ]
    # Body frame = Object.transform: the COM is the inertial offset, raised to
    # physics.comHeightM where the twin sets it (bookshelf 1.05 m in contract v1.2).
    shelf = next(o for o in room["objects"] if o["id"] == "obj_01")
    expected = shelf["physics"].get("comHeightM") or shelf["dimensionsM"]["height"] / 2
    assert model.body("obj_01").ipos[1] == pytest.approx(expected)


def test_anchored_objects_are_welded_to_the_floor_body():
    out = prepare_room(demo_room(), anchored_ids=["obj_01"])
    model = mujoco.MjModel.from_xml_string(out["mjcf"])
    floor = model.body("floor").id
    assert model.body("obj_01").parentid[0] == floor and model.body("obj_01").jntnum[0] == 0
    assert model.body("obj_07").parentid[0] == floor  # physics.anchored == "yes"
    assert model.body("obj_06").jntnum[0] == 1  # free


def test_door_leaves_a_gap_in_the_wall():
    model = mujoco.MjModel.from_xml_string(prepare_room(demo_room())["mjcf"])
    names = [model.geom(i).name for i in range(model.ngeom)]
    pz = [n for n in names if n.startswith("wall_pz")]
    assert "wall_pz_lintel_door_01" in pz and len(pz) == 3
    # No +z wall geom covers the door gap (x in ±0.45 m) below the 2.0 m lintel.
    for i in range(model.ngeom):
        g = model.geom(i)
        if not g.name.startswith("wall_pz") or "lintel" in g.name:
            continue
        x0, x1 = (
            model.geom_pos[i][0] - model.geom_size[i][0],
            model.geom_pos[i][0] + model.geom_size[i][0],
        )
        assert x1 <= -0.45 + 1e-9 or x0 >= 0.45 - 1e-9


def test_same_twin_gives_the_same_mjcf_and_does_not_mutate_it(tmp_path):
    room = demo_room()
    sofa_obj = next(o for o in room["objects"] if o["id"] == "obj_04")
    sofa_obj["asset"] = {**(sofa_obj.get("asset") or {}), "kind": "sam3d"}  # has a mesh now
    before = copy.deepcopy(room)
    meshes = {"obj_04": sofa_glb()}
    first = prepare_room(room, meshes, cache_dir=tmp_path)
    second = prepare_room(room, meshes, cache_dir=tmp_path)
    assert first["mjcf"] == second["mjcf"] and room == before
    sofa = next(p for p in first["objects"] if p.object_id == "obj_04")
    assert sofa.contract_fields()["collision"]["method"] == "coacd"
    assert sofa.contract_fields()["metricScale"] == pytest.approx([2, 2, 2])
    mujoco.MjModel.from_xml_string(first["mjcf"])  # the hull meshes compile


def test_strong_floor_shake_tips_the_bookshelf_in_the_room_scene():
    """End-to-end smoke test: drive floor_x like the #52 shake table."""
    model = mujoco.MjModel.from_xml_string(prepare_room(demo_room())["mjcf"])
    data = mujoco.MjData(model)
    jx = model.joint("floor_x")
    motion = FloorMotion(0.4, 1.0, 7, 1.0, axis=(1.0, 0.0))  # 15.8 m/s² peak along x
    shelf = model.body("obj_01").id
    for i in range(4000):
        t = i * model.opt.timestep
        data.qpos[jx.qposadr[0]], data.qvel[jx.dofadr[0]] = (
            motion.displacement(t),
            motion.velocity(t),
        )
        mujoco.mj_step(model, data)
    up = data.xmat[shelf].reshape(3, 3)[:, 1]  # local +y in the room frame
    assert math.degrees(math.acos(np.clip(up[1], -1, 1))) > 60
