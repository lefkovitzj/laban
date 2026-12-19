import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import Projects from "./Projects.jsx";

const projectPath = "/projects/24";
const boardPath = projectPath + "/boards/32";
const cardPath = boardPath + "/cards/8";

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  history.replaceState(null, "", "/");
  delete HTMLDialogElement.prototype.showModal;
  delete HTMLDialogElement.prototype.close;
});

function mount(path, role = "member", enabled_views) {
  history.replaceState(null, "", path);
  const projects = [{ id: 23, name: "Home" }, { id: 24, name: "Work", role, enabled_views }];
  const columns = [{ id: 1, name: "Doing" }];
  const boards = [{ id: 31, project_id: 24, name: "First", columns },
    { id: 32, project_id: 24, name: "Release", columns }];
  const cards = [{ id: 8, title: "Review", description: "See #9", column_id: 1, position: 0, version: 1 },
    { id: 9, title: "Draft", column_id: 1, position: 1, version: 1 }];
  const fetchApi = vi.fn(async (url, options) => {
    if (url === "/api/projects") return Response.json(projects);
    if (url === "/api/projects/24/boards") return Response.json(boards);
    if (url === "/api" + boardPath + "/cards") return Response.json(cards);
    if (url === "/api" + cardPath && options.method === "PUT") {
      Object.assign(cards[0], JSON.parse(options.body));
      return Response.json(cards[0]);
    }
    return Response.json([]);
  });
  vi.stubGlobal("fetch", fetchApi);
  render(<Projects accountId={7} />);
  return fetchApi;
}

test("project, board, view and card selections update the URL including linked cards", async () => {
  mount("/");
  fireEvent.click(await screen.findByRole("button", { name: "Work" }));
  expect(location.pathname).toBe(projectPath);
  fireEvent.click(await screen.findByRole("button", { name: "Release" }));
  expect(location.pathname).toBe(boardPath);
  fireEvent.click(screen.getByText("Scrum"));
  expect(location.search).toBe("?view=scrum");
  fireEvent.click(await screen.findByText("Review"));
  expect(location.pathname + location.search).toBe(cardPath + "?view=scrum");
  fireEvent.click(screen.getByRole("button", { name: "Open #9 Draft" }));
  expect(location.pathname).toBe(boardPath + "/cards/9");
  fireEvent.click(screen.getByText("Cancel"));
  expect(location.pathname + location.search).toBe(boardPath + "?view=scrum");
  fireEvent.click(screen.getByText("Kanban"));
  expect(location.search).toBe("");
});

test.each([["", "Kanban"], ["?view=invalid", "Kanban"], ["?view=calendar", "Calendar"],
  ["?view=timeline", "Timeline"], ["?view=scrum", "Scrum"], ["?view=stats", "Stats"]])("direct card link %s restores the correct workspace", async (query, view) => {
  mount(cardPath + query);
  await screen.findByRole("dialog", { name: "Edit card" });
  expect(screen.getByLabelText("Title").value).toBe("Review");
  expect(screen.getByRole("heading", { name: "Release" })).toBeTruthy();
  expect(screen.getByRole("button", { name: view }).getAttribute("aria-current")).toBe("page");
  fireEvent.click(screen.getByText("Cancel"));
  expect(location.pathname).toBe(boardPath);
  expect(screen.queryByRole("dialog")).toBeNull();
});

test.each([["/projects/99", "Project"], [projectPath + "/boards/99", "Board"],
  [boardPath + "/cards/99", "Card"]])("unavailable link %s never opens an unrelated card", async (path, resource) => {
  mount(path);
  expect((await screen.findByRole("alert")).textContent).toContain(resource + " unavailable");
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("Back autosaves and Forward reopens the saved card", async () => {
  mount(boardPath);
  fireEvent.click(await screen.findByText("Review"));
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Revised" } });
  history.back();
  await screen.findByText("Revised");
  expect(location.pathname).toBe(boardPath);
  expect(screen.queryByRole("dialog")).toBeNull();
  history.forward();
  await screen.findByRole("dialog");
  expect(screen.getByLabelText("Title").value).toBe("Revised");
});

test("failed Back autosave restores the card URL and preserves the draft", async () => {
  const fetchApi = mount(boardPath);
  fireEvent.click(await screen.findByText("Review"));
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Revised" } });
  fetchApi.mockRejectedValueOnce(new Error("Offline"));
  history.back();
  await screen.findByText("Offline");
  await waitFor(() => expect(location.pathname).toBe(cardPath));
  expect(screen.getByLabelText("Title").value).toBe("Revised");
});

test("an owner can open board settings directly and cancel to the same board", async () => {
  mount(boardPath + "/settings", "owner");
  expect((await screen.findByLabelText("Board name")).value).toBe("Release");
  fireEvent.click(screen.getByText("Cancel"));
  expect(location.pathname).toBe(boardPath);
  expect(screen.getByText("Kanban").getAttribute("aria-current")).toBe("page");
});

test("board settings preserve the selected view through Back, Forward and Cancel", async () => {
  mount(boardPath + "?view=scrum", "owner");
  fireEvent.click(await screen.findByRole("button", { name: "Board settings" }));
  expect(location.pathname + location.search).toBe(boardPath + "/settings?view=scrum");
  history.back();
  await screen.findByText("Review");
  expect(location.pathname + location.search).toBe(boardPath + "?view=scrum");
  history.forward();
  await screen.findByLabelText("Board name");
  fireEvent.click(screen.getByText("Cancel"));
  expect(location.pathname + location.search).toBe(boardPath + "?view=scrum");
  expect(screen.getByText("Scrum").getAttribute("aria-current")).toBe("page");
});

test("a member following a settings link lands on the requested board without controls", async () => {
  mount(boardPath + "/settings");
  await screen.findByText("Review");
  expect(location.pathname).toBe(boardPath);
  expect(screen.queryByText("Board settings")).toBeNull();
  expect(screen.queryByLabelText("Board name")).toBeNull();
});

test("hidden view links preserve the requested card and switch to an enabled view", async () => {
  mount(cardPath + "?view=calendar", "member", ["scrum", "stats"]);
  await screen.findByRole("dialog", { name: "Edit card" });
  expect(screen.getByLabelText("Title").value).toBe("Review");
  expect(location.pathname + location.search).toBe(cardPath + "?view=scrum");
  expect(screen.queryByRole("button", { name: "Calendar" })).toBeNull();
  fireEvent.click(screen.getByText("Cancel"));
  expect(location.pathname + location.search).toBe(boardPath + "?view=scrum");
});
