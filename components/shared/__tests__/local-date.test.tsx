import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { LocalDate } from "../local-date";

describe("LocalDate", () => {
  it("renders the standard date format in a <time> element", () => {
    const html = renderToStaticMarkup(<LocalDate value={new Date(2026, 11, 5, 12)} />);
    expect(html).toContain("<time");
    expect(html).toContain("Dec 5, 2026");
  });
  it("supports the long header format", () => {
    const html = renderToStaticMarkup(<LocalDate value={new Date(2026, 11, 5, 12)} format="long" />);
    expect(html).toContain("Saturday, December 5, 2026");
  });
  it("renders an em dash for empty input", () => {
    const html = renderToStaticMarkup(<LocalDate value={null} />);
    expect(html).toContain("—");
    expect(html).not.toContain("datetime=");
  });
});
