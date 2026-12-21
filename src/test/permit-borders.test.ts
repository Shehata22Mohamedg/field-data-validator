import { describe, expect, it } from "vitest";
import { insidePermit, parsePermitCsv, type PermitPolygon } from "@/lib/validation/permit-borders";

describe("permit polygon geometry and CSV", () => {
  const concave: PermitPolygon = [[0, 0], [10, 0], [10, 4], [4, 4], [4, 10], [0, 10]];
  it("preserves concave borders rather than using a bounding box", () => {
    expect(insidePermit(2, 8, concave, 0)).toBe(true);
    expect(insidePermit(8, 8, concave, 0)).toBe(false);
    expect(insidePermit(4, 8, concave, 0)).toBe(true);
    expect(insidePermit(0, 0, [...concave].reverse(), 0)).toBe(true);
  });
  it("accepts BOM CSV and orders the polygon by corner number", () => {
    expect(parsePermitCsv("\uFEFFpermit,corner,easting_m,northing_m,longitude\nPR3419,3,10,10,0\nPR3419,1,0,0,0\nPR3419,2,10,0,0")).toEqual({ "3419": [[0, 0], [10, 0], [10, 10]] });
  });
  it("rejects missing columns, invalid numbers, duplicate corners and incomplete polygons", () => {
    expect(() => parsePermitCsv("permit,corner\nPR3419,1")).toThrow();
    expect(() => parsePermitCsv("permit,corner,easting_m,northing_m\nPR3419,1,no,0")).toThrow();
    expect(() => parsePermitCsv("permit,corner,easting_m,northing_m\nPR3419,1,0,0\nPR3419,1,10,0")).toThrow();
    expect(() => parsePermitCsv("permit,corner,easting_m,northing_m\nPR3419,1,0,0\nPR3419,2,10,0")).toThrow();
  });
});