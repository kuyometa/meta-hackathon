"""Analytic rocking-block model (Housner 1963), independent of any physics engine.

A rigid, uniform rectangular block of half-width ``b`` (in the rocking direction) and
COM height ``h`` stands free on a floor that accelerates horizontally with ``a(t)``.

* Rocking starts when ``|a| > g · tan(α)``, ``α = atan(b / h)``.
* While rocking about one base edge (angle ``θ``, sign = which edge), the equation of
  motion is

      θ'' = -p² · [ sin(α·sgn θ − θ) + (a(t) / g) · cos(α·sgn θ − θ) ],
      p² = 3g / (4R),  R = sqrt(b² + h²)

  (uniform block, moment of inertia about the edge ``I₀ = 4/3 · m · R²``).
* When ``θ`` crosses zero, the block impacts on the other edge and the angular velocity
  is multiplied by Housner's coefficient of restitution ``r = 1 − 1.5 · sin²α``.
* The block overturns when ``|θ| ≥ α`` (its COM passes over the pivot edge).

Sources: G. W. Housner, "The behavior of inverted pendulum structures during
earthquakes", Bull. Seismol. Soc. Am. 53(2), 403–417 (1963); N. Makris and Y. Roussos,
"Rocking response of rigid blocks under near-source ground motions", Géotechnique 50(3),
243–262 (2000), eq. 1–3 for the equation of motion and the restitution coefficient.

Assumptions (stated in the verifier output limitations): rigid block with uniform mass
(COM at the geometric centre unless a COM height is given), no sliding (friction high
enough), no bouncing, rocking in one vertical plane. The rocking response does not
depend on mass, so the mass-sensitivity check tests only the engine.

Units: meters, seconds, radians, m/s². Pure Python, deterministic.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Callable, Dict, Optional, Sequence

G = 9.81
OVERTURN_MARGIN = 1.0
"""Overturn when |θ| ≥ OVERTURN_MARGIN · α. 1.0 = the COM is over the pivot edge."""

REST_OMEGA_RAD_S = 1e-6
"""After an impact, a block whose angular velocity toward the new edge is below this
comes to rest (it re-lifts only if |a| exceeds g·tan(α) again)."""


@dataclass(frozen=True)
class RockingResult:
    """Outcome of one rocking simulation."""

    uplift: bool
    overturned: bool
    max_tilt_rad: float
    uplift_time_s: Optional[float]
    overturn_time_s: Optional[float]

    def as_dict(self) -> Dict[str, object]:
        return {
            "uplift": self.uplift,
            "overturned": self.overturned,
            "maxTiltRad": round(self.max_tilt_rad, 6),
            "upliftTimeSec": self.uplift_time_s,
            "overturnTimeSec": self.overturn_time_s,
        }


def tip_angle(half_width_m: float, com_height_m: float) -> float:
    """α = atan(b / h)."""
    return math.atan2(half_width_m, com_height_m)


def restitution(alpha: float) -> float:
    """Housner's coefficient of restitution for the angular velocity at impact."""
    return 1.0 - 1.5 * math.sin(alpha) ** 2


def simulate_rocking(
    half_width_m: float,
    com_height_m: float,
    acceleration: Sequence[float],
    time_step_s: float,
    *,
    substeps: int = 4,
) -> RockingResult:
    """Integrate the rocking equation over a sampled floor acceleration (m/s²).

    ``acceleration[i]`` is the floor acceleration at ``t = i · time_step_s`` along the
    rocking direction. It is linearly interpolated between samples. Integration uses
    classical RK4 with ``substeps`` steps per sample.
    """
    if half_width_m <= 0 or com_height_m <= 0:
        raise ValueError("half width and COM height must be positive")
    if time_step_s <= 0:
        raise ValueError("time step must be positive")

    alpha = tip_angle(half_width_m, com_height_m)
    radius = math.hypot(half_width_m, com_height_m)
    p2 = 3.0 * G / (4.0 * radius)
    r = restitution(alpha)
    threshold = G * math.tan(alpha)
    h = time_step_s / substeps

    # State: resting, or rocking about the edge on ``side`` (+1 / -1; θ has that sign).
    rocking = False
    side = 1.0
    theta = omega = 0.0
    uplift_time: Optional[float] = None
    max_tilt = 0.0

    def accel_at(i: int, frac: float) -> float:
        a0 = acceleration[i]
        a1 = acceleration[i + 1] if i + 1 < len(acceleration) else a0
        return a0 + (a1 - a0) * frac

    def rhs(th: float, a: float) -> float:
        phi = alpha * side - th
        return -p2 * (math.sin(phi) + (a / G) * math.cos(phi))

    for i in range(len(acceleration)):
        for k in range(substeps):
            t = (i + k / substeps) * time_step_s
            a = accel_at(i, k / substeps)
            if not rocking:
                if abs(a) <= threshold:
                    continue
                # Uplift about the edge away from the floor acceleration.
                rocking, side, theta, omega = True, (-1.0 if a > 0 else 1.0), 0.0, 0.0
                if uplift_time is None:
                    uplift_time = round(t, 6)
            a_mid = accel_at(i, (k + 0.5) / substeps)
            a_end = accel_at(i, (k + 1) / substeps)
            k1t, k1w = omega, rhs(theta, a)
            k2t, k2w = omega + 0.5 * h * k1w, rhs(theta + 0.5 * h * k1t, a_mid)
            k3t, k3w = omega + 0.5 * h * k2w, rhs(theta + 0.5 * h * k2t, a_mid)
            k4t, k4w = omega + h * k3w, rhs(theta + h * k3t, a_end)
            theta += h / 6.0 * (k1t + 2 * k2t + 2 * k3t + k4t)
            omega += h / 6.0 * (k1w + 2 * k2w + 2 * k3w + k4w)

            if theta * side <= 0.0:
                # Back on the floor: impact on the other edge (Housner restitution).
                theta, omega, side = 0.0, r * omega, -side
                if omega * side <= REST_OMEGA_RAD_S:
                    rocking, omega = False, 0.0
                continue
            max_tilt = max(max_tilt, abs(theta))
            if abs(theta) >= OVERTURN_MARGIN * alpha:
                return RockingResult(True, True, max_tilt, uplift_time, round(t + h, 6))

    return RockingResult(uplift_time is not None, False, max_tilt, uplift_time, None)


def sample(fn: Callable[[float], float], duration_s: float, time_step_s: float = 0.001) -> list:
    """Sample ``fn(t)`` at ``0, dt, …, duration`` (inclusive)."""
    n = int(round(duration_s / time_step_s))
    return [fn(i * time_step_s) for i in range(n + 1)]
