import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

import Projects from "./Projects.jsx";

const project = { id: 23, name: "Shared work", role: "owner" };
const boardsPath = "/api/projects/23/boards";

function board(id, name, names = []) {
  return {
    id,
    project_id: project.id,
    name,
    theme: null,
    background_image_key: null,
    publish_to_google_calendar: null,
    settings_version: "a".repeat(64),
    columns: names.map((column, index) => ({
      id: index + 1,
      position: index,
      name: column,
      is_workflow_start: column === "Doing",
      is_completion: column === "Done",
    })),
  };
}

afterEach(() => {
  window.history.replaceState(null, "", "/");
  cleanup();
  vi.unstubAllGlobals();
});

test("a project owner can create a board with the default columns", async () => {
  const fetchApi = vi.fn().mockImplementation(async (path, options) => {
    if (path === "/api/projects") return Response.json([project]);
    if (path === boardsPath && options.method === "GET") return Response.json([]);
    const data = JSON.parse(options.body);
    return Response.json(board(31, data.name, data.columns.map((column) => column.name)), { status: 201 });
  });
  vi.stubGlobal("fetch", fetchApi);

  render(<Projects accountId={7} />);
  await screen.findByText("No boards yet.");
  fireEvent.click(screen.getByRole("button", { name: "New board" }));
  const create = within(screen.getByRole("form", { name: "Create board" }));
  fireEvent.change(create.getByLabelText("Board name"), { target: { value: "Weekly work" } });
  fireEvent.click(create.getByRole("button", { name: "Create board" }));

  const opened = await screen.findByRole("region", { name: "Weekly work" });
  expect(location.pathname).toBe("/projects/23/boards/31");
  const columns = within(within(opened).getByRole("list", { name: "Board columns" })).getAllByRole("heading");
  expect(columns.map((column) => column.textContent)).toEqual(["To Do", "Doing", "Done"]);
  expect(fetchApi).toHaveBeenCalledWith(boardsPath, expect.objectContaining({
    method: "POST",
    body: JSON.stringify({
      name: "Weekly work",
      theme: null,
      background_image_key: null,
      publish_to_google_calendar: null,
      columns: [
        { name: "To Do", is_workflow_start: false, is_completion: false },
        { name: "Doing", is_workflow_start: true, is_completion: false },
        { name: "Done", is_workflow_start: false, is_completion: true },
      ],
    }),
  }));
});

