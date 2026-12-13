import { connection, isAllowedOrigin, type ServiceConnection } from "@/lib/server";

const MAX_BODY = 6 * 1024 * 1024;
const DOCUMENT = /^documents\/[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
type Dependencies = { connect?: () => Promise<ServiceConnection>; fetch?: typeof fetch };

function error(status: number, detail: string) {
  return Response.json({ detail }, { status, headers: { "Cache-Control": "private, no-store" } });
}

async function readBody(request: Request) {
  if (Number(request.headers.get("content-length")) > MAX_BODY) return null;
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY) { await reader.cancel(); return null; }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const body = new Uint8Array(size);
  let offset = 0;
  chunks.forEach((chunk) => { body.set(chunk, offset); offset += chunk.byteLength; });
  return body;
}

export async function forwardService(request: Request, segments: string[], dependencies: Dependencies = {}) {
  const resource = segments.join("/");
  const collection = resource === "documents";
  if (!collection && !DOCUMENT.test(resource)) return error(404, "This operation is not available.");
  const methods = collection ? ["GET", "POST"] : ["GET", "HEAD", "DELETE"];
  if (!methods.includes(request.method)) return new Response(null, { status: 405, headers: { Allow: methods.join(", ") } });
  if (!isAllowedOrigin(request)) return error(403, "Open this app from its configured address and try again.");
  try {
    const body = request.method === "POST" ? await readBody(request) : undefined;
    if (body === null) return error(413, "Request too large. Use a PDF up to 5 MiB.");
    const service = await (dependencies.connect ?? connection)();
    const headers = new Headers(service.headers);
    for (const name of ["content-type", "range", "if-range"]) {
      const value = request.headers.get(name);
      if (value) headers.set(name, value);
    }
    const response = await (dependencies.fetch ?? fetch)(`${service.url.replace(/\/$/, "")}/${resource}`, {
      method: request.method,
      headers,
      body,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(30_000)]),
    });
    const outgoing = new Headers({
      "Content-Type": response.headers.get("content-type") || "application/json",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox",
    });
    for (const name of ["content-disposition", "content-range", "accept-ranges", "content-length"]) {
      const value = response.headers.get(name);
      if (value) outgoing.set(name, value);
    }
    return new Response(request.method === "HEAD" ? null : response.body, { status: response.status, headers: outgoing });
  } catch {
    return error(503, "The document service is unavailable. Check that the local services are running, then try again.");
  }
}
