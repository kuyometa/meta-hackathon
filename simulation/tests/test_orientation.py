"""Issue #103: SAM 3D meshes must not be turned again (front/back flip)."""

from pathlib import Path

import pytest

from safetwin_sim.perception.glb import normalize_glb, read_glb, tall_end, write_glb

GLB_DIR = Path(__file__).resolve().parents[2] / "contracts" / "fixtures" / "demo35" / "glb"

# Meshes with a clear back (the taller end): headboard, backrest, back panel.
WITH_A_BACK = {
    "obj_01": "bookshelf",
    "obj_02": "bed",
    "obj_04": "office_chair",
    "obj_05": "armchair",
}


def raw_glb(object_id: str) -> bytes:
    """The SAM 3D GLB as fal returned it: the committed file minus its root node."""
    gltf, binary = read_glb((GLB_DIR / f"{object_id}.glb").read_bytes())
    scene = gltf["scenes"][gltf.get("scene", 0)]
    (root_index,) = scene["nodes"]
    root = gltf["nodes"][root_index]
    assert root["name"] == "safetwin_object_frame"
    scene["nodes"] = list(root["children"])
    gltf["nodes"][root_index] = {"name": "unused"}
    return write_glb(gltf, binary)


pytestmark = pytest.mark.skipif(not GLB_DIR.is_dir(), reason="demo35 GLBs not present")


@pytest.mark.parametrize("object_id", sorted(WITH_A_BACK))
def test_back_is_away_from_the_camera_without_a_second_turn(object_id):
    # Room −z is away from the camera; the mesh is used with an identity root rotation.
    fixed = normalize_glb(raw_glb(object_id), (0, 0, 0), (0, 0, 0, 1), (1, 1, 1))
    assert tall_end(fixed) == "-z", WITH_A_BACK[object_id]


def test_bed_headboard_regression():
    """The pre-#103 root (180° about y) put the bed's headboard toward the camera."""
    old = (GLB_DIR / "obj_02.glb").read_bytes()
    assert tall_end(old) == "+z"  # the bug, as committed in demo35
    fixed = normalize_glb(raw_glb("obj_02"), (0, 0, 0), (0, 0, 0, 1), (1, 1, 1))
    assert tall_end(fixed) == "-z"


def test_symmetric_meshes_have_no_tall_end():
    for object_id in ("obj_03", "obj_06", "obj_07", "obj_08"):  # desk, rug, AC, frame
        assert tall_end((GLB_DIR / f"{object_id}.glb").read_bytes()) is None
