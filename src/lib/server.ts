import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

const COOKIE_NAME = "documentai_course";
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

export type ServiceConnection = {
  url: string;
  headers: { Authorization: string; "x-documentai-owner": string };
};

export async function connection(): Promise<ServiceConnection> {
  const secret = process.env.AUTH_SECRET || "";
  const token = process.env.AGENT_SERVICE_TOKEN || "";
  if (secret.length < 32 || token.length < 32) throw new Error("Server configuration is incomplete.");
  const jar = await cookies();
  const raw = jar.get(COOKIE_NAME)?.value || "";
  const parts = raw.split(".");
  const [id = "", signature = ""] = parts;
  const sign = (value: string) => createHmac("sha256", secret).update(value).digest("hex");
  const expected = Buffer.from(sign(id));
  const supplied = Buffer.from(signature);
  const valid = parts.length === 2 && UUID.test(id) && expected.length === supplied.length && timingSafeEqual(expected, supplied);
  const owner = valid ? id : randomUUID();
  if (!valid) {
    jar.set(COOKIE_NAME, `${owner}.${sign(owner)}`, {
      httpOnly: true,
      sameSite: "lax",
      secure: (process.env.APP_ORIGIN || "").startsWith("https:"),
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });
  }
  return {
    url: process.env.AGENT_SERVICE_URL || "http://127.0.0.1:8000",
    headers: { Authorization: `Bearer ${token}`, "x-documentai-owner": `session:${owner}` },
  };
}

export function isAllowedOrigin(request: Request): boolean {
  if (request.method === "GET" || request.method === "HEAD") return true;
  try {
    const allowed = new URL(process.env.APP_ORIGIN || "http://127.0.0.1:3001");
    if (!["http:", "https:"].includes(allowed.protocol)) return false;
    return request.headers.get("origin") === allowed.origin;
  } catch { return false; }
}
