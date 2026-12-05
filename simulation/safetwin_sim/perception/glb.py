"""Minimal GLB (binary glTF 2.0) tools, stdlib only (issue #32).

* :func:`read_glb` / :func:`write_glb`: split and rebuild the JSON and BIN chunks.
* :func:`local_bounds`: scene bounds from the POSITION accessors' ``min``/``max``
  (required by glTF 2.0 for POSITION) through the node transforms.
* :func:`glb_stats`: triangle count and embedded texture sizes (PNG/JPEG headers), with
  warnings above the frontend budget (20k triangles, 1024² textures, 2 MB; #9 / ADR-0003).
* :func:`normalize_glb`: wraps the scene's root nodes in one new root node with
  translation/rotation/scale, so the asset sits in its object frame (base-footprint
  origin, +z front, meters). Vertices and the BIN chunk are not touched.

Format reference: glTF 2.0 specification, sections "GLB File Format Specification"
and "Accessors" (https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html).
"""

from __future__ import annotations

import json
import math
import struct
from typing import Any, Dict, Iterator, List, Optional, Sequence, Tuple

GLB_MAGIC = 0x46546C67  # b"glTF"
CHUNK_JSON = 0x4E4F534A
CHUNK_BIN = 0x004E4942

MAX_TRIANGLES = 20_000
MAX_TEXTURE_SIDE = 1024
MAX_BYTES = 2 * 1024 * 1024

Matrix = List[float]  # 4×4, column-major like glTF


class GlbError(ValueError):
    """The bytes are not a GLB this module can handle."""


def read_glb(data: bytes) -> Tuple[Dict[str, Any], bytes]:
    """Return ``(gltf_json, bin_chunk)``. ``bin_chunk`` is ``b""`` if absent."""
    if len(data) < 20:
        raise GlbError("too short for a GLB")
    magic, version, length = struct.unpack_from("<III", data, 0)
    if magic != GLB_MAGIC or version != 2:
        raise GlbError("not a glTF 2.0 GLB")
    if length > len(data):
        raise GlbError("truncated GLB")
    offset, gltf, binary = 12, None, b""
    while offset + 8 <= length:
        chunk_len, chunk_type = struct.unpack_from("<II", data, offset)
        body = data[offset + 8 : offset + 8 + chunk_len]
        if chunk_type == CHUNK_JSON and gltf is None:
            gltf = json.loads(body.decode("utf-8"))
        elif chunk_type == CHUNK_BIN and not binary:
            binary = bytes(body)
        offset += 8 + chunk_len
    if gltf is None:
        raise GlbError("GLB has no JSON chunk")
    return gltf, binary


def write_glb(gltf: Dict[str, Any], binary: bytes = b"") -> bytes:
    """Build a GLB. JSON is padded with spaces and BIN with zeros to 4 bytes (spec)."""
    body = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    body += b" " * (-len(body) % 4)
    chunks = struct.pack("<II", len(body), CHUNK_JSON) + body
    if binary:
        padded = binary + b"\x00" * (-len(binary) % 4)
        chunks += struct.pack("<II", len(padded), CHUNK_BIN) + padded
    return struct.pack("<III", GLB_MAGIC, 2, 12 + len(chunks)) + chunks


def normalize_glb(
    data: bytes,
    translation: Sequence[float],
    rotation: Sequence[float],
    scale: Sequence[float],
    *,
    name: str = "safetwin_object_frame",
) -> bytes:
    """Wrap the default scene in a root node with the given TRS (quaternion [x,y,z,w])."""
    gltf, binary = read_glb(data)
    nodes = gltf.setdefault("nodes", [])
    scene_index = gltf.get("scene", 0)
    scenes = gltf.get("scenes") or [{"nodes": list(range(len(nodes)))}]
    gltf["scenes"] = scenes
    scene = scenes[scene_index]
    root = {
        "name": name,
        "translation": [float(v) for v in translation],
        "rotation": [float(v) for v in rotation],
        "scale": [float(v) for v in scale],
        "children": list(scene.get("nodes", [])),
    }
    nodes.append(root)
    scene["nodes"] = [len(nodes) - 1]
    gltf["scene"] = scene_index
    return write_glb(gltf, binary)


