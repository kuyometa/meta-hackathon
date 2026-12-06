"""Rule advice groups repeated names (#198): "both potted plants", one recommendation each."""

from __future__ import annotations

import json

import pytest

from app.agent import rules
from app.contracts import CONTRACTS_DIR, DEMO_ROOM_DIR

LOBBY = CONTRACTS_DIR / "fixtures" / "demo-lobby"


def advice(folder, run: str) -> dict:
    twin = json.loads((folder / "room-session.json").read_text("utf-8"))
    return rules.analyze(twin, json.loads((folder / f"{run}.json").read_text("utf-8")))


@pytest.mark.parametrize(
    ("items", "text"),
    [
        (["bookshelf"], "the bookshelf"),
        (["wooden chair", "armchair"], "the wooden chair and the armchair"),
        (["potted plant", "potted plant"], "both potted plants"),
        (["stanchion"] * 3, "the three stanchions"),
        (["phone booth", "potted plant", "potted plant"], "the phone booth and both potted plants"),
        (["bench", "bus", "shelf", "toy"], "the bench, the bus, the shelf and the toy"),
        (["bench", "bench", "shelf", "shelf", "toy", "toy", "dummy", "dummy"],
         "both benches, both shelves, both toys and both dummies"),
    ],
)  # fmt: skip
def test_names_are_grouped(items: list[str], text: str) -> None:
    assert rules._and(items) == text


def test_lobby_child_safety_says_both_potted_plants() -> None:
    a = advice(LOBBY, "child_safety.run.baseline")
    assert a["headline"] == "Anchor the phone booth and both potted plants to the wall"
    [rec] = a["recommendations"]
    assert rec["why"].startswith("They are tall and not anchored, so a child pulling on them")
    assert "whether the phone booth and both potted plants are already" in rec["uncertainty"]


def test_lobby_earthquake_gives_one_recommendation_per_name() -> None:
    recs = advice(LOBBY, "earthquake.run.strong.baseline")["recommendations"]
    titles = [r["title"] for r in recs]
    assert len(titles) == len(set(titles))
    assert "Consider anchoring both stanchions to the wall" in titles
    stanchions = next(r for r in recs if "stanchions" in r["title"])
    assert stanchions["why"].startswith("They ")
    assert stanchions["targetObjectId"] in {"obj_07", "obj_08"}


def test_bedroom_advice_without_repeats_is_unchanged() -> None:
    cs = advice(DEMO_ROOM_DIR, "child_safety.run.baseline")
    assert [r["title"] for r in cs["recommendations"]] == [
        "Consider anchoring the bookshelf to the wall",
        "Move the skateboard down to a low, stable place",
        "Move the wooden chair and the armchair away from the window",
    ]
    assert cs["recommendations"][0]["why"] == (
        "It is tall and not anchored, so a child pulling on it or climbing it can tip it."
    )
    quake = advice(DEMO_ROOM_DIR, "earthquake.run.strong.baseline")
    assert quake["headline"] == "Anchoring the bookshelf to the wall"
    assert quake["recommendations"][1]["why"] == (
        "It slid in the simulated shake and blocked the door."
    )
