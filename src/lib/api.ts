export type DocumentInfo = { id: string; name: string; status: string; pages: number };
export const MAX_PDF_BYTES = 5 * 1024 * 1024;

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`/api/service/${path}`, { ...init, cache: "no-store" });
  let result: unknown;
  try { result = await response.json(); }
  catch { throw new Error(response.ok ? "The document service returned an invalid response." : "The document service could not finish this request. Please try again."); }
  if (!response.ok) {
    const detail = result && typeof result === "object" && "detail" in result ? result.detail : undefined;
    throw new Error(typeof detail === "string" ? detail : "The document could not be processed. Check the file and try again.");
  }
  return result as T;
}

export function validatePDF(file: File): string | null {
  if (!file.size) return "Choose a PDF that is not empty.";
  if (file.size > MAX_PDF_BYTES) return "Choose a PDF up to 5 MiB.";
  if (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) return "Choose a PDF file.";
  return null;
}
