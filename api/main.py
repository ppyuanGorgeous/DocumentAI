from fastapi import FastAPI

from .documents import router

app = FastAPI(title="Document AI Course")
app.include_router(router)


@app.get("/health")
def health():
    return {"status": "ok"}
