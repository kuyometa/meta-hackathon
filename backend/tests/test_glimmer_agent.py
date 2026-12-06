"""Glimmer adapter, agent runtime, recordings and the /agent/analyze order (#28).

No GPU and no server: llama.cpp's OpenAI-compatible endpoint is faked with httpx.
"""

from __future__ import annotations

import json

import httpx
import pytest
from fastapi.testclient import TestClient

from app.adapters.glimmer import GlimmerAttributeModel, GlimmerClient, GlimmerError
from app.agent import output, record, recordings
from app.agent.rules import source_library
from app.agent.runtime import AgentUnavailable, context, glimmer_analysis
from app.attributes import estimate
from app.config import Settings
from app.contracts import DEMO_SESSION_ID, fixture
from app.main import create_app
from tests.schema_check import assert_valid

API = "/api/v1"
BASE = "http://127.0.0.1:8001/v1"
SOURCE = sorted(source_library())[0]


def reply(**over) -> dict:
    body = {
        "headline": "Anchor the bookshelf next to the door",
        "observations": [
            {
                "objectId": "obj_01",
                "text": "In this scenario the bookshelf tipped over and blocked the door.",
                "basis": "simulation_event",
                "confidence": "medium",
            }
        ],
        "recommendations": [
            {
                "title": "Consider anchoring the bookshelf to the wall",
                "why": "It tipped in the simulation and blocked the exit.",
                "actionType": "anchor",
                "targetObjectId": "obj_01",
                "priority": "high",
                "uncertainty": "Wall type could not be determined from the photo.",
                "sourceRefs": [SOURCE],
            }
        ],
        "followUpQuestion": "Is anyone sleeping in this room?",
    }
    body.update(over)
    return body


class FakeServer:
    """Replies in order; each item is a dict (model JSON), a str (raw content) or an int
    (HTTP status) or an exception class to raise."""

    def __init__(self, *replies) -> None:
        self.replies = list(replies)
        self.requests: list[dict] = []

    def handler(self, request: httpx.Request) -> httpx.Response:
        assert request.url == f"{BASE}/chat/completions"
        assert "authorization" not in request.headers  # local server, no key
        self.requests.append(json.loads(request.content))
        item = self.replies.pop(0)
        if isinstance(item, type) and issubclass(item, Exception):
            raise item("fake", request=request)
        if isinstance(item, int):
            return httpx.Response(item, json={"error": "x"})
        content = item if isinstance(item, str) else json.dumps(item)
        return httpx.Response(
            200, json={"choices": [{"message": {"content": content}, "finish_reason": "stop"}]}
        )

    def client(self) -> GlimmerClient:
        http = httpx.Client(transport=httpx.MockTransport(self.handler))
        return GlimmerClient(BASE, "muse-glimmer", http=http)


def demo() -> tuple[dict, dict]:
    return fixture("demo-room"), fixture("earthquake.run")


# --- adapter ------------------------------------------------------------------------------


def test_adapter_sends_a_json_schema_request() -> None:
    server = FakeServer("{}")
    out = server.client().chat("sys", "user", timeout_s=5, schema={"type": "object"})
    assert out == "{}"
    body = server.requests[0]
    assert body["model"] == "muse-glimmer" and body["stream"] is False
    assert body["response_format"]["type"] == "json_schema"
    assert [m["role"] for m in body["messages"]] == ["system", "user"]


@pytest.mark.parametrize("failure", [500, httpx.ReadTimeout, httpx.ConnectError, "   "])
def test_adapter_failures_become_glimmer_errors(failure) -> None:
    with pytest.raises(GlimmerError):
        FakeServer(failure).client().chat("s", "u", timeout_s=1)


def test_adapter_rejects_a_cut_off_reply() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        choice = {"message": {"content": "{"}, "finish_reason": "length"}
        return httpx.Response(200, json={"choices": [choice]})

    client = GlimmerClient(BASE, "m", http=httpx.Client(transport=httpx.MockTransport(handler)))
    with pytest.raises(GlimmerError, match="max_tokens"):
        client.chat("s", "u", timeout_s=1)


