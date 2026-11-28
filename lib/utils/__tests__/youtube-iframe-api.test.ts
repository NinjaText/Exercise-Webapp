import { describe, it, expect } from "vitest";
import { describeYouTubeError } from "../youtube-iframe-api";

describe("describeYouTubeError", () => {
  it("explains an owner's no-embedding setting (101/150) as not ours to fix", () => {
    expect(describeYouTubeError(101)).toMatch(/outside YouTube/);
    expect(describeYouTubeError(150)).toMatch(/outside YouTube/);
  });

  it("maps the other documented codes and falls back for unknown ones", () => {
    expect(describeYouTubeError(2)).toMatch(/valid video/);
    expect(describeYouTubeError(100)).toMatch(/removed or is private/);
    expect(describeYouTubeError(999)).toMatch(/can't be played here/);
  });
});
