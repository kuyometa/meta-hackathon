"""Whole-room reconstruction endpoints (#34) with a recorded fal fixture. No network."""

from __future__ import annotations

import copy
import json
import math
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr

from app import simulation
from app.adapters.fal_sam import FalError
from app.config import Settings
from app.contracts import fixture
from app.main import create_app
from tests.conftest import HeldExecutor, InlineExecutor
from tests.schema_check import assert_valid

API = "/api/v1"
RECORDED = json.loads((Path(__file__).parent / "fixtures" / "fal_room.json").read_text("utf-8"))
PROMPTS = [o["prompt"] for o in RECORDED["objects"]]
PNG = b"\x89PNG\r\n\x1a\n" + b"room photo bytes"


def glb_with_bounds(bounds: dict) -> bytes:
    perception, _ = simulation.perception()
    gltf = {
        "asset": {"version": "2.0"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0}],
        "meshes": [{"primitives": [{"attributes": {"POSITION": 0}}]}],
        "accessors": [
            {
                "componentType": 5126,
                "count": 8,
                "type": "VEC3",
                "min": bounds["min"],
                "max": bounds["max"],
            },
        ],  # fmt: skip
    }
    return perception.write_glb(gltf)


class FakeFal:
    """Replays the recorded run; counts calls (the cost guard is checked on these)."""

    def __init__(
        self, *, fail: str | None = None, reverse_output: bool = False, nested: bool = False
    ) -> None:
        self.fail = fail
        self.reverse_output = reverse_output
        self.nested = nested
        self.detect_calls: list[str] = []
        self.reconstruct_calls: list[list[str]] = []
        self.downloads: list[str] = []
        self._by_prompt = {o["prompt"]: o for o in RECORDED["objects"]}

    def detect(self, image_uri: str, prompt: str) -> dict:
        assert image_uri.startswith("data:image/png;base64,")
        if self.fail == "detect":
            raise FalError("MODEL_TIMEOUT", "The 3D service took too long.")
        self.detect_calls.append(prompt)
        obj = self._by_prompt.get(prompt)
        return obj["sam3"] if obj else {"metadata": [], "masks": []}

    def reconstruct(self, image_uri: str, mask_urls: list[str]) -> dict:
        self.reconstruct_calls.append(mask_urls)
        objs = [o for o in RECORDED["objects"] if o["sam3"]["masks"][0]["url"] in mask_urls]
        glbs = [{"url": o["glbUrl"]} for o in objs]
        meta = [{"object_index": i, **o["sam3d"]} for i, o in enumerate(objs)]
        if self.reverse_output:  # metadata[k] still describes individual_glbs[k]
            glbs, meta = glbs[::-1], meta[::-1]
        if self.nested:  # the live #35 run: one extra batch row per vector
            meta = [
                {k: [v] if k in ("translation", "scale", "rotation") else v for k, v in m.items()}
                for m in meta
            ]
        return {
            "individual_glbs": glbs,
            "metadata": meta,
            "model_glb": {"url": "https://never.use/combined.glb"},
        }

    def download(self, url: str) -> bytes:
        assert "combined" not in url
        self.downloads.append(url)
        obj = next(o for o in RECORDED["objects"] if o["glbUrl"] == url)
        return glb_with_bounds(obj["boundsLocal"])


def make_client(settings: Settings, fal: FakeFal | None, executor=None) -> TestClient:
    return TestClient(
        create_app(settings, fal_factory=lambda: fal, executor=executor or InlineExecutor())
    )


def scan(client: TestClient, photo: bytes = PNG) -> str:
    response = client.post(
        f"{API}/rooms/analyze", files={"image": ("room.png", photo, "image/png")}
    )
    assert response.status_code == 200, response.text
    return response.json()["sessionId"]


def reconstruct(client: TestClient, session_id: str, **body):
    return client.post(f"{API}/rooms/{session_id}/reconstruct", json={"apiVersion": "v1", **body})