def local_bounds(data: bytes) -> Dict[str, List[float]]:
    """AABB of the default scene in the GLB's own frame, node transforms applied."""
    gltf, _ = read_glb(data)
    lo = [math.inf] * 3
    hi = [-math.inf] * 3
    for matrix, mesh in _mesh_instances(gltf):
        for prim in mesh.get("primitives", []):
            acc_index = (prim.get("attributes") or {}).get("POSITION")
            if acc_index is None:
                continue
            acc = gltf["accessors"][acc_index]
            if "min" not in acc or "max" not in acc:
                raise GlbError("POSITION accessor without min/max")
            for corner in _corners(acc["min"], acc["max"]):
                p = _transform_point(matrix, corner)
                for k in range(3):
                    lo[k], hi[k] = min(lo[k], p[k]), max(hi[k], p[k])
    if lo[0] == math.inf:
        raise GlbError("GLB scene has no mesh positions")
    return {"min": [round(v, 6) for v in lo], "max": [round(v, 6) for v in hi]}


def vertices(data: bytes) -> List[Tuple[float, float, float]]:
    """Every mesh vertex of the default scene in the GLB's own frame, node transforms
    applied. Supports FLOAT VEC3 ``POSITION`` accessors (what SAM 3D writes)."""
    gltf, binary = read_glb(data)
    out: List[Tuple[float, float, float]] = []
    for matrix, mesh in _mesh_instances(gltf):
        for prim in mesh.get("primitives", []):
            acc_index = (prim.get("attributes") or {}).get("POSITION")
            if acc_index is None:
                continue
            acc = gltf["accessors"][acc_index]
            if acc.get("componentType") != 5126 or acc.get("type") != "VEC3":
                raise GlbError("POSITION accessor is not FLOAT VEC3")
            view = gltf["bufferViews"][acc["bufferView"]]
            stride = view.get("byteStride") or 12
            start = view.get("byteOffset", 0) + acc.get("byteOffset", 0)
            for i in range(acc["count"]):
                p = struct.unpack_from("<3f", binary, start + i * stride)
                out.append(_transform_point(matrix, p))
    return out


def tall_end(data: bytes, *, margin: float = 0.15) -> Optional[str]:
    """``"+z"`` or ``"-z"``: the end of the mesh (outer quarter along z) whose top is
    clearly higher, e.g. a bed's headboard or a chair's backrest; ``None`` if neither end
    is higher by ``margin`` × the mesh height. Uses the 95th-percentile height per end."""
    pts = vertices(data)
    zs = [p[2] for p in pts]
    ys = [p[1] for p in pts]
    z0, z1 = min(zs), max(zs)
    quarter = (z1 - z0) / 4
    height = max(ys) - min(ys)

    def top(points: List[float]) -> float:
        points = sorted(points)
        return points[int(0.95 * (len(points) - 1))] if points else -math.inf

    back = top([p[1] for p in pts if p[2] <= z0 + quarter])
    front = top([p[1] for p in pts if p[2] >= z1 - quarter])
    if abs(front - back) < margin * height:
        return None
    return "+z" if front > back else "-z"


def glb_stats(data: bytes) -> Dict[str, Any]:
    """Triangles (per mesh instance), texture sizes, byte size, and budget warnings."""
    gltf, binary = read_glb(data)
    triangles = 0
    for _, mesh in _mesh_instances(gltf):
        for prim in mesh.get("primitives", []):
            mode = prim.get("mode", 4)
            if "indices" in prim:
                count = gltf["accessors"][prim["indices"]]["count"]
            else:
                pos = (prim.get("attributes") or {}).get("POSITION")
                count = gltf["accessors"][pos]["count"] if pos is not None else 0
            if mode == 4:  # TRIANGLES
                triangles += count // 3
            elif mode in (5, 6):  # TRIANGLE_STRIP, TRIANGLE_FAN
                triangles += max(count - 2, 0)

    textures = []
    for image in gltf.get("images", []):
        size = None
        view_index = image.get("bufferView")
        if view_index is not None:
            view = gltf["bufferViews"][view_index]
            start = view.get("byteOffset", 0)
            size = image_size(binary[start : start + view["byteLength"]])
        textures.append({"mimeType": image.get("mimeType"), "size": list(size) if size else None})

    warnings = []
    if triangles > MAX_TRIANGLES:
        warnings.append(f"{triangles} triangles exceed the {MAX_TRIANGLES} budget")
    for tex in textures:
        if tex["size"] and max(tex["size"]) > MAX_TEXTURE_SIDE:
            warnings.append(f"texture {tex['size'][0]}x{tex['size'][1]} exceeds 1024x1024")
    if len(data) > MAX_BYTES:
        warnings.append(f"{len(data)} bytes exceed the 2 MB budget")
    return {"triangles": triangles, "textures": textures, "bytes": len(data), "warnings": warnings}


