# Local development

Run PostgreSQL in Docker and start the FastAPI and React development servers on your machine. Python changes restart the API automatically, and Vite updates the browser as you edit the frontend.

## First-time setup

Install Docker with Compose v2, Node.js 24 with npm, and uv. The API uses Python 3.12 as specified in [`server/.python-version`](server/.python-version).

From the repository root, create `.env` if you don't already have one and install the frontend dependencies.

~~~sh
[ -f .env ] || cp .env.example .env
npm --prefix client ci
~~~

In `.env`, set `POSTGRES_PASSWORD` and `DEV_MODE=true`. The default database name and user are both `laban`.

## Start the services

1. From the repository root, start PostgreSQL and wait for it to be ready. If the full Compose stack is already running, first run `docker compose stop client server` to free the API port.

   ~~~sh
   docker compose up -d db
   ~~~

2. In a terminal at the repository root, start FastAPI.

   ~~~sh
   uv run --env-file .env server/main.py
   ~~~

   The `--env-file` option loads `DEV_MODE` before Python starts. The app connects to PostgreSQL on port `5432`, creates missing tables from the SQLAlchemy models, and listens on `http://127.0.0.1:8000` with reload enabled.

3. In another terminal at the repository root, start Vite.

   ~~~sh
   npm --prefix client run dev
   ~~~

   Open the URL Vite prints, usually `http://localhost:5173`. Vite proxies `/api/` requests to FastAPI. If the frontend can't reach the API, check `http://127.0.0.1:8000/api/ready` to verify that FastAPI can reach PostgreSQL.

Press Ctrl+C in each development terminal to stop the API and Vite. Run `docker compose stop db` from the repository root when you're done with PostgreSQL. This keeps the database volume.

## Run checks

Run these checks from the repository root.

~~~sh
uv run --directory server python -m pytest
uv run --directory server ruff check .
npm --prefix client test
npm --prefix client run build
~~~