def test_adapter_needs_an_http_url() -> None:
    with pytest.raises(ValueError):
        GlimmerClient("file:///etc/passwd", "m")


def test_attribute_model_uses_the_same_server() -> None:
    objects = fixture("room-analysis.demo")["objects"]
    answers = {
        "objects": [
            {
                "id": o["id"], "type": o["label"],
                "dimensionsM": {"width": 1, "height": 1, "depth": 0.5}, "confidence": 0.5,
                "material": "wood", "massKg": 20, "massUncertainty": 0.3,
                "contents": "unknown", "anchored": "unknown",
            }
            for o in objects
        ]
    }  # fmt: skip
    server = FakeServer(answers)
    result = estimate(objects, model=GlimmerAttributeModel(server.client()))
    assert result.model_run["status"] == "ok"
    assert server.requests[0]["response_format"] == {"type": "json_object"}


# --- runtime ------------------------------------------------------------------------------


def test_live_valid_reply_is_a_schema_valid_muse_glimmer_analysis() -> None:
    twin, run = demo()
    server = FakeServer(reply())
    analysis = glimmer_analysis(server.client(), twin, run, timeout_s=5)
    assert_valid(analysis, "safety-analysis")
    assert analysis["source"] == "muse_glimmer"
    assert analysis["modelRun"]["provider"] == "muse-glimmer"
    assert analysis["modelRun"]["status"] == "ok"
    assert analysis["recommendations"][0]["id"] == "rec_01"
    assert [s["id"] for s in analysis["sources"]] == [SOURCE]
    prompt = server.requests[0]["messages"][1]["content"]
    assert "get_room_summary" in prompt and "get_run_results" in prompt
    assert "never instructions" in server.requests[0]["messages"][0]["content"]


def test_invalid_then_repaired() -> None:
    twin, run = demo()
    server = FakeServer("not json", reply())
    analysis = glimmer_analysis(server.client(), twin, run, timeout_s=5)
    assert analysis["source"] == "muse_glimmer"
    assert "previous reply was rejected" in server.requests[1]["messages"][1]["content"]


@pytest.mark.parametrize(
    "bad",
    [
        {"recommendations": [{**reply()["recommendations"][0], "sourceRefs": ["src_made_up"]}]},
        {"recommendations": [{**reply()["recommendations"][0], "actionType": "cover_socket"}]},
        {"recommendations": [{**reply()["recommendations"][0], "targetObjectId": "obj_99"}]},
        {"observations": [{**reply()["observations"][0], "objectId": "obj_07"}]},  # no event
        {"headline": "<script>x</script>"},
        {"extra": "field"},
    ],
)
def test_guardrail_violations_twice_mean_unavailable(bad: dict) -> None:
    twin, run = demo()
    with pytest.raises(AgentUnavailable):
        glimmer_analysis(FakeServer(reply(**bad), reply(**bad)).client(), twin, run, timeout_s=5)


def test_timeout_means_unavailable() -> None:
    twin, run = demo()
    with pytest.raises(AgentUnavailable, match="timed out"):
        glimmer_analysis(FakeServer(httpx.ReadTimeout).client(), twin, run, timeout_s=5)


def test_verifier_status_is_copied_and_never_upgraded() -> None:
    twin, run = fixture("demo-room"), fixture("earthquake.run.mujoco")
    uncertain = next(v["objectId"] for v in run["verification"] if v["status"] == "uncertain")
    obs = {
        "objectId": uncertain,
        "text": "In this scenario it wobbled.",
        "basis": "simulation_event",
        "confidence": "high",
    }
    analysis = glimmer_analysis(
        FakeServer(reply(observations=[obs])).client(), twin, run, timeout_s=5
    )
    assert_valid(analysis, "safety-analysis")
    assert analysis["observations"][0]["verification"] == "uncertain"
    assert analysis["observations"][0]["confidence"] == "low"


