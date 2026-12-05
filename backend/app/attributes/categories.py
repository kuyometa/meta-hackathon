"""Category fallback: typical size, material and mass per object label (spec §8, §9).

Used when Glimmer is unreachable, times out or returns invalid output. Values are
ordinary household sizes, not measurements, so their confidence stays low and the user
confirms every value before it reaches the physics (spec §5.3).
"""

from __future__ import annotations

import re
from dataclasses import dataclass

# A known category is a typical value, not a measurement.
CATEGORY_CONFIDENCE = 0.4
# Anything not in the table: a conservative box the user must check (issue #56: <= 0.3).
UNKNOWN_CONFIDENCE = 0.2


@dataclass(frozen=True)
class CategoryPrior:
    width: float
    height: float
    depth: float
    material: str
    mass_kg: float
    mass_uncertainty: float  # relative, e.g. 0.3 = +-30 %
    contents: str = "unknown"
    confidence: float = CATEGORY_CONFIDENCE


PRIORS: dict[str, CategoryPrior] = {
    "bookshelf": CategoryPrior(0.8, 1.9, 0.35, "particle_board", 45.0, 0.35, "books, partly full"),
    "shelf": CategoryPrior(0.8, 1.8, 0.3, "particle_board", 35.0, 0.4, "unknown"),
    "dresser": CategoryPrior(1.0, 1.1, 0.5, "particle_board", 55.0, 0.35, "clothes"),
    "wardrobe": CategoryPrior(1.0, 2.0, 0.6, "particle_board", 80.0, 0.35, "clothes"),
    "tv_stand": CategoryPrior(1.4, 0.5, 0.4, "particle_board", 25.0, 0.3, "unknown"),
    "tv": CategoryPrior(1.25, 0.75, 0.08, "plastic_glass", 15.0, 0.3, "none"),
    "sofa": CategoryPrior(2.1, 0.85, 0.9, "upholstered_wood", 45.0, 0.35, "none"),
    "coffee_table": CategoryPrior(1.1, 0.45, 0.6, "wood", 18.0, 0.35, "unknown"),
    "table": CategoryPrior(1.4, 0.75, 0.8, "wood", 30.0, 0.4, "unknown"),
    "chair": CategoryPrior(0.45, 0.9, 0.5, "wood", 6.0, 0.4, "none"),
    "bed": CategoryPrior(1.6, 0.5, 2.0, "wood", 60.0, 0.4, "mattress"),
    "potted_plant": CategoryPrior(0.4, 1.0, 0.4, "ceramic_soil", 10.0, 0.5, "soil"),
    "curtain": CategoryPrior(1.4, 2.4, 0.05, "fabric", 3.0, 0.5, "none"),
    "lamp": CategoryPrior(0.35, 1.6, 0.35, "metal", 5.0, 0.4, "none"),
    "mirror": CategoryPrior(0.6, 1.2, 0.03, "glass", 12.0, 0.4, "none"),
    "socket": CategoryPrior(0.08, 0.08, 0.04, "plastic", 0.1, 0.5, "none"),
    # Bedroom demo room (#35): single bed, desk, chairs, armchair, rug, wall objects.
    "desk": CategoryPrior(1.2, 0.75, 0.6, "particle_board", 30.0, 0.35, "unknown"),
    "office_chair": CategoryPrior(0.65, 1.1, 0.65, "plastic_metal", 13.0, 0.35, "none"),
    "armchair": CategoryPrior(0.85, 0.9, 0.85, "upholstered_wood", 30.0, 0.4, "none"),
    "rug": CategoryPrior(1.6, 0.01, 2.3, "fabric", 6.0, 0.5, "none"),
    "air_conditioner": CategoryPrior(0.85, 0.3, 0.22, "plastic_metal", 10.0, 0.3, "none"),
    "picture_frame": CategoryPrior(0.5, 0.7, 0.03, "wood_glass", 2.5, 0.5, "none"),
    "skateboard": CategoryPrior(0.8, 0.12, 0.21, "wood", 3.5, 0.3, "none"),
    # Demo room v2 (ADR-0006, #106).
    "vacuum_cleaner": CategoryPrior(0.3, 1.1, 0.3, "plastic_metal", 4.0, 0.4, "none"),
    "ironing_board": CategoryPrior(1.2, 0.9, 0.35, "metal", 6.0, 0.4, "none"),
    # Openings (ADR-0005): metric-scale anchors; they become openings[], not objects.
    "door": CategoryPrior(0.9, 2.0, 0.05, "wood", 25.0, 0.4, "none"),
    "window": CategoryPrior(1.2, 1.2, 0.1, "glass", 20.0, 0.5, "none"),
}

# Detection prompts and common synonyms -> table key.
ALIASES: dict[str, str] = {
    "television": "tv",
    "tv_cabinet": "tv_stand",
    "tv_unit": "tv_stand",
    "bookcase": "bookshelf",
    "shelving": "shelf",
    "chest_of_drawers": "dresser",
    "closet": "wardrobe",
    "couch": "sofa",
    "plant": "potted_plant",
    "outlet": "socket",
    "power_socket": "socket",
    "dining_table": "table",
    "writing_desk": "desk",
    "desk_chair": "office_chair",
    "swivel_chair": "office_chair",
    "single_bed": "bed",
    "carpet": "rug",
    "ac_unit": "air_conditioner",
    "picture": "picture_frame",
    "frame": "picture_frame",
    "painting": "picture_frame",
    "floor_lamp": "lamp",
    "wooden_chair": "chair",
    "sliding_wardrobe": "wardrobe",
    "vacuum": "vacuum_cleaner",
}

# A box the user must check: big enough that tipping is considered, light enough not to
# overstate an impact.
UNKNOWN_PRIOR = CategoryPrior(0.5, 0.8, 0.4, "unknown", 15.0, 0.8, "unknown", UNKNOWN_CONFIDENCE)


def normalize_label(label: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", label.strip().lower()).strip("_")


def prior_for(label: str) -> tuple[CategoryPrior, bool]:
    """The prior for a label, and whether the label is a known category."""
    key = normalize_label(label)
    key = ALIASES.get(key, key)
    prior = PRIORS.get(key)
    return (prior, True) if prior else (UNKNOWN_PRIOR, False)


def size_priors() -> dict[str, tuple[float, float, float]]:
    """``{label: (width, height, depth)}`` in metres for simulation's metric scale (#78).

    Table keys plus every alias, so a twin label matches in either spelling.
    """
    sizes = {k: (p.width, p.height, p.depth) for k, p in PRIORS.items()}
    for alias, key in ALIASES.items():
        if key in sizes:
            sizes.setdefault(alias.replace(" ", "_"), sizes[key])
    return sizes
