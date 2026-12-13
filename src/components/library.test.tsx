import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import Library from "./library";
import { api, type DocumentInfo } from "@/lib/api";

vi.mock("@/lib/api", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/api")>(), api: vi.fn() }));
const call = vi.mocked(api);
const document: DocumentInfo = { id: "7e20c27c-2bb1-4aa0-ae07-e2a080477728", name: "sample-policy.pdf", status: "uploaded", pages: 2 };
function Harness() { const [selected, setSelected] = useState<string[]>([]); return <Library selected={selected} onSelect={setSelected} />; }
beforeEach(() => {
  call.mockReset();
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value: function(this: HTMLDialogElement) { this.setAttribute("open", ""); } });
});
afterEach(cleanup);

describe("PDF library workflows", () => {
  it("shows initial loading, followed by an honest empty state without requesting AI features", async () => {
    let resolve!: (items: DocumentInfo[]) => void;
    call.mockReturnValue(new Promise((ready) => { resolve = ready; }));
    render(<Harness />);
    expect(screen.getByText("Opening your library…")).toBeTruthy();
    resolve([]);
    expect(await screen.findByText("Your library starts here.")).toBeTruthy();
    expect(call).toHaveBeenCalledTimes(1); expect(call.mock.calls[0][0]).toBe("documents");
    expect(screen.queryByRole("button", { name: /index|search|ask/i })).toBe(null);
  });
  it("renders actual page counts, original-file links, and controlled selection", async () => {
    call.mockResolvedValue([document]); render(<Harness />);
    expect(await screen.findByText("sample-policy.pdf")).toBeTruthy();
    expect(screen.getByText("2 pages")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open sample-policy.pdf in a new tab" }).getAttribute("href")).toBe(`/api/service/documents/${document.id}`);
    fireEvent.click(screen.getByRole("checkbox", { name: "Select sample-policy.pdf" }));
    expect(screen.getByText("1 selected")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear selection" }));
    expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
  });
  it("keeps a load failure visible and supports retry", async () => {
    call.mockRejectedValueOnce(new Error("Library unavailable.")).mockResolvedValueOnce([]);
    render(<Harness />);
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Library unavailable.");
    expect(screen.queryByText("Your library starts here.")).toBe(null);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Your library starts here.")).toBeTruthy();
  });
  it("uploads one actual multipart file and uses the successful server record", async () => {
    call.mockResolvedValueOnce([]).mockResolvedValueOnce(document);
    render(<Harness />); await screen.findByText("Your library starts here.");
    const file = new File(["%PDF-content"], "sample-policy.pdf", { type: "application/pdf" });
    fireEvent.change(screen.getByLabelText("Choose a PDF"), { target: { files: [file] } });
    fireEvent.click(screen.getByRole("button", { name: "Upload PDF" }));
    expect(await screen.findByText("2 pages")).toBeTruthy();
    expect(call).toHaveBeenCalledTimes(2);
    const [path, init] = call.mock.calls[1]; expect(path).toBe("documents"); expect(init?.method).toBe("POST");
    expect((init?.body as FormData).get("file")).toBe(file);
    expect(screen.getByRole("button", { name: "Upload PDF" }).hasAttribute("disabled")).toBe(true);
  });
  it("blocks invalid client files and shows a server-rejected PDF without adding it", async () => {
    call.mockResolvedValueOnce([]).mockRejectedValueOnce(new Error("Use an unencrypted PDF of 1 to 30 pages."));
    render(<Harness />); await screen.findByText("Your library starts here.");
    fireEvent.change(screen.getByLabelText("Choose a PDF"), { target: { files: [new File(["text"], "notes.txt", { type: "text/plain" })] } });
    expect(screen.getByRole("alert").textContent).toBe("Choose a PDF file.");
    expect(screen.getByRole("button", { name: "Upload PDF" }).hasAttribute("disabled")).toBe(true);
    fireEvent.change(screen.getByLabelText("Choose a PDF"), { target: { files: [new File(["not a PDF"], "fake.pdf", { type: "application/pdf" })] } });
    fireEvent.click(screen.getByRole("button", { name: "Upload PDF" }));
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Use an unencrypted PDF of 1 to 30 pages.");
    expect(screen.queryByText("fake.pdf", { selector: ".document-name" })).toBe(null);
  });
  it("requires explicit deletion confirmation and removes selection after server success", async () => {
    call.mockResolvedValueOnce([document]).mockResolvedValueOnce({ deleted: true });
    render(<Harness />); await screen.findByText(document.name);
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Delete sample-policy.pdf" }));
    expect(screen.getByRole("dialog")).toBeTruthy(); expect(call).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Keep PDF" }));
    expect(screen.queryByRole("dialog")).toBe(null); expect(call).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Delete sample-policy.pdf" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete PDF" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBe(null));
    expect(screen.getByText("0 selected")).toBeTruthy(); expect(screen.getByText("Your library starts here.")).toBeTruthy();
    expect(call.mock.calls[1]).toEqual([`documents/${document.id}`, { method: "DELETE" }]);
  });
  it("keeps the record and confirmation dialog when deletion fails", async () => {
    call.mockResolvedValueOnce([document]).mockRejectedValueOnce(new Error("The saved file could not be removed."));
    render(<Harness />); await screen.findByText(document.name);
    fireEvent.click(screen.getByRole("button", { name: "Delete sample-policy.pdf" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete PDF" }));
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "The saved file could not be removed.");
    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Keep PDF" }));
    expect(screen.getByText(document.name)).toBeTruthy();
  });
});
