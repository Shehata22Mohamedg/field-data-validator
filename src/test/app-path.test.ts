import { describe, expect, it } from "vitest";
import { appPath } from "../lib/app-path";

describe("GitHub Pages app URLs", () => {
  it("keeps app pages and files underneath the repository", () => {
    expect(appPath("/entry", "/field-data/")).toBe("/field-data/entry");
    expect(appPath("sw.js", "/field-data/")).toBe("/field-data/sw.js");
    expect(appPath("/", "/field-data/")).toBe("/field-data/");
  });

  it("also supports a root-domain deployment", () => {
    expect(appPath("/settings", "/")).toBe("/settings");
    expect(appPath("manifest.webmanifest", "/")).toBe("/manifest.webmanifest");
  });
});