@pytest.fixture
def prompt_settings(settings: Settings) -> Settings:
    return settings.model_copy(update={"reconstruct_prompts": [*PROMPTS, "wardrobe"]})


# --- live ---------------------------------------------------------------------------------


def test_live_reconstruction_builds_the_room_with_served_meshes(prompt_settings) -> None:
    fal = FakeFal()
    client = make_client(prompt_settings, fal)
    session_id = scan(client)

    response = reconstruct(client, session_id)
    assert response.status_code == 202, response.text
    job = client.get(f"{API}/jobs/{response.json()['jobId']}").json()
    assert_valid(job, "reconstruction-job")
    assert job["status"] == "done" and job["source"] == "live"
    assert job["modelRun"]["status"] == "ok"
    assert job["objectsTotal"] == job["objectsDone"] == 7

    # One SAM 3 call per prompt, one SAM 3D call with one mask per object.
    assert fal.detect_calls == [*PROMPTS, "wardrobe"]
    assert len(fal.reconstruct_calls) == 1 and len(fal.reconstruct_calls[0]) == 7

    twin = job["result"]
    assert_valid(twin, "room-session")
    assert {o["source"] for o in twin["objects"]} == {"sam3"}
    assert twin["provenance"]["pipelineSource"] == "live"
    assert client.get(f"{API}/rooms/{session_id}").json() == twin

    for obj in twin["objects"]:
        assert obj["asset"]["kind"] == "sam3d"
        glb = client.get(obj["asset"]["url"])
        assert glb.status_code == 200
        assert glb.headers["content-type"] == "model/gltf-binary"
        assert b"safetwin_object_frame" in glb.content  # normalized into the object frame

    # The photo is dropped when the job ends.
    assert client.app.state.store.get(session_id).photo is None


def test_out_of_order_fal_output_pairs_meshes_by_object_index(settings, tmp_path) -> None:
    def run(fal: FakeFal, data_dir: Path) -> dict:
        s = settings.model_copy(update={"reconstruct_prompts": PROMPTS, "data_dir": data_dir})
        client = make_client(s, fal)
        response = reconstruct(client, scan(client))
        return client.get(f"{API}/jobs/{response.json()['jobId']}").json()["result"]

    def placed(twin: dict) -> list[tuple]:
        return [
            (o["id"], o["displayName"], o["transform"], o["asset"]["url"]) for o in twin["objects"]
        ]

    in_order = run(FakeFal(), tmp_path / "a")
    reversed_ = run(FakeFal(reverse_output=True), tmp_path / "b")
    assert placed(reversed_) == placed(in_order)


def test_the_same_photo_never_calls_fal_twice(prompt_settings) -> None:
    fal = FakeFal()
    client = make_client(prompt_settings, fal)
    reconstruct(client, scan(client))
    calls = len(fal.detect_calls)

    second = scan(client)
    job = reconstruct(client, second).json()
    assert_valid(job, "reconstruction-job")
    assert job["source"] == "cached"
    assert job["modelRun"]["status"] == "cached"
    assert job["result"]["sessionId"] == second
    assert len(fal.detect_calls) == calls and len(fal.reconstruct_calls) == 1


def test_cache_survives_a_restart(prompt_settings) -> None:
    reconstruct(client := make_client(prompt_settings, FakeFal()), scan(client))
    fal = FakeFal()
    restarted = make_client(prompt_settings, fal)
    job = reconstruct(restarted, scan(restarted)).json()
    assert job["source"] == "cached" and fal.detect_calls == []


# --- labelled fallbacks ---------------------------------------------------------------


def test_live_3d_off_returns_the_demo_room(settings) -> None:
    client = make_client(settings, None)
    job = reconstruct(client, session_id := scan(client)).json()
    assert_valid(job, "reconstruction-job")
    assert job["source"] == "demo" and job["modelRun"]["status"] == "mock"
    expected = fixture("reconstruction-job.done")["result"]
    assert job["result"]["objects"] == expected["objects"]
    assert job["result"]["sessionId"] == session_id


