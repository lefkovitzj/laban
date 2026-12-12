<a id="readme-top"></a>

<div align="center">
  <h1>Laban</h1>
  <p>A self-hosted weekly planner for individuals, households, and small teams.</p>
  <p>
    <a href="docs/STATEMENT-OF-WORK.md"><strong>Statement of work</strong></a>
    &middot;
    <a href="docs/prototype.html">Interactive prototype source</a>
    &middot;
    <a href="#getting-started">Getting started</a>
  </p>
</div>

<details>
  <summary>Table of contents</summary>
  <ol>
    <li>
      <a href="#about-the-project">About the project</a>
      <ul><li><a href="#built-with">Built with</a></li></ul>
    </li>
    <li>
      <a href="#getting-started">Getting started</a>
      <ul>
        <li><a href="#prerequisites">Prerequisites</a></li>
        <li><a href="#installation">Installation</a></li>
      </ul>
    </li>
    <li>
      <a href="#usage">Usage</a>
      <ul><li><a href="#local-development">Local development</a></li></ul>
    </li>
    <li><a href="#roadmap">Roadmap</a></li>
    <li><a href="#contributing">Contributing</a></li>
    <li><a href="#acknowledgments">Acknowledgments</a></li>
  </ol>
</details>

## About the project

Laban is designed for planning everyday work, software projects, and homelab tasks. Projects organize cards into boards and columns. Boards can stay open indefinitely or roll over on a schedule, carrying unfinished cards forward while preserving the previous board's history.

The current build is an early scaffold with a React landing page, API documentation, and a live PostgreSQL readiness check. Open [`docs/prototype.html`](docs/prototype.html) from a local checkout in your browser to try the planned board views and workflows with sample data.

### Built with

[![React][react-badge]][react]
[![Vite][vite-badge]][vite]
[![Tailwind CSS][tailwind-badge]][tailwind]
[![FastAPI][fastapi-badge]][fastapi]
[![uv][uv-badge]][uv]
[![PostgreSQL 18][postgres-badge]][postgres]
[![Docker Compose][compose-badge]][compose]

Nginx serves the built client and proxies `/api/` to FastAPI on the same origin.

<p align="right"><a href="#readme-top">Back to top</a></p>

## Getting started

### Prerequisites

- Docker with Compose v2 for the full stack. [Docker Compose installation](https://docs.docker.com/compose/install/)
- Node.js 24 with npm and uv for frontend and backend development outside containers. uv uses the Python 3.12 version specified in [`server/.python-version`](server/.python-version). [uv installation](https://docs.astral.sh/uv/getting-started/installation/)

### Installation

1. From the repository root, copy the environment template.

   ```sh
   cp .env.example .env
   ```

2. Set a strong, unique `POSTGRES_PASSWORD` in `.env`. The default database and user are both `laban`. Set `LABAN_PORT` if port `8000` is already in use.
3. Build and start the stack.

   ```sh
   docker compose up --build -d
   docker compose ps
   ```

4. Open [http://127.0.0.1:8000](http://127.0.0.1:8000) on the Docker host. Use the port you set in `.env` if you changed it.

<p align="right"><a href="#readme-top">Back to top</a></p>

## Usage

| Path | What it shows |
| --- | --- |
| `/` | The React landing page and API connection status |
| `/api/docs` | Interactive FastAPI documentation |
| `/api/health` | Whether the API responds |
| `/api/ready` | Whether the API can query PostgreSQL |

The Compose stack publishes the web port on loopback and stores database data in the `postgres_data` volume. `docker compose down` stops the stack and keeps that volume. For tailnet access, configure HTTPS on the Docker host and point Tailscale Serve at the published loopback port. [Tailscale Serve documentation](https://tailscale.com/docs/features/tailscale-serve)

### Local development

Run the API and the Vite development server in separate terminals from the repository root.

```sh
cd server
uv run --locked uvicorn main:app --reload
```

```sh
cd client
npm ci
npm run dev
```

Open the URL printed by Vite. It proxies `/api/` to `127.0.0.1:8000`, so keep that port available for Uvicorn. The API liveness route works on its own. To use the readiness route, point the API at a reachable PostgreSQL instance with `PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER`, and `PGPASSWORD`.

<p align="right"><a href="#readme-top">Back to top</a></p>

## Roadmap

- [x] Scaffold the React client, FastAPI server, and PostgreSQL deployment.
- [ ] Add shared projects, boards, cards, member permissions, and the Galeed activity log.
- [ ] Add board rollover, recurring cards, ranked backlogs, and retrospectives.
- [ ] Build the installable offline PWA with live collaboration and sync conflict resolution.
- [ ] Add due-date reminders, read-only Google Calendar publishing, and GitHub, Gitea, and Bitbucket links.
- [ ] Expose authenticated REST and MCP operations for managing cards and boards.
- [ ] Verify homelab setup, HTTPS access, and backup and restore.

See the [statement of work](docs/STATEMENT-OF-WORK.md) for the full scope and acceptance criteria.

<p align="right"><a href="#readme-top">Back to top</a></p>

## Contributing

Use the [statement of work](docs/STATEMENT-OF-WORK.md) to check the intended behavior and the [interactive prototype](docs/prototype.html) to review the design. When proposing a change, describe the workflow it affects and how you verified it.

<p align="right"><a href="#readme-top">Back to top</a></p>

## Acknowledgments

The README layout is adapted from [Best-README-Template by othneildrew](https://github.com/othneildrew/Best-README-Template).

<p align="right"><a href="#readme-top">Back to top</a></p>

[react]: https://react.dev/
[vite]: https://vite.dev/
[tailwind]: https://tailwindcss.com/
[fastapi]: https://fastapi.tiangolo.com/
[uv]: https://docs.astral.sh/uv/
[postgres]: https://www.postgresql.org/
[compose]: https://docs.docker.com/compose/
[react-badge]: https://img.shields.io/badge/React-20232A?style=for-the-badge&logo=react&logoColor=61DAFB
[vite-badge]: https://img.shields.io/badge/Vite-4226A8?style=for-the-badge&logo=vite&logoColor=white
[tailwind-badge]: https://img.shields.io/badge/Tailwind_CSS-0F172A?style=for-the-badge&logo=tailwindcss&logoColor=38BDF8
[fastapi-badge]: https://img.shields.io/badge/FastAPI-006B60?style=for-the-badge&logo=fastapi&logoColor=white
[uv-badge]: https://img.shields.io/badge/uv-583F8A?style=for-the-badge&logo=uv&logoColor=white
[postgres-badge]: https://img.shields.io/badge/PostgreSQL_18-4169E1?style=for-the-badge&logo=postgresql&logoColor=white
[compose-badge]: https://img.shields.io/badge/Docker_Compose-1261A0?style=for-the-badge&logo=docker&logoColor=white
