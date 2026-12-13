"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, validatePDF, type DocumentInfo } from "@/lib/api";

type Props = { selected: string[]; onSelect: (ids: string[]) => void };

function DeleteDialog({ document, busy, error, onClose, onConfirm }: { document: DocumentInfo; busy: boolean; error: string; onClose: () => void; onConfirm: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog className="modal" ref={ref} aria-labelledby="delete-title" onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}>
    <div className="modal-top"><span className="eyebrow">MANAGE YOUR LIBRARY</span><button className="icon-button" aria-label="Close dialog" onClick={onClose} disabled={busy}>×</button></div>
    <h2 id="delete-title">Delete this PDF?</h2><p className="modal-description">This removes the saved file and its library record. This action cannot be undone.</p>
    <p className="document-to-delete"><span aria-hidden="true">PDF</span>{document.name}</p>
    {error && <p className="error-message" role="alert">{error}</p>}
    <div className="modal-actions"><button className="button secondary" onClick={onClose} disabled={busy}>Keep PDF</button><button className="button danger" onClick={onConfirm} disabled={busy}>{busy ? "Deleting…" : "Delete PDF"}</button></div>
  </dialog>;
}

export default function Library({ selected, onSelect }: Props) {
  const [documents, setDocuments] = useState<DocumentInfo[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState<"upload" | "delete" | null>(null);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [deleting, setDeleting] = useState<DocumentInfo | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const actionLock = useRef(false);
  const mounted = useRef(true);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    api<DocumentInfo[]>("documents", { signal: controller.signal }).then((items) => {
      if (!controller.signal.aborted) { setDocuments(items); setLoadError(""); }
    }).catch((cause) => {
      if (!controller.signal.aborted) setLoadError(cause instanceof Error ? cause.message : "Your library could not be loaded.");
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [attempt]);

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (actionLock.current || !file) return;
    const invalid = validatePDF(file);
    if (invalid) { setError(invalid); return; }
    const form = new FormData(); form.set("file", file);
    actionLock.current = true; setBusy("upload"); setError(""); setNotice("");
    try {
      const document = await api<DocumentInfo>("documents", { method: "POST", body: form });
      if (!mounted.current) return;
      setDocuments((current) => [document, ...current.filter((item) => item.id !== document.id)]);
      setFile(null); if (fileInput.current) fileInput.current.value = "";
      setNotice("PDF saved. Your original is ready to open.");
    } catch (cause) {
      if (mounted.current) setError(cause instanceof Error ? cause.message : "Your PDF could not be uploaded. Please try again.");
    } finally { actionLock.current = false; if (mounted.current) setBusy(null); }
  }

  async function deleteDocument() {
    if (actionLock.current || !deleting) return;
    actionLock.current = true; setBusy("delete"); setDeleteError(""); setNotice("");
    try {
      await api(`documents/${deleting.id}`, { method: "DELETE" });
      if (!mounted.current) return;
      setDocuments((current) => current.filter((item) => item.id !== deleting.id));
      onSelect(selected.filter((id) => id !== deleting.id));
      setDeleting(null); setNotice("PDF removed from your library.");
    } catch (cause) {
      if (mounted.current) setDeleteError(cause instanceof Error ? cause.message : "The PDF could not be deleted. Please try again.");
    } finally { actionLock.current = false; if (mounted.current) setBusy(null); }
  }

  return <section className="library-section" aria-labelledby="library-title">
    <div className="section-heading"><div><p className="eyebrow">YOUR PERSONAL COLLECTION</p><h2 id="library-title">The document library<span className="heading-dot">.</span></h2></div><span className="library-count">{loading ? "Loading…" : loadError ? "Unavailable" : `${documents.length} ${documents.length === 1 ? "document" : "documents"}`}</span></div>
    <div className="library-grid">
      <section className="upload-panel" aria-labelledby="upload-title">
        <div className="upload-symbol" aria-hidden="true">↥</div><h3 id="upload-title">Make room for a new idea.</h3><p className="upload-description">Add a PDF to keep the original in your library.</p>
        <form onSubmit={upload} className="upload-form">
          <label htmlFor="pdf-file">Choose a PDF<input ref={fileInput} id="pdf-file" name="file" type="file" accept="application/pdf,.pdf" disabled={!!busy || loading || !!loadError} onChange={(event) => { const next = event.target.files?.[0] ?? null; setFile(next); setError(next ? validatePDF(next) || "" : ""); setNotice(""); }} /></label>
          <p className="file-hint">Up to 5 MiB · 1–30 pages<br />Unencrypted PDF files only.</p>
          {file && !error && <p className="chosen-file"><span aria-hidden="true">✓</span> {file.name}</p>}
          <button className="button upload-button" disabled={!!busy || loading || !!loadError || !file || Boolean(file && validatePDF(file))}>{busy === "upload" ? "Saving your PDF…" : "Upload PDF"}<span aria-hidden="true">↗</span></button>
        </form>
        {error && <p className="error-message" role="alert">{error}</p>}
        <p className="storage-note"><span aria-hidden="true">◇</span> Original files stay in local storage.</p>
      </section>
      <section className="collection-panel" aria-label="Saved PDFs">
        <header className="collection-heading"><h3>Saved PDFs</h3><div className="selection-summary"><span>{selected.length} selected</span>{selected.length > 0 && <button className="text-button" onClick={() => onSelect([])} disabled={!!busy}>Clear selection</button>}</div></header>
        {notice && <p className="notice" role="status">{notice}<button className="icon-button" aria-label="Dismiss notification" onClick={() => setNotice("")}>×</button></p>}
        {loading ? <div className="empty-state" role="status"><span className="loading-orbit" aria-hidden="true" /><h3>Opening your library…</h3><p>Bringing your saved documents into view.</p></div> : loadError ? <div className="empty-state error-state"><span className="empty-symbol" aria-hidden="true">!</span><h3>Your library couldn’t be loaded.</h3><p role="alert">{loadError}</p><button className="button secondary" onClick={() => { setLoading(true); setAttempt((value) => value + 1); }}>Try again</button></div> : documents.length === 0 ? <div className="empty-state"><div className="empty-pages" aria-hidden="true"><span /><span /><span /></div><p className="eyebrow">A FRESH PAGE</p><h3>Your library starts here.</h3><p>Notes, policies, papers, and possibilities.<br />Upload your first PDF to give them a home.</p></div> : <>
          <ul className="document-list">{documents.map((document) => <li key={document.id} className={`document-row${selected.includes(document.id) ? " is-selected" : ""}`}>
            <label className="document-select"><input type="checkbox" checked={selected.includes(document.id)} disabled={!!busy} onChange={(event) => onSelect(event.target.checked ? [...selected, document.id] : selected.filter((id) => id !== document.id))} aria-label={`Select ${document.name}`} /><span className="pdf-icon" aria-hidden="true">PDF</span><span className="document-info"><span className="document-name">{document.name}</span><span className="document-meta"><span className="document-status">{document.status === "uploaded" ? "Uploaded" : document.status}</span><span aria-hidden="true">·</span><span>{document.pages > 0 ? `${document.pages} ${document.pages === 1 ? "page" : "pages"}` : "Original PDF"}</span></span></span></label>
            <div className="document-actions"><a className="open-link" href={`/api/service/documents/${document.id}`} target="_blank" rel="noreferrer" aria-label={`Open ${document.name} in a new tab`}>Open PDF<span aria-hidden="true">↗</span></a><button className="icon-button delete-button" aria-label={`Delete ${document.name}`} title="Delete PDF" disabled={!!busy} onClick={() => { setDeleteError(""); setDeleting(document); }}><svg width="17" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M3.5 5.5h13M7.5 5.5V3h5v2.5M5 5.5l.8 12h8.4l.8-12M8.2 8.2v6M11.8 8.2v6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" /></svg></button></div>
          </li>)}</ul>
          <p className="collection-footnote">Select documents to keep track of what you’re reviewing. Open any original in a new tab.</p>
        </>}
      </section>
    </div>
    {deleting && <DeleteDialog document={deleting} busy={busy === "delete"} error={deleteError} onClose={() => { if (!busy) setDeleting(null); }} onConfirm={() => void deleteDocument()} />}
  </section>;
}
