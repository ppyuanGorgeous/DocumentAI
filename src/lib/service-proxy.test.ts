// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forwardService } from "./service-proxy";

const origin = "http://127.0.0.1:3001";
const id = "7e20c27c-2bb1-4aa0-ae07-e2a080477728";
const service = { url: "http://service:8000", headers: { Authorization: "Bearer internal-test-token", "x-documentai-owner": `session:${id}` } };
const connect = vi.fn(async () => service);
beforeEach(() => { vi.stubEnv("APP_ORIGIN", origin); connect.mockClear(); });
afterEach(() => vi.unstubAllEnvs());

describe("document service proxy", () => {
  it("allows only the current document operations and never forwards future or arbitrary paths", async () => {
    const fetcher = vi.fn<typeof fetch>();
    for (const path of [[], ["search"], ["documents", id, "index"], ["documents", ".."], ["health"], ["https:", "example.com"]]) {
      const response = await forwardService(new Request(origin), path, { connect, fetch: fetcher });
      expect(response.status).toBe(404);
    }
    expect((await forwardService(new Request(origin, { method: "DELETE", headers: { Origin: origin } }), ["documents"], { connect, fetch: fetcher })).status).toBe(405);
    expect(fetcher).not.toHaveBeenCalled(); expect(connect).not.toHaveBeenCalled();
  });
  it("rejects cross-origin mutations before a service credential is used", async () => {
    const fetcher = vi.fn<typeof fetch>();
    const response = await forwardService(new Request(origin, { method: "POST", headers: { Origin: "https://attacker.example" }, body: "file" }), ["documents"], { connect, fetch: fetcher });
    expect(response.status).toBe(403); expect(connect).not.toHaveBeenCalled(); expect(fetcher).not.toHaveBeenCalled();
  });
  it("forwards actual multipart bytes and replaces all browser-supplied identities", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ id }, { status: 201 }));
    const body = new FormData(); body.set("file", new File(["%PDF-fixture"], "policy.pdf", { type: "application/pdf" }));
    const request = new Request(origin, { method: "POST", headers: { Origin: origin, Authorization: "Bearer attacker", "x-documentai-owner": "session:attacker", Cookie: "private-browser-cookie" }, body });
    const response = await forwardService(request, ["documents"], { connect, fetch: fetcher });
    expect(response.status).toBe(201);
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe("http://service:8000/documents");
    const headers = new Headers(init?.headers);
    expect(headers.get("authorization")).toBe(service.headers.Authorization);
    expect(headers.get("x-documentai-owner")).toBe(service.headers["x-documentai-owner"]);
    expect(headers.has("cookie")).toBe(false);
    expect(headers.get("content-type")).toMatch(/^multipart\/form-data; boundary=/);
    expect(Buffer.from(init?.body as Uint8Array).toString()).toContain("%PDF-fixture");
  });
  it("enforces the proxy limit even without a content-length header", async () => {
    const fetcher = vi.fn<typeof fetch>();
    const response = await forwardService(new Request(origin, { method: "POST", headers: { Origin: origin }, body: new Uint8Array(6 * 1024 * 1024 + 1) }), ["documents"], { connect, fetch: fetcher });
    expect(response.status).toBe(413); expect(fetcher).not.toHaveBeenCalled(); expect(connect).not.toHaveBeenCalled();
  });
  it("preserves private PDF byte-range responses and ownership errors", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response("%PDF", { status: 206, headers: { "Content-Type": "application/pdf", "Content-Range": "bytes 0-3/50", "Accept-Ranges": "bytes", "Content-Disposition": "inline; filename=policy.pdf" } }));
    const response = await forwardService(new Request(origin, { headers: { Range: "bytes=0-3" } }), ["documents", id], { connect, fetch: fetcher });
    expect(response.status).toBe(206); expect(await response.text()).toBe("%PDF");
    expect(new Headers(fetcher.mock.calls[0][1]?.headers).get("range")).toBe("bytes=0-3");
    expect(response.headers.get("content-range")).toBe("bytes 0-3/50");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("content-security-policy")).toBe("sandbox");
    fetcher.mockResolvedValue(Response.json({ detail: "Document not found." }, { status: 404 }));
    expect((await forwardService(new Request(origin), ["documents", id], { connect, fetch: fetcher })).status).toBe(404);
  });
  it("turns connection failure into an explicit error without leaking credentials", async () => {
    const fetcher = vi.fn<typeof fetch>().mockRejectedValue(new Error("sensitive infrastructure diagnostic"));
    const response = await forwardService(new Request(origin), ["documents"], { connect, fetch: fetcher });
    expect(response.status).toBe(503); const body = await response.text();
    expect(body).not.toContain("sensitive"); expect(body).not.toContain(service.headers.Authorization);
  });
});