def test_fal_failure_keeps_the_boxes(prompt_settings) -> None:
    client = make_client(prompt_settings, FakeFal(fail="detect"))
    session_id = scan(client)
    boxes = client.get(f"{API}/rooms/{session_id}").json()
    job = reconstruct(client, session_id).json()
    assert_valid(job, "reconstruction-job")
    assert job["status"] == "done" and job["source"] == "fallback"
    assert job["modelRun"]["status"] == "degraded"
    assert job["result"] == boxes
    assert client.app.state.store.get(session_id).photo is None


def test_nothing_detected_falls_back(settings) -> None:
    client = make_client(settings.model_copy(update={"reconstruct_prompts": ["piano"]}), FakeFal())
    job = reconstruct(client, scan(client)).json()
    assert job["source"] == "fallback"
    assert "No furniture" in job["warnings"][0]


# --- job states and errors ------------------------------------------------------------


def test_running_job_shape_and_idempotent_start(prompt_settings) -> None:
    held = HeldExecutor()
    client = make_client(prompt_settings, FakeFal(), executor=held)
    session_id = scan(client)
    first = reconstruct(client, session_id)
    assert first.status_code == 202
    assert_valid(first.json(), "reconstruction-job")
    assert first.json()["status"] == "queued" and first.json()["result"] is None

    again = reconstruct(client, session_id)
    assert again.json()["jobId"] == first.json()["jobId"]
    assert len(held.submitted) == 1


def test_too_many_active_jobs_is_429(prompt_settings) -> None:
    client = make_client(prompt_settings, FakeFal(), executor=HeldExecutor())
    for _ in range(2):
        assert reconstruct(client, scan(client)).status_code == 202
    response = reconstruct(client, scan(client))
    assert response.status_code == 429
    assert_valid(response.json(), "error")


def test_no_photo_in_memory_is_422(client: TestClient) -> None:
    response = reconstruct(client, "sess_demo_01")
    assert response.status_code == 422
    assert_valid(response.json(), "error")
    assert response.json()["error"]["fallbackAvailable"] is True


def test_unknown_session_job_and_asset_are_404(client: TestClient) -> None:
    for path in ("/rooms/sess_nope/reconstruct",):
        assert client.post(f"{API}{path}", json={"apiVersion": "v1"}).status_code == 404
    assert client.get(f"{API}/jobs/job_nope").status_code == 404
    assert client.get(f"{API}/assets/ast_{'0' * 24}").status_code == 404
    assert client.get(f"{API}/assets/ast_..%2F..%2Fsecret").status_code in (400, 404)


def test_invalid_reconstruct_body_is_400(client: TestClient) -> None:
    response = client.post(
        f"{API}/rooms/sess_demo_01/reconstruct",
        json={"apiVersion": "v1", "prompts": ["x"] * 21},
    )
    assert response.status_code == 400
    assert_valid(response.json(), "error")


# --- photo intake -----------------------------------------------------------------------


def test_analyze_rejects_non_image_uploads(client: TestClient) -> None:
    response = client.post(
        f"{API}/rooms/analyze", files={"image": ("x.png", b"not an image", "image/png")}
    )
    assert response.status_code == 422
    assert_valid(response.json(), "error")


def test_analyze_needs_a_photo_or_use_demo(client: TestClient) -> None:
    response = client.post(f"{API}/rooms/analyze", data={"sessionId": "sess_x"}, files={})
    assert response.status_code in (400, 415)


def test_analyze_reuses_a_known_session(client: TestClient) -> None:
    first = scan(client)
    response = client.post(
        f"{API}/rooms/analyze",
        files={"image": ("room.png", PNG, "image/png")},
        data={"sessionId": first},
    )
    assert response.json()["sessionId"] == first


