"""fal SAM 3 image output → detection records (issue #32, ADR-0003).

The backend calls ``fal-ai/sam-3/image`` once per text prompt and passes the JSON here.
This module never calls the network and never reads keys.

fal output (https://fal.ai/models/fal-ai/sam-3/image/api, checked 2026-12-05):
``metadata: [{index, score, box}]``, where ``box`` is **normalized cxcywh**
``[cx, cy, w, h]`` and ``score`` is the mask confidence. The top-level ``boxes`` /
``scores`` lists are only used when ``metadata`` is absent. SAM 3 has no class field:
the label is the prompt phrase.
"""

from __future__ import annotations

from typing import Any, Dict, List, Mapping, Optional, Sequence


def box_cxcywh_to_bbox2d(box: Sequence[float]) -> Dict[str, float]:
    """Normalized ``[cx, cy, w, h]`` → spec §7.1 ``bbox2d`` (top-left, normalized),
    clamped to the image."""
    if len(box) != 4:
        raise ValueError(f"box must be [cx, cy, w, h], got {box!r}")
    cx, cy, w, h = (float(v) for v in box)
    x0, y0 = _clamp(cx - w / 2), _clamp(cy - h / 2)
    x1, y1 = _clamp(cx + w / 2), _clamp(cy + h / 2)
    return {
        "x": round(x0, 6),
        "y": round(y0, 6),
        "width": round(x1 - x0, 6),
        "height": round(y1 - y0, 6),
    }


def detections_from_fal(
    response: Mapping[str, Any], label: str, *, min_score: float = 0.0
) -> List[Dict[str, Any]]:
    """One fal SAM 3 response for prompt ``label`` → detections in mask-index order.

    Each detection is ``{"label", "maskIndex", "confidence", "bbox2d"}``. ``confidence``
    is the model score in [0, 1], an estimate and not a calibrated probability (spec §7).
    It is ``None`` when fal returned no score. Detections without a box are kept with
    ``bbox2d: None``, because the mask may still feed SAM 3D.
    """
    items = response.get("metadata")
    if items is None:
        boxes = response.get("boxes") or []
        scores = response.get("scores") or []
        count = max(len(boxes), len(scores))
        items = [
            {
                "index": i,
                "box": boxes[i] if i < len(boxes) else None,
                "score": scores[i] if i < len(scores) else None,
            }
            for i in range(count)
        ]

    detections = []
    for item in sorted(items, key=lambda m: int(m.get("index", 0))):
        score: Optional[float] = item.get("score")
        if score is not None:
            score = round(_clamp(float(score)), 4)
            if score < min_score:
                continue
        box = item.get("box")
        detections.append(
            {
                "label": label,
                "maskIndex": int(item.get("index", 0)),
                "confidence": score,
                "bbox2d": box_cxcywh_to_bbox2d(box) if box else None,
            }
        )
    return detections


def _clamp(value: float) -> float:
    return min(1.0, max(0.0, value))
