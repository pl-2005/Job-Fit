import psycopg
from fastapi import FastAPI, HTTPException

if __package__:
    from .config import agent_config
    from .import_tasks import router
else:
    from config import agent_config
    from import_tasks import router

app = FastAPI(title="Job-Fit Agent", docs_url=None, redoc_url=None, openapi_url=None)
config = agent_config()
app.include_router(router)


@app.get("/health")
def health() -> dict[str, str]:
    try:
        with psycopg.connect(
            host=config["DB_HOST"], port=config["DB_PORT"],
            dbname=config["AGENT_DB"], user=config["AGENT_USER"],
            password=config["AGENT_PASSWORD"], connect_timeout=3,
        ) as connection:
            connection.execute("SELECT 1")
    except psycopg.Error:
        raise HTTPException(status_code=503, detail="Database unavailable") from None
    return {"status": "UP"}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=int(config["AGENT_PORT"]))