def test_key_never_appears_in_responses(prompt_settings) -> None:
    settings = prompt_settings.model_copy(
        update={"fal_key": SecretStr("fal-secret-xyz"), "live_3d": True}
    )
    client = make_client(settings, FakeFal())
    job = reconstruct(client, scan(client))
    assert "fal-secret-xyz" not in job.text


def test_nested_sam3d_metadata_gives_the_same_room(settings, tmp_path) -> None:
    """fal returned translation/scale/rotation as [[x, y, z]] in the live #35 run."""

    def run(fal: FakeFal, data_dir: Path) -> dict:
        s = settings.model_copy(update={"reconstruct_prompts": PROMPTS, "data_dir": data_dir})
        client = make_client(s, fal)
        response = reconstruct(client, scan(client))
        job = client.get(f"{API}/jobs/{response.json()['jobId']}").json()
        assert job["status"] == "done", job.get("error")
        return job["result"]

    flat = run(FakeFal(), tmp_path / "flat")
    nested = run(FakeFal(nested=True), tmp_path / "nested")
    assert [o["transform"] for o in nested["objects"]] == [o["transform"] for o in flat["objects"]]


# --- ADR-0005 (#79): openings and the per-call cache ------------------------------------------


def with_door(fal: FakeFal) -> FakeFal:
    """A door seen face-on: the recorded curtain's detection and pose under new URLs."""
    curtain = copy.deepcopy(fal._by_prompt["curtain"])
    door = {**curtain, "prompt": "door", "glbUrl": "https://v3.fal.media/files/door.glb"}
    door["sam3"]["masks"] = [{**door["sam3"]["masks"][0], "url": "https://v3.fal.media/door.png"}]
    for item in door["sam3"].get("metadata") or []:  # its own place in the photo
        item["box"] = [0.95, 0.5, 0.08, 0.9]
    fal._by_prompt["door"] = door
    RECORDED_WITH_DOOR = [*RECORDED["objects"], door]
    fal.reconstruct = lambda image_uri, mask_urls: _reconstruct(fal, mask_urls, RECORDED_WITH_DOOR)
    fal.download = lambda url: _download(fal, url, RECORDED_WITH_DOOR)
    return fal


def _reconstruct(fal: FakeFal, mask_urls: list[str], objects: list[dict]) -> dict:
    fal.reconstruct_calls.append(mask_urls)
    objs = [next(o for o in objects if o["sam3"]["masks"][0]["url"] == u) for u in mask_urls]
    return {
        "individual_glbs": [{"url": o["glbUrl"]} for o in objs],
        "metadata": [{"object_index": i, **o["sam3d"]} for i, o in enumerate(objs)],
    }


def _download(fal: FakeFal, url: str, objects: list[dict]) -> bytes:
    fal.downloads.append(url)
    return glb_with_bounds(next(o for o in objects if o["glbUrl"] == url)["boundsLocal"])


def run_job(settings: Settings, fal: FakeFal, prompts: list[str]) -> dict:
    client = make_client(settings.model_copy(update={"reconstruct_prompts": prompts}), fal)
    job_id = reconstruct(client, scan(client)).json()["jobId"]
    job = client.get(f"{API}/jobs/{job_id}").json()
    assert job["status"] == "done" and job["source"] == "live", job.get("error")
    return job


def test_new_opening_prompts_only_pay_for_themselves(settings: Settings) -> None:
    first = run_job(settings, with_door(FakeFal()), PROMPTS)
    assert first["result"]["openings"] == []

    fal = with_door(FakeFal())
    job = run_job(settings, fal, [*PROMPTS, "door", "window"])
    assert fal.detect_calls == ["door", "window"]  # the furniture detections are cached
    assert fal.reconstruct_calls == [["https://v3.fal.media/door.png"]]  # openings only
    assert fal.downloads == ["https://v3.fal.media/files/door.glb"]

    twin = job["result"]
    assert_valid(twin, "room-session")
    assert [o["id"] for o in twin["objects"]] == [o["id"] for o in first["result"]["objects"]]
    assert [o["kind"] for o in twin["openings"]] == ["door"]
    assert all(o["label"] != "door" for o in twin["objects"])