def image_size(blob: bytes) -> Optional[Tuple[int, int]]:
    """(width, height) from a PNG or JPEG header, else ``None``."""
    if blob[:8] == b"\x89PNG\r\n\x1a\n" and len(blob) >= 24:
        return struct.unpack(">II", blob[16:24])
    if blob[:2] == b"\xff\xd8":
        i = 2
        while i + 9 < len(blob):
            if blob[i] != 0xFF:
                i += 1
                continue
            marker = blob[i + 1]
            if marker in (0xD8, 0x01) or 0xD0 <= marker <= 0xD7:
                i += 2
                continue
            seg_len = struct.unpack(">H", blob[i + 2 : i + 4])[0]
            if marker in (0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE):
                height, width = struct.unpack(">HH", blob[i + 5 : i + 9])
                return width, height
            i += 2 + seg_len
    return None


# --- Scene traversal and matrices -----------------------------------------------------


def _mesh_instances(gltf: Dict[str, Any]) -> Iterator[Tuple[Matrix, Dict[str, Any]]]:
    nodes = gltf.get("nodes", [])
    scenes = gltf.get("scenes")
    roots = scenes[gltf.get("scene", 0)].get("nodes", []) if scenes else list(range(len(nodes)))
    stack = [(index, _identity()) for index in reversed(roots)]
    seen = 0
    while stack:
        index, parent = stack.pop()
        seen += 1
        if seen > 100_000:
            raise GlbError("node graph too large or cyclic")
        node = nodes[index]
        matrix = _mul(parent, _node_matrix(node))
        if "mesh" in node:
            yield matrix, gltf["meshes"][node["mesh"]]
        for child in reversed(node.get("children", [])):
            stack.append((child, matrix))


def _node_matrix(node: Dict[str, Any]) -> Matrix:
    if "matrix" in node:
        return [float(v) for v in node["matrix"]]
    t = node.get("translation", (0.0, 0.0, 0.0))
    x, y, z, w = node.get("rotation", (0.0, 0.0, 0.0, 1.0))
    s = node.get("scale", (1.0, 1.0, 1.0))
    r = [
        1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w),
        2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w),
        2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y),
    ]  # fmt: skip
    return [
        r[0] * s[0], r[1] * s[0], r[2] * s[0], 0.0,
        r[3] * s[1], r[4] * s[1], r[5] * s[1], 0.0,
        r[6] * s[2], r[7] * s[2], r[8] * s[2], 0.0,
        t[0], t[1], t[2], 1.0,
    ]  # fmt: skip


def _identity() -> Matrix:
    return [1.0, 0, 0, 0, 0, 1.0, 0, 0, 0, 0, 1.0, 0, 0, 0, 0, 1.0]


def _mul(a: Matrix, b: Matrix) -> Matrix:
    """Column-major a·b."""
    out = [0.0] * 16
    for col in range(4):
        for row in range(4):
            out[col * 4 + row] = sum(a[k * 4 + row] * b[col * 4 + k] for k in range(4))
    return out


def _transform_point(m: Matrix, p: Sequence[float]) -> Tuple[float, float, float]:
    return (
        m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
        m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
        m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
    )


def _corners(lo: Sequence[float], hi: Sequence[float]) -> Iterator[Tuple[float, float, float]]:
    for x in (lo[0], hi[0]):
        for y in (lo[1], hi[1]):
            for z in (lo[2], hi[2]):
                yield (x, y, z)
