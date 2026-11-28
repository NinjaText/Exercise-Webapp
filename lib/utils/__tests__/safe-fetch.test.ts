import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockLookup } = vi.hoisted(() => ({ mockLookup: vi.fn() }));
vi.mock("node:dns/promises", () => ({ lookup: mockLookup }));

import { assertPublicHttpUrl, isPrivateIp, safeFetchBuffer, UnsafeUrlError } from "../safe-fetch";

beforeEach(() => {
  vi.clearAllMocks();
  mockLookup.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
});

describe("isPrivateIp", () => {
  it.each([
    "127.0.0.1", "127.9.9.9", "10.0.0.1", "172.16.0.1", "172.31.255.255", "192.168.1.1",
    "169.254.169.254", "0.0.0.0", "100.64.0.1", "224.0.0.1", "255.255.255.255", "198.18.0.1",
    "::1", "::", "fc00::1", "fd12::1", "fe80::1", "ff02::1", "::ffff:127.0.0.1", "::ffff:10.0.0.5", "64:ff9b::a00:1",
  ])("flags %s as private", (ip) => {
    expect(isPrivateIp(ip)).toBe(true);
  });

  it.each(["8.8.8.8", "93.184.216.34", "172.32.0.1", "2606:4700::1111", "::ffff:8.8.8.8"])("allows public %s", (ip) => {
    expect(isPrivateIp(ip)).toBe(false);
  });
});

describe("assertPublicHttpUrl", () => {
  it("accepts a public https host after resolving it", async () => {
    const url = await assertPublicHttpUrl("https://example.com/file.pdf");
    expect(url.hostname).toBe("example.com");
    expect(mockLookup).toHaveBeenCalledWith("example.com", { all: true });
  });

  it.each([
    "file:///etc/passwd",
    "ftp://example.com/x",
    "gopher://example.com",
    "not a url",
    "http://localhost/x",
    "http://foo.localhost/x",
    "http://127.0.0.1/latest/meta-data",
    "http://169.254.169.254/latest/meta-data",
    "http://[::1]/x",
    "http://user:pw@example.com/x",
  ])("refuses %s without a DNS lookup", async (raw) => {
    await expect(assertPublicHttpUrl(raw)).rejects.toBeInstanceOf(UnsafeUrlError);
    expect(mockLookup).not.toHaveBeenCalled();
  });

  it("refuses a hostname that resolves to a private address (DNS rebinding)", async () => {
    mockLookup.mockResolvedValue([{ address: "93.184.216.34" }, { address: "10.0.0.8" }]);
    await expect(assertPublicHttpUrl("https://evil.example/x")).rejects.toBeInstanceOf(UnsafeUrlError);
  });

  it("refuses a hostname that does not resolve", async () => {
    mockLookup.mockRejectedValue(new Error("ENOTFOUND"));
    await expect(assertPublicHttpUrl("https://nope.example/x")).rejects.toBeInstanceOf(UnsafeUrlError);
  });
});

describe("safeFetchBuffer", () => {
  function streamOf(...chunks: string[]) {
    const encoder = new TextEncoder();
    return new ReadableStream<Uint8Array>({
      start(controller) {
        for (const c of chunks) controller.enqueue(encoder.encode(c));
        controller.close();
      },
    });
  }

  it("fetches with redirects disabled and returns the body", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response(streamOf("hello ", "world"), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const { buffer } = await safeFetchBuffer("https://example.com/x");
    expect(buffer.toString()).toBe("hello world");
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ redirect: "manual" });
    vi.unstubAllGlobals();
  });

  it("refuses to follow a redirect (it could point at an internal host)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 302, headers: { location: "http://10.0.0.1/" } })));
    await expect(safeFetchBuffer("https://example.com/x")).rejects.toBeInstanceOf(UnsafeUrlError);
    vi.unstubAllGlobals();
  });

  it("caps the body size, by header and while streaming", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(streamOf("x"), { status: 200, headers: { "content-length": "999" } })));
    await expect(safeFetchBuffer("https://example.com/x", { maxBytes: 10 })).rejects.toThrow("too large");

    vi.stubGlobal("fetch", vi.fn(async () => new Response(streamOf("12345", "67890", "1"), { status: 200 })));
    await expect(safeFetchBuffer("https://example.com/x", { maxBytes: 10 })).rejects.toThrow("too large");
    vi.unstubAllGlobals();
  });
});
