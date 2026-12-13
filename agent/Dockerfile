FROM python:3.13-slim
COPY --from=ghcr.io/astral-sh/uv:0.12.11 /uv /bin/uv
WORKDIR /agent
COPY pyproject.toml uv.lock ./
RUN uv sync --locked --no-dev
COPY main.py config.py import_tasks.py ./
USER 10001
CMD [".venv/bin/uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