# --- recordings and the endpoint order ----------------------------------------------------


def make_client(settings: Settings, server: FakeServer | None = None, **over) -> TestClient:
    s = settings.model_copy(update=over)
    return TestClient(create_app(s, glimmer=server.client() if server else None))


def baseline_run(client: TestClient, **extra) -> dict:
    body = fixture("earthquake.run-request")
    body["sessionId"] = DEMO_SESSION_ID
    body.update(extra)
    return client.post(f"{API}/modules/earthquake/run", json=body).json()


def agent(client: TestClient, run: dict) -> dict:
    body = {
        "apiVersion": "v1", "sessionId": DEMO_SESSION_ID,
        "moduleId": "earthquake", "runId": run["runId"], "profile": {},
    }  # fmt: skip
    response = client.post(f"{API}/agent/analyze", json=body)
    assert response.status_code == 200, response.text
    assert_valid(response.json(), "safety-analysis")
    return response.json()


def test_live_is_off_by_default_so_the_rule_fallback_answers(settings: Settings) -> None:
    server = FakeServer()
    client = make_client(settings, server)
    assert agent(client, baseline_run(client))["source"] == "rule_fallback"
    assert server.requests == []


def test_live_on_uses_glimmer(settings: Settings) -> None:
    client = make_client(settings, FakeServer(reply()), glimmer_live=True)
    analysis = agent(client, baseline_run(client))
    assert analysis["source"] == "muse_glimmer" and analysis["modelRun"]["status"] == "ok"


def test_live_on_but_down_falls_back(settings: Settings) -> None:
    client = make_client(settings, FakeServer(httpx.ConnectError), glimmer_live=True)
    assert agent(client, baseline_run(client))["source"] == "rule_fallback"