test("creates an independent ordered workflow and can switch back to the original board", async () => {
  const fetchApi = vi.fn().mockImplementation(async (path, options) => {
    if (path === "/api/projects") return Response.json([project]);
    if (options.method === "GET") return Response.json([board(31, "Weekly work", ["To Do", "Doing", "Done"])]);
    const data = JSON.parse(options.body);
    return Response.json({
      ...board(32, data.name),
      ...data,
      columns: data.columns.map((column, index) => ({ ...column, id: index + 4, position: index })),
    }, { status: 201 });
  });
  vi.stubGlobal("fetch", fetchApi);

  render(<Projects accountId={7} />);
  await screen.findByRole("region", { name: "Weekly work" });
  fireEvent.click(screen.getByRole("button", { name: "New board" }));
  const create = within(screen.getByRole("form", { name: "Create board" }));
  fireEvent.change(create.getByLabelText("Board name"), { target: { value: "Release" } });
  fireEvent.change(create.getByLabelText("Column 1 name"), { target: { value: "Queue" } });
  fireEvent.click(create.getByRole("button", { name: "Remove column 2" }));
  fireEvent.click(create.getByRole("button", { name: "Add column" }));
  fireEvent.change(create.getByLabelText("Column 3 name"), { target: { value: "Review" } });
  fireEvent.click(create.getByRole("button", { name: "Move column 3 up" }));
  const workflowStart = create.getByLabelText("Workflow start column");
  fireEvent.change(workflowStart, { target: { value: within(workflowStart).getByRole("option", { name: "Review" }).value } });
  fireEvent.click(create.getByRole("button", { name: "Create board" }));

  const release = within(await screen.findByRole("region", { name: "Release" }));
  expect(within(release.getByRole("list", { name: "Board columns" })).getAllByRole("heading").map((column) => column.textContent))
    .toEqual(["Queue", "Review", "Done"]);
  expect(within(release.getByText("Review").closest("li")).getByText("Workflow start")).toBeTruthy();
  expect(within(release.getByText("Done").closest("li")).getByText("Completion")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Weekly work" }));
  expect(within(screen.getByRole("region", { name: "Weekly work" })).getByText("Doing")).toBeTruthy();
});

test("updates a board's settings and ordered columns without changing retained IDs", async () => {
  const savedBoard = board(31, "Weekly work", ["To Do", "Doing", "Done"]);
  const fetchApi = vi.fn().mockImplementation(async (path, options) => {
    if (path === "/api/projects") return Response.json([project]);
    if (path === boardsPath) return Response.json([savedBoard]);
    const data = JSON.parse(options.body);
    return Response.json({
      ...savedBoard,
      ...data,
      columns: data.columns.map((column, position) => ({ ...column, id: column.id ?? 4, position })),
    });
  });
  vi.stubGlobal("fetch", fetchApi);

  render(<Projects accountId={7} />);
  fireEvent.click(await screen.findByRole("button", { name: "Board settings" }));
  const settings = within(screen.getByRole("form", { name: "Board settings" }));
  expect(settings.getByLabelText("Board name").value).toBe("Weekly work");
  fireEvent.change(settings.getByLabelText("Board name"), { target: { value: "Next week" } });
  fireEvent.change(settings.getByLabelText("Board theme"), { target: { value: "slate" } });
  const file = new File(["image"], "workshop.png", { type: "image/png" });
  fireEvent.change(settings.getByLabelText("Background image"), { target: { files: [file] } });
  await settings.findByText("Use project background");
  fireEvent.change(settings.getByLabelText("Google Calendar publishing"), { target: { value: "disabled" } });
  fireEvent.click(settings.getByRole("button", { name: "Remove column 1" }));
  fireEvent.change(settings.getByLabelText("Column 1 name"), { target: { value: "Review" } });
  fireEvent.click(settings.getByRole("button", { name: "Move column 1 down" }));
  fireEvent.click(settings.getByRole("button", { name: "Add column" }));
  fireEvent.change(settings.getByLabelText("Column 3 name"), { target: { value: "Published" } });
  const completion = settings.getByLabelText("Completion column");
  fireEvent.change(completion, { target: {
    value: within(completion).getByRole("option", { name: "Published" }).value,
  } });
  fireEvent.click(settings.getByRole("button", { name: "Save board settings" }));

  const updated = within(await screen.findByRole("region", { name: "Next week" }));
  expect(within(updated.getByRole("list", { name: "Board columns" })).getAllByRole("heading").map((heading) => heading.textContent))
    .toEqual(["Done", "Review", "Published"]);
  expect(within(updated.getByText("Published").closest("li")).getByText("Completion")).toBeTruthy();
  expect(updated.getByRole("heading", { name: "Next week" }).closest("header").dataset.theme).toBe("slate");
  expect(fetchApi).toHaveBeenCalledWith(`${boardsPath}/31/settings`, expect.objectContaining({
    method: "PUT",
    body: JSON.stringify({
      name: "Next week",
      theme: "slate",
      background_image_key: null,
      background_upload: btoa("image"),
      publish_to_google_calendar: false,
      settings_version: savedBoard.settings_version,
      columns: [
        { id: 3, name: "Done", is_workflow_start: false, is_completion: false },
        { id: 2, name: "Review", is_workflow_start: true, is_completion: false },
        { name: "Published", is_workflow_start: false, is_completion: true },
      ],
    }),
  }));

  fireEvent.click(updated.getByRole("button", { name: "Board settings" }));
  expect(screen.getByLabelText("Board theme").value).toBe("slate");
  expect(screen.getByLabelText("Google Calendar publishing").value).toBe("disabled");
});

test("keeps a stale settings draft until the user chooses to reload", async () => {
  let savedBoard = board(31, "Weekly work", ["Queue"]);
  vi.stubGlobal("fetch", vi.fn().mockImplementation(async (path, options) => {
    if (path === "/api/projects") return Response.json([project]);
    if (path === boardsPath) return Response.json([savedBoard]);
    savedBoard = board(31, "Current settings", ["Doing"]);
    return Response.json({ detail: "Board settings changed while you were editing." }, { status: 409 });
  }));

  render(<Projects accountId={7} />);
  fireEvent.click(await screen.findByRole("button", { name: "Board settings" }));
  expect(screen.getByRole("button", { name: "Remove column 1" }).disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("Column 1 name"), { target: { value: "Draft" } });
  fireEvent.click(screen.getByRole("button", { name: "Save board settings" }));

  expect((await screen.findByRole("alert")).textContent).toBe("Board settings changed while you were editing.");
  expect(screen.getByLabelText("Column 1 name").value).toBe("Draft");
  fireEvent.click(screen.getByRole("button", { name: "Discard draft and reload board" }));
  expect(within(await screen.findByRole("region", { name: "Current settings" })).getByText("Doing")).toBeTruthy();
});

test("keeps a board draft when creation fails and only shows boards for the selected project", async () => {
  const otherProject = { id: 24, name: "Studio", role: "member" };
  vi.stubGlobal("fetch", vi.fn().mockImplementation(async (path, options) => {
    if (path === "/api/projects") return Response.json([project, otherProject]);
    if (options.method === "POST") return Response.json({ detail: "Try again." }, { status: 503 });
    const data = path === boardsPath ? [board(31, "Weekly work")] : [board(32, "Studio jobs")];
    return Response.json(data);
  }));

  render(<Projects accountId={7} />);
  fireEvent.click(await screen.findByRole("button", { name: "Shared work" }));
  await screen.findByRole("region", { name: "Weekly work" });
  fireEvent.click(screen.getByRole("button", { name: "New board" }));
  fireEvent.change(screen.getByLabelText("Board name"), { target: { value: "Draft" } });
  fireEvent.click(screen.getByRole("button", { name: "Create board" }));

  expect((await screen.findByRole("alert")).textContent).toBe("Try again.");
  expect(screen.getByLabelText("Board name").value).toBe("Draft");
  fireEvent.click(screen.getByRole("button", { name: "Studio" }));
  await screen.findByRole("region", { name: "Studio jobs" });
  expect(screen.queryByRole("button", { name: "New board" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Board settings" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Weekly work" })).toBeNull();
});

test("collapses project navigation without changing the board in the workspace", async () => {
  const existingBoards = [board(31, "Weekly work", ["Doing"]), board(32, "Archive", ["Done"])];
  vi.stubGlobal("fetch", vi.fn().mockImplementation(async (path) => Response.json(
    path === "/api/projects" ? [project] : existingBoards,
  )));

  render(<Projects accountId={7} />);
  const disclosure = await screen.findByRole("button", { name: "Shared work" });
  const navigation = await screen.findByRole("navigation", { name: "Project boards" });
  fireEvent.click(within(navigation).getByRole("button", { name: "Archive" }));
  expect(screen.getByRole("region", { name: "Archive" })).toBeTruthy();

  fireEvent.click(disclosure);
  expect(disclosure.getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByRole("navigation", { name: "Project boards" })).toBeNull();
  expect(screen.getByRole("region", { name: "Archive" })).toBeTruthy();
  fireEvent.click(disclosure);
  expect(screen.getByRole("button", { name: "Archive" }).getAttribute("aria-current")).toBe("page");
});

test("Scrum groups sprint cards by board status, including empty statuses, and supports direct moves", async () => {
  const weekly = board(31, "Weekly work", ["To Do", "Doing", "Done"]);
  let cards = [
    { id: 7, column_id: 2, position: 0, title: "Review", due_date: "2024-02-29", version: 1,
      assignee_ids: [7], tags: [{ id: 8, title: "Home", color: "#abcdef" }] },
    { id: 8, column_id: 1, position: 0, title: "Plan", version: 1 },
  ];
  vi.stubGlobal("fetch", async (path, options) => {
    if (path === "/api/projects") return Response.json([project]);
    if (path === boardsPath) return Response.json([weekly]);
    if (path.endsWith("/assignees")) return Response.json([{ id: 7, display_name: "Alex" }]);
    if (path.endsWith("/cards")) return Response.json(cards);
    if (options.method === "PUT") {
      cards[0] = { ...cards[0], ...JSON.parse(options.body), position: 0, version: 2 };
      return Response.json(cards[0]);
    }
    return Response.json([]);
  });

  render(<Projects accountId={7} />);
  fireEvent.click(await screen.findByRole("button", { name: "Scrum" }));
  const sprint = within(screen.getByRole("list", { name: "Sprint work" }));
  await sprint.findByText("Review");
  expect(sprint.getAllByRole("heading").map((item) => item.textContent)).toEqual(["To Do · 1", "Doing · 1", "Done · 0"]);
  const row = sprint.getByText("Review").closest("button");
  expect(row.textContent).toContain("Overdue 2024-02-29");
  expect(within(row).getByText("Alex")).toBeTruthy();
  expect(within(row).getByText("Home")).toBeTruthy();
  fireEvent.click(sprint.getByLabelText("Move Review"));
  fireEvent.change(sprint.getByLabelText("Move to"), { target: { value: "3" } });
  const done = await sprint.findByText("Done · 1");
  expect(within(done.closest("li")).getByText("Review")).toBeTruthy();
  expect(sprint.getByText("Doing · 0")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Kanban" }));
  expect(screen.getByText("Review").closest("li").dataset.column).toBe("3");
});