def test_openings_get_their_own_sam3d_call(settings: Settings) -> None:
    fal = with_door(FakeFal())
    run_job(settings, fal, [*PROMPTS, "door"])
    furniture, openings = fal.reconstruct_calls
    assert "https://v3.fal.media/door.png" not in furniture
    assert openings == ["https://v3.fal.media/door.png"]


def test_the_metric_report_is_stored_next_to_the_twin(settings: Settings) -> None:
    run_job(settings, with_door(FakeFal()), [*PROMPTS, "door"])
    reports = list((settings.data_dir / "cache").glob("*.report.json"))
    assert len(reports) == 1
    side = json.loads(reports[0].read_text("utf-8"))
    assert {"metricReport", "cameraFrame"} <= side.keys()
    assert len(side["cameraFrame"]) == len(PROMPTS) + 1  # every entry, door included


def test_a_single_mask_uses_the_combined_model(settings: Settings) -> None:
    """Live #79: SAM 3D with one mask returns ``model_glb`` and no ``individual_glbs``."""
    fal = with_door(FakeFal())
    inner = fal.reconstruct

    def single(image_uri, mask_urls):
        out = inner(image_uri, mask_urls)
        if len(mask_urls) == 1:
            out = {"model_glb": out["individual_glbs"][0], "metadata": out["metadata"]}
        return out

    fal.reconstruct = single
    job = run_job(settings, fal, [*PROMPTS, "door"])
    assert [o["kind"] for o in job["result"]["openings"]] == ["door"]
    assert not any("meshes were made" in w for w in job["warnings"])


# --- #106: every instance, de-dup across labels, SAM 3.1 label ----------------------------------


def _det(label: str, score: float, box: tuple[float, float, float, float]) -> dict:
    x, y, w, h = box
    return {
        "label": label,
        "confidence": score,
        "bbox2d": {"x": x, "y": y, "width": w, "height": h},
    }


def test_dedupe_keeps_one_per_instance_and_the_order() -> None:
    from app.jobs.reconstruct import dedupe

    found = [
        (_det("chair", 0.95, (0.40, 0.46, 0.12, 0.28)), "m1"),  # = the armchair below
        (_det("chair", 0.80, (0.10, 0.50, 0.10, 0.25)), "m2"),  # a second, separate chair
        (_det("armchair", 0.71, (0.40, 0.46, 0.12, 0.28)), "m3"),
        (_det("desk", 0.90, (0.60, 0.60, 0.30, 0.20)), "m4"),
    ]
    assert [url for _, url in dedupe(found)] == ["m1", "m2", "m4"]


def test_every_instance_of_a_prompt_becomes_an_object(settings: Settings) -> None:
    fal = FakeFal()
    sofa = fal._by_prompt["sofa"]
    second = copy.deepcopy(sofa)
    second["glbUrl"] = "https://v3.fal.media/files/sofa2.glb"
    second["sam3"]["masks"][0]["url"] = "https://v3.fal.media/sofa2.png"
    second["sam3"]["metadata"][0]["box"] = [0.15, 0.7, 0.2, 0.2]
    both = {
        "metadata": [sofa["sam3"]["metadata"][0], {**second["sam3"]["metadata"][0], "index": 1}],
        "masks": [sofa["sam3"]["masks"][0], second["sam3"]["masks"][0]],
    }
    objects = [*RECORDED["objects"], second]
    fal.detect = lambda image_uri, prompt: (
        both if prompt == "sofa" else FakeFal().detect(image_uri, prompt)
    )
    fal.reconstruct = lambda image_uri, mask_urls: _reconstruct(fal, mask_urls, objects)
    fal.download = lambda url: _download(fal, url, objects)
    job = run_job(settings, fal, PROMPTS)
    labels = [o["label"] for o in job["result"]["objects"]]
    assert labels.count("sofa") == 2


