// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, MAX_PDF_BYTES, validatePDF } from "./api";
afterEach(() => vi.unstubAllGlobals());

describe("document client contract", () => {
  it("uses the same-origin document API and returns server data", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json([{ id: "one", pages: 2 }]));
    vi.stubGlobal("fetch", fetcher);
    expect(await api("documents")).toEqual([{ id: "one", pages: 2 }]);
    expect(fetcher).toHaveBeenCalledWith("/api/service/documents", expect.objectContaining({ cache: "no-store" }));
  });
  it("does not disguise server failure as an empty library", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ detail: "Library unavailable." }, { status: 503 })));
    await expect(api("documents")).rejects.toThrow("Library unavailable.");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("<html>proxy error</html>", { status: 502 })));
    await expect(api("documents")).rejects.toThrow("could not finish");
  });
  it("checks empty, oversized, and non-PDF files before upload", () => {
    expect(validatePDF(new File([], "empty.pdf"))).toContain("empty");
    expect(validatePDF(new File([new Uint8Array(MAX_PDF_BYTES + 1)], "big.pdf"))).toContain("5 MiB");
    expect(validatePDF(new File(["text"], "notes.txt", { type: "text/plain" }))).toBe("Choose a PDF file.");
    expect(validatePDF(new File(["%PDF-content"], "policy.PDF"))).toBe(null);
  });
});
