FROM python:3.13-slim
COPY --from=ghcr.io/astral-sh/uv:0.12.11 /uv /bin/uv
WORKDIR /agent
COPY pyproject.toml uv.lock ./
RUN uv sync --locked --no-dev
COPY evaluate.py main.py config.py import_tasks.py interview.py executions.py ./
COPY observability/ observability/
COPY model_settings/ model_settings/
COPY resume_agent/ resume_agent/
RUN install -d -m 700 -o 10001 /agent/.secrets
USER 10001
CMD [".venv/bin/uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