def test_objects_are_labelled_with_the_detector(settings: Settings) -> None:
    fal = FakeFal()
    fal.detector = "sam31"
    job = run_job(settings, fal, PROMPTS)
    assert {o["source"] for o in job["result"]["objects"]} == {"sam31"}
    assert_valid(job["result"], "room-session")


def test_a_specific_label_replaces_the_generic_one_it_overlaps() -> None:
    from app.jobs.reconstruct import dedupe

    found = [
        (_det("chair", 0.96, (0.40, 0.46, 0.12, 0.28)), "m1"),
        (_det("office chair", 0.70, (0.40, 0.46, 0.12, 0.28)), "m2"),
        (_det("armchair", 0.80, (0.70, 0.40, 0.20, 0.30)), "m3"),
        (_det("chair", 0.90, (0.70, 0.40, 0.20, 0.30)), "m4"),
    ]
    kept = dedupe(found)
    assert [(d["label"], url) for d, url in kept] == [("office chair", "m1"), ("armchair", "m4")]
    assert found[0][0]["label"] == "chair"  # the input is not changed


def test_masks_pair_with_their_box_by_position_not_by_index() -> None:
    from app.jobs.reconstruct import by_position

    # Shape of the live SAM 3.1 answer for "chair" in demo view B (#106): metadata[k]
    # matches boxes[k]/masks[k], but its index runs backwards.
    response = {
        "metadata": [
            {"index": 2, "score": 0.965, "box": [0.45, 0.72, 0.35, 0.48]},  # office chair
            {"index": 1, "score": 0.953, "box": [0.18, 0.60, 0.20, 0.26]},
            {"index": 0, "score": 0.785, "box": [0.06, 0.59, 0.11, 0.31]},  # armchair
        ],
        "boxes": [[0.45, 0.72, 0.35, 0.48], [0.18, 0.60, 0.20, 0.26], [0.06, 0.59, 0.11, 0.31]],
        "masks": [
            {"url": "https://m/office.png"},
            {"url": "https://m/wood.png"},
            {"url": "https://m/arm.png"},
        ],
    }
    perception, _ = simulation.perception()
    found = perception.detections_from_fal(by_position(response), "chair", min_score=0.5)
    left_to_right = sorted(found, key=lambda d: d["bbox2d"]["x"])
    urls = [response["masks"][d["maskIndex"]]["url"] for d in left_to_right]
    assert urls == ["https://m/arm.png", "https://m/wood.png", "https://m/office.png"]


def test_a_user_yaw_correction_is_applied_before_the_layout(settings: Settings) -> None:
    import math

    client = make_client(settings.model_copy(update={"reconstruct_prompts": PROMPTS}), FakeFal())
    client.app.state.reconstructor.yaw_corrections = {"obj_02": 90.0}
    job = client.get(f"{API}/jobs/{reconstruct(client, scan(client)).json()['jobId']}").json()
    assert job["status"] == "done", job.get("error")
    obj = next(o for o in job["result"]["objects"] if o["id"] == "obj_02")
    assert math.isclose(abs(math.sin(obj["transform"]["rotation"][1])), 1.0, abs_tol=1e-3)
    assert obj["dimensionsM"]["source"] == "user_confirmed"
    others = [o for o in job["result"]["objects"] if o["id"] != "obj_02"]
    assert all(o["dimensionsM"]["source"] != "user_confirmed" for o in others)


def _room_with(*objects: dict) -> dict:
    return {
        "room": {"dimensionsM": {"width": 2.6, "length": 2.6, "height": 2.6}},
        "objects": list(objects),
    }


def _obj(oid: str, pos: list, dims: tuple, yaw: float = 0.0) -> dict:
    w, h, d = dims
    return {
        "id": oid,
        "transform": {"position": pos, "rotation": [0.0, yaw, 0.0]},
        "dimensionsM": {"width": w, "height": h, "depth": d},
        "attributes": {"mount": "floor"},
    }