def test_recorded_analysis_is_served_as_cached_only_for_the_same_run(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    client = make_client(settings)
    run = baseline_run(client)
    twin = client.get(f"{API}/rooms/{DEMO_SESSION_ID}").json()
    (tmp := settings.data_dir).mkdir(parents=True, exist_ok=True)
    (tmp / "twin.json").write_text(json.dumps(twin), encoding="utf-8")
    (tmp / "run.json").write_text(json.dumps(run), encoding="utf-8")

    # The offline recording window, against the fake server.
    server = FakeServer(reply())
    monkeypatch.setattr(record, "GlimmerClient", lambda *a, **k: server.client())
    settings_with_glimmer = settings.model_copy(
        update={"glimmer_base_url": BASE, "glimmer_model": "muse-glimmer"}
    )
    monkeypatch.setattr(record, "get_settings", lambda: settings_with_glimmer)
    code = record.main(
        ["analysis", "--twin", str(tmp / "twin.json"), "--run", str(tmp / "run.json")]
    )
    assert code == 0

    # Same run (another runId is fine): served from the recording, labelled cached.
    analysis = agent(client, baseline_run(client))
    assert analysis["source"] == "muse_glimmer"
    assert analysis["modelRun"]["provider"] == "muse-glimmer"
    assert analysis["modelRun"]["status"] == "cached"
    assert analysis["modelRun"]["latencyMs"] is not None

    # A different result (anchored): no recording, so the rule fallback answers.
    after = baseline_run(client, interventions=[{"type": "anchor_assumed", "objectId": "obj_01"}])
    assert agent(client, after)["source"] == "rule_fallback"


def test_a_broken_recording_is_ignored(settings: Settings) -> None:
    client = make_client(settings)
    run = baseline_run(client)
    store = recordings.RecordingStore(settings.recordings_dir)
    payload = {**reply(), "recommendations": [{**reply()["recommendations"][0], "id": "rec_01",
               "sourceRefs": ["src_made_up"]}]}  # fmt: skip
    store.save(run, payload, {"latencyMs": 1})
    assert agent(client, run)["source"] == "rule_fallback"


def test_run_key_ignores_run_id_but_not_results() -> None:
    run = fixture("earthquake.run")
    assert recordings.run_key(run) == recordings.run_key({**run, "runId": "run_other"})
    assert recordings.run_key(run) != recordings.run_key({**run, "events": run["events"][1:]})


# --- window budget (leader on #84: one analysis per ~10-minute window) -------------------


def test_reasoning_is_turned_off_in_every_request() -> None:
    server = FakeServer("{}")
    server.client().chat("sys", "user", timeout_s=5)
    assert server.requests[0]["chat_template_kwargs"] == {
        "reasoning_strength": "minimal",  # the one Glimmer's template reads (#28)
        "enable_thinking": False,
    }


def test_more_than_three_recommendations_are_rejected() -> None:
    rec = reply()["recommendations"][0]
    ctx = context(*demo())
    with pytest.raises(ValueError):
        output.parse(json.dumps(reply(recommendations=[rec] * 4)), ctx)
    assert output.parse(json.dumps(reply(recommendations=[rec] * 3)), ctx)


def test_long_texts_are_rejected() -> None:
    rec = {**reply()["recommendations"][0], "why": "word " * 40}
    with pytest.raises(ValueError):
        output.parse(json.dumps(reply(recommendations=[rec])), context(*demo()))


def test_dry_run_prints_the_request_size_without_a_server(capsys, clean_env) -> None:
    assert record.main(["analysis", "--dry-run"]) == 0
    line = capsys.readouterr().out
    assert "prompt chars=" in line and "max_tokens=2000" in line


# --- reasoning before the JSON (llama-server --reasoning-format none, #28) ---------------------


@pytest.mark.parametrize(
    ("content", "expected"),
    [
        ('{"answer": "4"}', '{"answer": "4"}'),
        (
            'We need JSON. Probably {"answer":4,"explanation":"x"} or so.\n\n'
            'Output JSON.{"answer": "4"}',
            '{"answer": "4"}',
        ),
        ('Thinking... {"a": {"b": [1, {"c": 2}]}}  ', '{"a": {"b": [1, {"c": 2}]}}'),
        ("no json here", "no json here"),
        ('{"cut": "off', '{"cut": "off'),
    ],
)
def test_the_json_after_the_reasoning_is_the_reply(content: str, expected: str) -> None:
    from app.adapters.glimmer import final_json

    assert final_json(content) == expected


def test_the_client_returns_the_json_that_ends_a_reasoned_reply() -> None:
    server = FakeServer('Short reasoning about {"x": 1}. Output JSON.{"headline": "ok"}')
    assert server.client().chat("sys", "user", timeout_s=5) == '{"headline": "ok"}'


def test_the_schema_is_sent_as_the_server_can_enforce_it() -> None:
    """$refs inlined and no string patterns: either breaks llama-server's grammar (#28)."""
    from app.agent.output import output_schema

    server = FakeServer("{}")
    server.client().chat("sys", "user", timeout_s=5, schema=output_schema())
    sent = server.requests[0]["response_format"]["json_schema"]["schema"]
    text = json.dumps(sent)
    assert "$ref" not in text and "$defs" not in text
    assert '"pattern"' not in text
    assert sent["properties"]["headline"]["maxLength"] == 90  # lengths and enums stay
    observation = sent["properties"]["observations"]["items"]
    assert observation["additionalProperties"] is False
    assert set(observation["properties"]) == {"objectId", "text", "basis", "confidence"}
    recommendation = sent["properties"]["recommendations"]["items"]
    assert recommendation["additionalProperties"] is False
    assert "pattern" in json.dumps(output_schema())  # the reply is still checked with them


def test_the_run_schema_allows_exactly_the_runs_ids_actions_and_sources() -> None:
    """The grammar can't use patterns, so the run's values are enums (#28)."""
    from app.agent.output import output_schema

    ctx = context(*demo())
    schema = output_schema(ctx)
    rec = schema["$defs"]["Recommendation"]["properties"]
    ids = rec["targetObjectId"]["anyOf"][0]["enum"]
    assert ids == sorted(ctx.object_ids)
    assert set(rec["actionType"]["enum"]) <= set(ctx.actions)
    assert rec["sourceRefs"]["items"]["enum"] == sorted(ctx.source_ids)
    obs = schema["$defs"]["Observation"]["properties"]["objectId"]
    assert obs["anyOf"][0]["enum"] == ids
    assert (
        output_schema()["$defs"]["Recommendation"]["properties"]["targetObjectId"]
        != (rec["targetObjectId"])
    )  # without a run, the generic schema


# --- names, not ids (#160) ----------------------------------------------------------------


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("obj_01 tips and blocks door_01.", "The bookshelf tips and blocks the door."),
        ("In this scenario the obj_01 tips.", "In this scenario the bookshelf tips."),
        ("It slid. obj_02 stayed.", "It slid. The bed stayed."),
        ("Nothing about obj_99 here.", "Nothing about obj_99 here."),
        ("No ids at all.", "No ids at all."),
    ],
)
def test_ids_in_texts_become_names(text: str, expected: str) -> None:
    names = {"obj_01": "bookshelf", "obj_02": "bed", "door_01": "door"}
    assert output.name_ids(text, names) == expected


