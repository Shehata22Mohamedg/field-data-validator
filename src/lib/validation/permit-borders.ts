export type PermitPolygon = [number, number][];
export interface PermitBorders {
  datumZone: string;
  toleranceMeters: number;
  polygons: Record<string, PermitPolygon>;
}

export function normalizePermitBorders(raw: unknown, fallback: PermitBorders): PermitBorders {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fallback;
  const input = raw as Record<string, unknown>;
  const polygons: Record<string, PermitPolygon> = {};
  const value = input["polygons"];
  if (value && typeof value === "object" && !Array.isArray(value)) {
    for (const [permit, points] of Object.entries(value)) {
      if (!Array.isArray(points) || points.length < 3 || !points.every((p) =>
        Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === "number" && Number.isFinite(n))))
        throw new Error(`Permit ${permit} needs at least three valid metre-coordinate corners.`);
      const key = permit.trim().replace(/^PR/i, "");
      if (!/^\d+$/.test(key) || new Set(points.map((p) => JSON.stringify(p))).size < 3)
        throw new Error(`Invalid permit polygon: ${permit}.`);
      polygons[key] = points as PermitPolygon;
    }
  }
  return {
    datumZone: typeof input["datumZone"] === "string" ? input["datumZone"].trim() : fallback.datumZone,
    toleranceMeters: typeof input["toleranceMeters"] === "number" && Number.isFinite(input["toleranceMeters"])
      ? Math.max(0, input["toleranceMeters"]) : fallback.toleranceMeters,
    polygons: value === undefined ? fallback.polygons : polygons,
  };
}

/** Ray casting preserves concave borders; segment distance includes the boundary. */
export function insidePermit(x: number, y: number, polygon: PermitPolygon, tolerance: number): boolean {
  let inside = false;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    if (!a || !b) continue;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const lengthSquared = dx * dx + dy * dy;
    const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / lengthSquared));
    if (Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy) <= tolerance + 1e-7) return true;
    if ((a[1] > y) !== (b[1] > y) && x < a[0] + (y - a[1]) * dx / dy) inside = !inside;
  }
  return inside;
}

export function parsePermitCsv(text: string): Record<string, PermitPolygon> {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((line) => line.trim() !== "");
  const split = (line: string) => line.split(",").map((v) => v.trim().replace(/^"|"$/g, ""));
  const header = split(lines[0] ?? "");
  const fields = ["permit", "corner", "easting_m", "northing_m"];
  if (!fields.every((field) => header.includes(field))) throw new Error(`CSV columns required: ${fields.join(", ")}.`);
  const groups: Record<string, { corner: number; point: [number, number] }[]> = {};
  for (const [i, line] of lines.slice(1).entries()) {
    const cells = split(line);
    const get = (field: string) => cells[header.indexOf(field)] ?? "";
    const key = get("permit").replace(/^PR/i, "");
    const values = [get("corner"), get("easting_m"), get("northing_m")];
    const [corner = NaN, x = NaN, y = NaN] = values.map(Number);
    if (!/^\d+$/.test(key) || values.some((v) => v === "") || ![corner, x, y].every(Number.isFinite) || !Number.isInteger(corner) || corner < 1)
      throw new Error(`Invalid permit corner in CSV row ${i + 2}.`);
    const group = groups[key] ?? [];
    if (group.some((p) => p.corner === corner)) throw new Error(`Duplicate corner ${corner} for permit PR${key}.`);
    group.push({ corner, point: [x, y] });
    groups[key] = group;
  }
  if (Object.keys(groups).length === 0) throw new Error("The CSV contains no permit corners.");
  const polygons = Object.fromEntries(Object.entries(groups).map(([key, points]) =>
    [key, points.sort((a, b) => a.corner - b.corner).map((p) => p.point)]));
  return normalizePermitBorders({ polygons }, { datumZone: "", toleranceMeters: 0, polygons: {} }).polygons;
}