def test_placements_put_the_ac_above_the_shelf_and_the_board_on_top() -> None:
    import math

    from app.jobs.reconstruct import apply_placements

    shelf = _obj("obj_01", [0.6, 0.0, -1.0], (0.84, 1.7, 0.51))  # against the back wall (-z)
    ac = _obj("obj_07", [1.2, 2.24, -0.5], (0.8, 0.36, 0.26), yaw=-math.pi / 2)  # wrong wall
    board = _obj("obj_10", [0.4, 0.0, -0.3], (0.19, 0.1, 0.76))  # on the floor, long along z
    twin = _room_with(shelf, ac, board)
    notes = apply_placements(
        twin, {"obj_07": ("wall_above", "obj_01"), "obj_10": ("on_top", "obj_01")}
    )

    assert ac["transform"]["position"] == [0.6, 2.24, -1.3 + 0.13]
    assert ac["transform"]["rotation"][1] == 0.0
    assert (ac["attributes"]["mount"], ac["attributes"]["wall"]) == ("wall", "-z")
    assert board["transform"]["position"] == [0.6, 1.7, -1.0]
    assert math.isclose(
        board["transform"]["rotation"][1], math.pi / 2, abs_tol=1e-5
    )  # long side along x
    assert board["attributes"]["supportedBy"] == "obj_01"
    assert board["attributes"]["mount"] != "wall"  # a free body
    assert {o["dimensionsM"]["source"] for o in (ac, board)} == {"user_confirmed"}
    assert len(notes) == 2


def test_a_size_correction_keeps_the_back_face_against_the_wall() -> None:
    from app.jobs.reconstruct import apply_size_corrections

    shelf = {
        "id": "obj_01",
        "dimensionsM": {"width": 0.8, "height": 1.7, "depth": 0.5, "source": "glimmer_estimate"},
        "transform": {"position": [0.5, 0.0, -1.75], "rotation": [0.0, 0.0, 0.0]},
    }
    twin = {"objects": [shelf]}
    assert apply_size_corrections(twin, {"obj_01": {"depth": 0.3}}) == {"obj_01"}
    assert shelf["dimensionsM"]["depth"] == 0.3
    assert shelf["dimensionsM"]["source"] == "user_confirmed"
    # back face was at z = -1.75 - 0.25 = -2.0 and stays there
    assert math.isclose(shelf["transform"]["position"][2] - 0.15, -2.0, abs_tol=1e-6)
    assert shelf["transform"]["position"][0] == 0.5
    # a unit on the +x wall (yaw -90°) moves along x instead
    side = {
        "id": "obj_02",
        "dimensionsM": {"width": 1.0, "height": 1.0, "depth": 0.6},
        "transform": {"position": [1.7, 0.0, 0.0], "rotation": [0.0, -math.pi / 2, 0.0]},
    }
    apply_size_corrections({"objects": [side]}, {"obj_02": {"depth": 0.4}})
    assert math.isclose(side["transform"]["position"][0], 1.8, abs_tol=1e-6)
    with pytest.raises(ValueError, match="unknown axis"):
        apply_size_corrections({"objects": [side]}, {"obj_02": {"length": 1.0}})


