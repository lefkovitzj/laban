# Laban agent context

## Purpose

Laban is a self-hosted task tracker for individuals, households, and small companies. It supports weekly planning for everyday tasks, productivity, and quality of life, alongside software development, homelabbing, and side projects. The name is a tongue-in-cheek reference to the biblical Laban assigning hard labor to Jacob. Treat the reference as optional design inspiration.

## Owner requirements

- Target a complete first release. Use internal milestones to sequence development. Design the domain model with weekly history, recurring work, collaboration, and sync in mind from the start.
- Organize work as projects → boards → columns → cards. Support tags, blockers, related cards, assignees, comments, descriptions, due dates, and project and board themes and background images.
- Each project has one ranked backlog list. A card belongs to a board column or the project backlog. Members can mark backlog cards ready and move them between the list and project boards. Tags are shared across the project.
- Let each project configure board frequency in days or months. At rollover, create the next board and carry over incomplete cards. With frequency unset, keep a stable board. Give each card an optional day- or month-based frequency for creating another occurrence after completion. Support sprint retrospectives and backlog refinement.
- Only project owners can create boards or change board settings. Members can view boards and collaborate on cards.
- Project owners can toggle Kanban, Scrum, Calendar, Timeline, and Stats across all boards in a project. All five start enabled. Kanban or Scrum must remain enabled, and both may be enabled.
- Support multiple users at household or small-company scale. Provide desktop browser access, including macOS, and an installable mobile PWA.
- Support offline card create, read, update, and delete on previously loaded boards. Sync automatically after reconnection. Show the syncing user a warning and a Git-style comparison of their changes and the server version when input is needed. Propagate online changes across devices.
- Publish cards to Google Calendar per board as a one-way, read-only view for calendar subscribers.
- Recognize and link pasted commit, pull-request, and issue URLs from GitHub, self-hosted Gitea, and Bitbucket. Implement GitHub and Gitea first and include Bitbucket in the first release.
- Provide a broad REST API for tools such as n8n and an MCP server. Both should support operations such as creating cards, moving them between statuses, and changing assignees, tags, comments, descriptions, and due dates.
- Run on the owner's homelab using Docker and PostgreSQL, with access over Tailscale. Use React and Tailwind CSS for the frontend and Socket.IO for live updates.

## Planning decisions

The draft statement of work selects FastAPI and describes proposed defaults for sprint history, backlog refinement, retrospectives, and calendar mapping. Use it for implementation scope and acceptance criteria. Update this context when product decisions change.

[Statement of work](STATEMENT-OF-WORK.md)
