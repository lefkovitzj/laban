FROM docker.io/library/python:3.12-slim AS base
WORKDIR /app

FROM base AS dependencies
COPY --from=ghcr.io/astral-sh/uv:0.12.9 /uv /usr/local/bin/uv
ENV UV_PYTHON_DOWNLOADS=never
COPY pyproject.toml uv.lock ./
RUN uv sync --locked --no-dev --no-cache

FROM base
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 PATH="/app/.venv/bin:$PATH"
COPY --from=dependencies /app/.venv /app/.venv
COPY *.py ./
COPY controllers/ ./controllers/
COPY models/ ./models/
COPY services/ ./services/
COPY views/ ./views/

USER 10001:10001
CMD ["sh", "-c", "python -m database && exec uvicorn main:app --host 0.0.0.0 --port 8000"]
