# Laban statement of work

**Status:** Draft for review  
**Delivery target:** One complete first release for a household or small company, hosted on a homelab and reachable over Tailscale.

## Demo reference

The [interactive prototype](prototype.html) defines the navigation and interaction patterns for the release. Its local profile, demo invites, browser storage, and on-render scheduling illustrate the workflows. The milestones below define the production behavior.

## Architecture

Use FastAPI and PostgreSQL. Keep the initial PostgreSQL schema in the repository and apply it during installation. FastAPI is the selected backend to speed up implementation in a stack the owner already uses for personal projects. Use shared authentication and authorization, PostgreSQL transactions for board rollover, durable job state for integration retries, and Socket.IO for live updates. Use the same domain operations and permission checks across the React UI, REST API, and MCP server. Serve the React and Tailwind PWA over HTTPS. Package the application and database with Docker Compose.

## Milestones and acceptance criteria

### 1. Shared projects and boards

- Put **Account** at the right end of the site navbar and let users edit their display name and email. Implement accounts, project membership, and owner/member permissions.
- Use a left sidebar with a collapsible section for each project. Pin **Project settings**, **Current board**, **Backlog**, and **Retro** above a divider, with a separate collapsible **Other boards** list below it. Identify the active board in its header and keep historical boards browsable.
- Keep board navigation focused on **Kanban**, **Scrum**, **Calendar**, **Gantt / Timeline**, and **Stats**. Kanban uses columns, Scrum lists sprint cards by status, Calendar shows due dates in a month view, and Gantt / Timeline shows card start and due dates as date ranges. Calendar and Gantt / Timeline appear by default and can be hidden per project. Stats shows total cards, counts by status, completion rate, and overdue cards for the selected board.
- Add team flow metrics to **Stats** using recorded workflow events. Include throughput for the selected period, work in progress, work item age with oldest open items first, median cycle and lead time with sample counts, and carry-in and unfinished counts for scheduled boards. Use the configured workflow start and completion boundaries. Calculate historical boards as of their close and show when timing or carryover history is missing. Treat these as team-level measures for planning and retrospectives. [Kanban Guide for Scrum Teams](https://www.scrum.org/resources/online-kanban-guide-scrum-teams)
- Provide combinable card filters across board views and Backlog. Support search in the title and description, attachment presence, due date before/after/on/none, assignee, tags, status, and recurrence. Support multiple tags per card and allow combining tag filters to require every selected tag. Show the matching count, provide a clear-filters action, and calculate Stats from matching cards. Use absolute date comparisons and treat **Before** and **After** as exclusive.
- Provide discoverable board shortcuts for creating, finding, and navigating cards, moving a card to an adjacent column or the backlog, marking it complete, deleting it, and editing its title, description, comment, tags, assignee, dates, attachment reference, recurrence, or status. Target the focused or hovered card. Support saving and canceling in the editor, avoid intercepting typing, and preserve keyboard focus after a move. Expose the shortcuts in a keyboard-accessible guide and respect permissions and read-only history.
- Keep project appearance, optional views, scheduling, and membership management in **Project settings**. Project owners can invite existing Laban users, revoke pending invitations, and remove project access. Store invitations in PostgreSQL and notify signed-in recipients through Socket.IO. Recipients can accept or decline pending invitations when they return to the app.
- Put column management in **Board settings**. Users can list, create, rename, reorder, and delete columns. Preserve cards on rename and require a destination for cards in a deleted column. Keep at least one column and preserve historical board layouts. Let users designate a completion column for metrics, recurrence, and rollover.
- Support boards, cards, comments, assignees, tags, blockers, related-card links, and attachment metadata for filtering. Provide sortable card movement on desktop and mobile, with a direct move control.
- Apply project themes and background images by default and allow board overrides. Validate uploaded backgrounds and cover them in the backup and restore path.
- Add the Galeed activity log. Show card events under **History** and aggregate them under project **Activity**. Record the actor or automation source, timestamp, affected card or project, and relevant before and after values for status, assignee, due date, and board changes. Record member invitations and removals, automatic rollover and recurrence, and applied sync conflict resolutions as those workflows are implemented. Make activity visible according to project and card permissions.
- Galeed acceptance: Moving or reassigning a card creates a history entry with the actor and change. The project Activity view shows that entry. A rollover entry links a carried-over card to its destination board. An automation change identifies its source, and project access changes are visible to authorized project owners.
- Verify project navigation on desktop and mobile. Switching projects shows the selected project's boards, settings, and members. Calendar and Gantt / Timeline start visible and can be hidden independently. A combined text, assignee, and date filter updates board results and Stats consistently.
- Acceptance: Two members can collaborate on a board. A user outside the project cannot read or change its cards or uploaded backgrounds. A member can move and assign a card from desktop and mobile.

### 2. Board scheduling, backlog refinement, and retrospectives

- Use an explicit automatic rollover switch in Project Settings. With the switch on, require a positive whole-number frequency and a unit of days or months. With the switch off, keep a stable board. Calculate rollover using the project's time zone and start date. Generate the next board from the project's column setup. Carry forward every incomplete card. Give cards their own optional interval in days or months. When a completed card reaches its next recurrence date, create an open occurrence linked to its predecessor. Incomplete recurring cards carry forward once.
- Preserve board history at rollover. Keep carried-forward work linked to the same card identity so existing links and pending offline edits still resolve. Reset completed recurring occurrences to an open status. Repeated jobs and application restarts must preserve the same result.
- Add a scheduling Easter egg. When automatic rollover is enabled and the interval is set to exactly **84 months**, show the note “Jacob would recognize that schedule.” The interval behaves like any other valid schedule. Acceptance: The note appears for 84 months and clears when rollover is disabled or the length or unit changes.
- Provide a ranked backlog shared across the project. Members can edit, reorder, and mark cards ready, then pull them into the current board.
- Open retros from the project sidebar. On scheduled projects, default to the current board's retrospective and offer a picker for past retros. On stable boards, allow retros tied to a custom date range. Keep the prompts for what went well, what got in the way, and what to change. Link scheduled retros to their board context and let users turn improvements into project backlog cards. Include a sprint summary of completed and carried-over work.
- Acceptance: Rollover across a time-zone boundary creates exactly one new board with the expected incomplete work. Verify that recurring cards generate one new occurrence when their own interval elapses. Prior board history and retros stay readable. With rollover off, the board stays stable and a member can create and reopen a date-range retro. With rollover on, the schedule can be saved only after both frequency and unit are set. A member can refine a backlog card, pull it into the current board, and convert a retro improvement into a backlog card.

### 3. Offline PWA and live collaboration

- Cache the app and previously opened boards. Store offline card changes in a durable IndexedDB queue. Submit operations with stable IDs and revision checks so retries avoid duplicate writes. Reconcile missed updates after reconnecting. Authorize every mutation when it reaches the server.
- On conflict, show the syncing user a warning and a Git-style comparison of their changes and the server version. Offer per-field choices where applicable and an explicit resolution for edits against deleted cards. Keep local changes until sync or resolution succeeds.
- Acceptance: A user can create, read, edit, and delete cards offline, restart the installed app, and sync on reconnect. Concurrent changes surface a diff and preserve the user's choice across devices. Sync automatically while the app is open or when it resumes. Background sync can run where browser support permits. [MDN Background Synchronization API](https://developer.mozilla.org/en-US/docs/Web/API/Background_Synchronization_API)

### 4. Due-date reminders, Google Calendar, and repository links

- Let users opt into due-date reminders under **Account** and choose email, push, or both. Keep preferences account-wide and apply them only to cards with a due date assigned to that account. Each assignee receives reminders according to their own preferences. Choose the default reminder lead time during design.
- Recalculate pending reminders when the due date or assignees change. Suppress them when a card is completed, deleted, undated, or the recipient loses access. Check eligibility before sending and deduplicate delivery per recipient and channel across job retries.
- **Reminder acceptance.** On a dated card with multiple assignees, send a reminder to each eligible assignee through their enabled channels. An opted-in user who is unassigned receives nothing. Moving the due date reschedules the pending reminder, and removing an assignee or turning off a channel cancels their pending delivery. Retrying a job does not create a duplicate reminder.

- Map dated cards to events on a dedicated secondary Google Calendar for each enabled board. Publish the card title, due date, and link back to Laban. Update or remove corresponding events as cards change, and grant subscribers reader access. Let generated boards inherit the project's publishing choice. [Google Calendar scopes](https://developers.google.com/workspace/calendar/api/auth) · [Google Calendar sharing](https://developers.google.com/workspace/calendar/api/concepts/sharing)
- Detect GitHub and Bitbucket by host and recognize Gitea URLs on administrator-configured hosts. Classify supported URLs by provider, repository, and object type. Store links on cards and open them in the provider. Build GitHub and Gitea recognition first, followed by Bitbucket.
- Acceptance: Enabling publishing for a board creates one event per dated card. Edits, retries, date removal, and board rollover reconcile the managed events without duplicates. A calendar subscriber can view the event and follow its Laban link over Tailscale. Representative commit, pull-request, and issue links from all three providers are correctly classified.

### 5. REST API and MCP

- Expose authenticated operations to discover projects, boards, and columns, search and read cards, create cards, change status and fields, and manage assignees, tags, relationships, and comments. Provide OpenAPI documentation and revocable credentials limited to the caller's access.
- Acceptance: An n8n workflow and an MCP client can each find a board, create a card, move it, set its description and due date, assign a member, add tags, and comment. Every client gets consistent permission checks, validation, and results that appear in the UI.

### 6. Homelab release

- Ship Docker Compose configuration, initial account setup, integration configuration, and backup and restore instructions. Verify HTTPS access over Tailscale from desktop and installed mobile PWAs.
- Add a site footer with project credits, the GitHub repository link once its destination is set, and a link to the complete project documentation and how-to site. Host the docs alongside the application and verify that the footer link works from the deployed app.
- Acceptance: A clean installation completes setup and all milestone checks. Restore a backup containing database records and background images into a fresh deployment. Verify the restored installation can resume rollover and integration jobs. Test desktop and mobile flows, offline replay and conflict resolution, permission boundaries, and provider integrations before release.

## Defaults to confirm during design

- Schedule start and time zone are configurable per project. Card recurrence is measured from completion. Incomplete cards keep their existing due dates when carried forward.
- Use one dedicated Google calendar per enabled board with app-controlled publishing and read-only sharing for subscribers. Calendar owners retain the permissions on their Google account.
- Interpret Git integration as URL recognition and linking. Provider metadata and activity mirroring would require a scope decision.
