"""组装 FastAPI 内部服务，注册 Agent 执行、模型设置和健康检查路由。"""

import psycopg
from fastapi import FastAPI, HTTPException

if __package__:
    from .observability import lifespan
    from .config import agent_config
    from .executions import router
    from .model_settings import api as settings
else:
    from observability import lifespan
    from config import agent_config
    from executions import router
    from model_settings import api as settings

app = FastAPI(lifespan=lifespan, title="Job-Fit Agent", docs_url=None, redoc_url=None, openapi_url=None)
config = agent_config()
app.include_router(router)
app.include_router(settings.router)
app.add_exception_handler(settings.SettingsError, settings.settings_error)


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