def test_a_scale_correction_rescales_the_whole_room_but_not_the_ceiling() -> None:
    from app.jobs.reconstruct import apply_scale_correction

    shelf = _obj("obj_01", [1.0, 0.0, -2.0], (1.0, 2.0, 0.6))
    shelf["attributes"]["heightFromFloorM"] = 0.0
    ac = _obj("obj_07", [1.0, 2.2, -2.2], (0.8, 0.4, 0.3))
    ac["attributes"] = {"mount": "wall", "heightFromFloorM": 2.0}
    twin = {
        **_room_with(shelf, ac),
        "openings": [{"id": "door_01", "kind": "door", "position": [0.5, 0.0, 2.0],
                      "widthM": 0.9, "heightM": 2.0}],
    }  # fmt: skip
    twin["room"]["dimensionsM"] = {"width": 4.0, "length": 4.6, "height": 2.6}
    apply_scale_correction(twin, 0.5)

    assert shelf["transform"]["position"] == [0.5, 0.0, -1.0]
    assert [shelf["dimensionsM"][k] for k in ("width", "height", "depth")] == [0.5, 1.0, 0.3]
    assert ac["attributes"]["heightFromFloorM"] == 1.0
    assert twin["openings"][0]["position"] == [0.25, 0.0, 1.0]
    assert twin["openings"][0]["widthM"] == 0.9  # a door keeps its standard size
    assert twin["room"]["dimensionsM"] == {"width": 2.0, "length": 2.3, "height": 2.6}
    with pytest.raises(ValueError, match="> 0"):
        apply_scale_correction(twin, 0.0)


def test_remove_relabel_and_move_are_the_confirm_screen_actions() -> None:
    from app.jobs.reconstruct import apply_moves, apply_relabels, apply_removals

    chair = _obj("obj_06", [0.5, 0.0, 0.8], (0.34, 0.59, 0.37))
    chair["label"] = "chair"
    rug_a = _obj("obj_07", [0.3, 0.0, -0.2], (1.1, 0.01, 0.45))
    rug_b = _obj("obj_08", [0.1, 0.0, -0.1], (1.7, 0.01, 0.57))
    twin = _room_with(chair, rug_a, rug_b)

    apply_removals(twin, {"obj_08"})
    assert [o["id"] for o in twin["objects"]] == ["obj_06", "obj_07"]
    apply_relabels(twin, {"obj_06": "office_chair"})
    assert (chair["label"], chair["displayName"]) == ("office_chair", "Office chair")
    apply_moves(twin, {"obj_06": (0.9, -0.4)})
    assert chair["transform"]["position"] == [0.9, 0.0, -0.4]
    assert chair["transform"]["rotation"] == [0.0, 0.0, 0.0]

    with pytest.raises(ValueError, match="outside the room"):
        apply_moves(twin, {"obj_06": (1.4, 0.0)})  # the room is 2.6 m wide
    for call in (
        lambda: apply_removals(twin, {"obj_99"}),
        lambda: apply_relabels(twin, {"obj_99": "bed"}),
        lambda: apply_moves(twin, {"obj_99": (0.0, 0.0)}),
    ):
        with pytest.raises(ValueError, match="obj_99"):
            call()


def test_the_build_applies_scale_removals_labels_sizes_moves_then_placements(
    settings: Settings,
) -> None:
    client = make_client(settings.model_copy(update={"reconstruct_prompts": PROMPTS}), FakeFal())
    rec = client.app.state.reconstructor
    rec.scale_correction = 0.5
    rec.removals = frozenset({"obj_03"})
    rec.relabels = {"obj_02": "office_chair"}
    rec.size_corrections = {"obj_01": {"depth": 0.35}}
    rec.moves = {"obj_01": (0.2, -0.3)}
    rec.placements = {"obj_02": ("on_top", "obj_01")}
    job = client.get(f"{API}/jobs/{reconstruct(client, scan(client)).json()['jobId']}").json()
    assert job["status"] == "done", job.get("error")
    objects = {o["id"]: o for o in job["result"]["objects"]}

    assert "obj_03" not in objects
    assert objects["obj_02"]["label"] == "office_chair"
    assert objects["obj_01"]["dimensionsM"]["depth"] == 0.35
    shelf_pos = objects["obj_01"]["transform"]["position"]
    assert (shelf_pos[0], shelf_pos[2]) == (0.2, -0.3)
    # the placement reads the moved shelf
    assert objects["obj_02"]["transform"]["position"][0] == 0.2
    assert any("rescaled ×0.5" in w for w in job["warnings"])
