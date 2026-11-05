"""Convert the supplied Chhattisgarh boundary shapefiles to compact GeoJSON."""

from __future__ import annotations

import json
import math
import struct
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "public" / "map-boundaries"
LAYERS = {
    "cg-district-boundary": ("dist_e", "dist_h", "dist_cod"),
    "cg-block-boundary": ("blc_nam_e", "blc_nam_h", "dist_e"),
    "cg-tehsil-boundary": ("teh_e", "teh_h", "dist_cod"),
}
TOLERANCE = 0.00015  # about 17 m at Chhattisgarh latitudes


def simplify_open(points: list[tuple[float, float]], tolerance: float) -> list[tuple[float, float]]:
    """Douglas-Peucker simplification using squared point-to-segment distance."""
    if len(points) <= 2:
        return points
    start, end = points[0], points[-1]
    dx, dy = end[0] - start[0], end[1] - start[1]
    length_sq = dx * dx + dy * dy
    best_index, best_distance = 0, -1.0
    for index in range(1, len(points) - 1):
        point = points[index]
        if length_sq:
            ratio = max(0.0, min(1.0, ((point[0] - start[0]) * dx + (point[1] - start[1]) * dy) / length_sq))
            closest = (start[0] + ratio * dx, start[1] + ratio * dy)
            distance = (point[0] - closest[0]) ** 2 + (point[1] - closest[1]) ** 2
        else:
            distance = (point[0] - start[0]) ** 2 + (point[1] - start[1]) ** 2
        if distance > best_distance:
            best_index, best_distance = index, distance
    if best_distance <= tolerance * tolerance:
        return [start, end]
    left = simplify_open(points[: best_index + 1], tolerance)
    right = simplify_open(points[best_index:], tolerance)
    return left[:-1] + right


def simplify_ring(ring: list[tuple[float, float]]) -> list[list[float]]:
    if len(ring) > 1 and ring[0] == ring[-1]:
        ring = ring[:-1]
    if len(ring) <= 4:
        return [[x, y] for x, y in (*ring, ring[0])]
    farthest = max(range(1, len(ring)), key=lambda i: (ring[i][0] - ring[0][0]) ** 2 + (ring[i][1] - ring[0][1]) ** 2)
    simplified = simplify_open(ring[: farthest + 1], TOLERANCE)[:-1] + simplify_open(ring[farthest:] + [ring[0]], TOLERANCE)[:-1]
    if len(simplified) < 3:
        simplified = ring[:3]
    simplified.append(simplified[0])
    return [[round(x, 6), round(y, 6)] for x, y in simplified]


def ring_area(ring: list[list[float]]) -> float:
    return sum(ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1] for i in range(len(ring) - 1)) / 2


def read_dbf(path: Path) -> tuple[list[str], list[dict[str, str]]]:
    data = path.read_bytes()
    record_count = struct.unpack_from("<I", data, 4)[0]
    header_length, record_length = struct.unpack_from("<HH", data, 8)
    fields: list[tuple[str, int]] = []
    offset = 32
    while offset < header_length and data[offset] != 0x0D:
        descriptor = data[offset : offset + 32]
        name = descriptor[:11].split(b"\0", 1)[0].decode("ascii", "replace").strip().lower()
        fields.append((name, descriptor[16]))
        offset += 32

    rows: list[dict[str, str]] = []
    for row_index in range(record_count):
        start = header_length + row_index * record_length
        if data[start : start + 1] == b"*":
            rows.append({})
            continue
        cursor = start + 1
        row: dict[str, str] = {}
        for name, width in fields:
            value = data[cursor : cursor + width].strip().decode("utf-8", "replace")
            if "\ufffd" in value:
                value = data[cursor : cursor + width].strip().decode("cp1252", "replace")
            row[name] = value
            cursor += width
        rows.append(row)
    return [name for name, _ in fields], rows


def read_shapes(path: Path) -> list[list[list[tuple[float, float]]]]:
    data = path.read_bytes()
    shapes = []
    cursor = 100
    while cursor + 8 <= len(data):
        content_size = struct.unpack_from(">i", data, cursor + 4)[0] * 2
        start = cursor + 8
        shape_type = struct.unpack_from("<i", data, start)[0]
        if shape_type == 0:
            shapes.append([])
        elif shape_type == 5:
            part_count, point_count = struct.unpack_from("<ii", data, start + 36)
            part_offsets = struct.unpack_from("<" + "i" * part_count, data, start + 44)
            point_start = start + 44 + part_count * 4
            points = [struct.unpack_from("<dd", data, point_start + index * 16) for index in range(point_count)]
            ends = (*part_offsets[1:], point_count)
            shapes.append([points[begin:end] for begin, end in zip(part_offsets, ends)])
        else:
            raise ValueError(f"Unsupported shape type {shape_type} in {path}")
        cursor = start + content_size
    return shapes


def to_geojson(shapefile: Path, attribute_fields: tuple[str, str, str]) -> dict:
    fields, rows = read_dbf(shapefile.with_suffix(".dbf"))
    records = read_shapes(shapefile)
    features = []
    for index, rings in enumerate(records):
        if not rings or not rows[index]:
            continue
        simplified = [simplify_ring(ring) for ring in rings if len(ring) >= 4]
        if not simplified:
            continue
        outers = [ring for ring in simplified if ring_area(ring) < 0]
        holes = [ring for ring in simplified if ring_area(ring) >= 0]
        if not outers:
            outers, holes = [simplified[0]], simplified[1:]
        # Convert ESRI winding (clockwise shells) to RFC 7946 winding.
        polygons = [[list(reversed(outer))] for outer in outers]
        for hole in holes:
            # Assign each interior ring to the smallest containing outer shell.
            point = hole[0]
            candidates = [i for i, outer in enumerate(outers) if point_in_ring(point, outer)]
            if candidates:
                owner = min(candidates, key=lambda i: abs(ring_area(outers[i])))
                polygons[owner].append(list(reversed(hole)))
        row = rows[index]
        name_field, local_field, parent_field = attribute_fields
        properties = {
            "name": row.get(name_field, ""),
            "name_local": row.get(local_field, ""),
            "parent": row.get(parent_field, ""),
        }
        if "block_code" in fields:
            properties["code"] = row.get("block_code", "")
        elif "dist_cod" in fields:
            properties["code"] = row.get("dist_cod", "")
        elif "teh_cod" in fields:
            properties["code"] = row.get("teh_cod", "")
        geometry = {"type": "Polygon", "coordinates": polygons[0]} if len(polygons) == 1 else {"type": "MultiPolygon", "coordinates": polygons}
        features.append({"type": "Feature", "properties": properties, "geometry": geometry})
    return {"type": "FeatureCollection", "features": features}


def point_in_ring(point: list[float], ring: list[list[float]]) -> bool:
    x, y = point
    inside = False
    for i in range(len(ring) - 1):
        x1, y1 = ring[i]
        x2, y2 = ring[i + 1]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1 or 1e-30) + x1:
            inside = not inside
    return inside


def main() -> None:
    OUTPUT.mkdir(parents=True, exist_ok=True)
    for layer_name, fields in LAYERS.items():
        source = next((ROOT / "src" / "admin" / "components").glob(f"{layer_name}/*/*.shp"))
        geojson = to_geojson(source, fields)
        target = OUTPUT / f"{layer_name}.geojson"
        target.write_text(json.dumps(geojson, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        print(f"{target.relative_to(ROOT)}: {len(geojson['features'])} features, {target.stat().st_size / 1_000_000:.2f} MB")


if __name__ == "__main__":
    main()