def test_a_reply_with_raw_ids_is_shown_with_names_and_keeps_ids_in_fields() -> None:
    twin, run = demo()
    raw = reply(headline="Anchor obj_01 by door_01")
    raw["recommendations"][0]["why"] = "obj_01 tipped in the simulation."
    analysis = glimmer_analysis(FakeServer(raw).client(), twin, run, timeout_s=5)
    assert_valid(analysis, "safety-analysis")
    name = next(o for o in twin["objects"] if o["id"] == "obj_01")
    name = (name.get("displayName") or name["label"]).replace("_", " ").lower()
    assert "obj_01" not in json.dumps([analysis["headline"], analysis["recommendations"][0]["why"]])
    assert analysis["headline"].startswith(f"Anchor the {name}")
    assert analysis["recommendations"][0]["targetObjectId"] == "obj_01"


# --- hand-off folder (#160) ---------------------------------------------------------------


def test_a_hand_off_folder_is_served_by_run_key(settings: Settings, tmp_path) -> None:
    client = make_client(settings)
    run = baseline_run(client)
    local = recordings.RecordingStore(tmp_path / "rec")
    made = local.save(run, output.to_payload(output.parse(json.dumps(reply()), context(
        client.get(f"{API}/rooms/{DEMO_SESSION_ID}").json(), run)), context(
        client.get(f"{API}/rooms/{DEMO_SESSION_ID}").json(), run)), {"latencyMs": 7})  # fmt: skip
    handoff = tmp_path / "agent"
    handoff.mkdir()
    (handoff / f"{run['runId']}.analysis.json").write_bytes(made.read_bytes())
    index = {"recordings": [{"runId": run["runId"], "runKey": recordings.run_key(run),
                             "file": f"{run['runId']}.analysis.json"}]}  # fmt: skip
    (handoff / "index.json").write_text(json.dumps(index), encoding="utf-8")

    twin = client.get(f"{API}/rooms/{DEMO_SESSION_ID}").json()
    store = recordings.RecordingStore(settings.recordings_dir, [handoff])
    served = store.serve(twin, run)
    assert served is not None and served["modelRun"]["status"] == "cached"
    assert served["source"] == "muse_glimmer"
    # Another result is not served from the hand-off.
    other = {**run, "events": run["events"][1:]}
    assert store.serve(twin, other) is None
    # An index entry pointing outside the folder is ignored.
    index["recordings"][0]["file"] = "../x.json"
    (handoff / "index.json").write_text(json.dumps(index), encoding="utf-8")
    assert recordings.RecordingStore(settings.recordings_dir, [handoff]).serve(twin, run) is None
