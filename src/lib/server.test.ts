// @vitest-environment node
import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { connection, isAllowedOrigin } from "./server";

const jar = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => jar }));
const secret = "test-only-cookie-signing-value-at-least-32-bytes";
const token = "test-only-internal-service-value-at-least-32-bytes";
const id = "7e20c27c-2bb1-4aa0-ae07-e2a080477728";

beforeEach(() => {
  vi.stubEnv("AUTH_SECRET", secret); vi.stubEnv("AGENT_SERVICE_TOKEN", token);
  vi.stubEnv("APP_ORIGIN", "http://127.0.0.1:3001");
  jar.get.mockReset(); jar.set.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

describe("signed anonymous workspaces", () => {
  it("creates an opaque signed HttpOnly cookie and keeps internal credentials on the server", async () => {
    const result = await connection();
    const [name, value, options] = jar.set.mock.calls[0];
    expect(name).toBe("documentai_course");
    const [owner, signature] = value.split(".");
    expect(signature).toBe(createHmac("sha256", secret).update(owner).digest("hex"));
    expect(options).toMatchObject({ httpOnly: true, sameSite: "lax", secure: false, path: "/", maxAge: 604800 });
    expect(value).not.toContain(token);
    expect(result.headers).toEqual({ Authorization: `Bearer ${token}`, "x-documentai-owner": `session:${owner}` });
  });
  it("reuses only correctly signed workspace identities", async () => {
    const signature = createHmac("sha256", secret).update(id).digest("hex");
    jar.get.mockReturnValue({ value: `${id}.${signature}` });
    expect((await connection()).headers["x-documentai-owner"]).toBe(`session:${id}`);
    expect(jar.set).not.toHaveBeenCalled();
    jar.get.mockReturnValue({ value: `${id}.${signature}.extra` });
    expect((await connection()).headers["x-documentai-owner"]).not.toBe(`session:${id}`);
    expect(jar.set).toHaveBeenCalledTimes(1);
  });
  it("replaces forged signatures and refuses weak configuration", async () => {
    jar.get.mockReturnValue({ value: `${id}.forged` });
    expect((await connection()).headers["x-documentai-owner"]).not.toBe(`session:${id}`);
    vi.stubEnv("AUTH_SECRET", "short");
    await expect(connection()).rejects.toThrow("configuration");
  });
  it("protects mutations with the configured origin", () => {
    expect(isAllowedOrigin(new Request("http://127.0.0.1:3001/api/service/documents"))).toBe(true);
    expect(isAllowedOrigin(new Request("http://127.0.0.1:3001/api/service/documents", { method: "POST", headers: { Origin: "http://127.0.0.1:3001" } }))).toBe(true);
    expect(isAllowedOrigin(new Request("http://127.0.0.1:3001/api/service/documents", { method: "POST", headers: { Origin: "https://another.example" } }))).toBe(false);
    expect(isAllowedOrigin(new Request("http://127.0.0.1:3001/api/service/documents", { method: "DELETE" }))).toBe(false);
  });
  it("normalizes a configured trailing slash and fails closed for invalid origins", () => {
    const request = new Request("http://127.0.0.1:3001/api/service/documents", { method: "POST", headers: { Origin: "http://127.0.0.1:3001" } });
    vi.stubEnv("APP_ORIGIN", "http://127.0.0.1:3001/");
    expect(isAllowedOrigin(request)).toBe(true);
    expect(isAllowedOrigin(new Request(request, { headers: { Origin: "https://another.example" } }))).toBe(false);
    vi.stubEnv("APP_ORIGIN", "not-an-origin");
    expect(isAllowedOrigin(request)).toBe(false);
    vi.stubEnv("APP_ORIGIN", "file:///tmp");
    expect(isAllowedOrigin(request)).toBe(false);
  });
});
