import { forwardService } from "@/lib/service-proxy";

export const runtime = "nodejs";

async function handle(request: Request, context: { params: Promise<{ path?: string[] }> }) {
  return forwardService(request, (await context.params).path ?? []);
}

export const GET = handle;
export const HEAD = handle;
export const POST = handle;
export const DELETE = handle;
