import psycopg
from fastapi import FastAPI, HTTPException

app = FastAPI(title="Job-Fit Agent", docs_url=None, redoc_url=None, openapi_url=None)


@app.get("/health")
def health() -> dict[str, str]:
    try:
        with psycopg.connect(connect_timeout=3) as connection:
            connection.execute("SELECT 1")
    except psycopg.Error:
        raise HTTPException(status_code=503, detail="Database unavailable") from None
    return {"status": "UP"}
