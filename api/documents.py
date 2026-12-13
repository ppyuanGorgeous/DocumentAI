"""Authenticated private API for the updated PDF-library lesson."""

import io
import re
import secrets

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse
from pypdf import PdfReader

from . import storage
from .config import TOKEN

router = APIRouter()
MAX_PDF_BYTES = 5 * 1024 * 1024
OWNER_PATTERN = re.compile(
    r"session:[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}"
)


def principal(request: Request) -> str:
    supplied = request.headers.get("authorization", "")
    if len(TOKEN) < 32 or not secrets.compare_digest(
        supplied.encode(), ("Bearer " + TOKEN).encode()
    ):
        raise HTTPException(401, "Invalid service credential.")
    owner = request.headers.get("x-documentai-owner", "")
    if not OWNER_PATTERN.fullmatch(owner):
        raise HTTPException(401, "Invalid workspace identity.")
    return owner


@router.get("/documents")
def documents(owner: str = Depends(principal)):
    return storage.list_documents(owner)


@router.post("/documents", status_code=201)
async def upload(file: UploadFile = File(...), owner: str = Depends(principal)):
    try:
        content = await file.read(MAX_PDF_BYTES + 1)
    finally:
        await file.close()
    if len(content) > MAX_PDF_BYTES:
        raise HTTPException(413, "Use a PDF no larger than 5 MiB.")
    if not content.startswith(b"%PDF-"):
        raise HTTPException(400, "Upload a PDF file.")
    try:
        pdf = PdfReader(io.BytesIO(content))
        if pdf.is_encrypted:
            raise ValueError("Encrypted PDF")
        pages = len(pdf.pages)
        if not 1 <= pages <= 30:
            raise ValueError("Unsupported page count")
    except Exception as error:
        raise HTTPException(400, "Use an unencrypted PDF of 1 to 30 pages.") from error
    return storage.save(owner, file.filename or "document.pdf", content, pages)


@router.get("/documents/{document_id}")
def open_pdf(document_id: str, owner: str = Depends(principal)):
    record = storage.owned(owner, document_id)
    return FileResponse(
        storage.path_for(owner, document_id),
        media_type="application/pdf",
        filename=record["name"],
        content_disposition_type="inline",
        headers={
            "Content-Security-Policy": "sandbox",
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.delete("/documents/{document_id}")
def delete_pdf(document_id: str, owner: str = Depends(principal)):
    storage.remove(owner, document_id)
    return {"deleted": True}
