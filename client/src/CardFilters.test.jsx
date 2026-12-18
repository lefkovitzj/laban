import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

import { emptyFilters, filterCards } from "./CardFilters.jsx";
import Projects from "./Projects.jsx";

const board = {
  id: 31, project_id: 23, name: "Work",
  columns: [{ id: 1, name: "Doing", is_workflow_start: true }, { id: 2, name: "Done", is_completion: true }],
};
const home = { id: 1, title: "Home", color: "#daf38a" };
const quick = { id: 2, title: "Quick", color: "#ffaaaa" };
const names = new Map([[7, "Jo"]]);
const cards = [
  { id: 1, title: "Paint", description: "Bedroom https://example.org", assignee_ids: [7], tags: [home, quick],
    due_date: "2026-03-14", column_id: 1, last_activity_at: new Date(2026, 2, 9, 12).toISOString() },
  { id: 2, title: "Shop", description: "See #1", tags: [home], due_date: "2026-03-15", column_id: 1,
    last_activity_at: new Date(2026, 2, 8, 12).toISOString() },
  { id: 3, title: "Plan", due_date: "2026-03-16", column_id: 1 },
  { id: 4, title: "Finish", due_date: "2026-03-14", column_id: 2 },
  { id: 5, title: "Later", column_id: 1 },
];

function match(patch) {
  return filterCards(cards, { ...emptyFilters, ...patch }, names, board, "2026-03-15").map((card) => card.id);
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  history.replaceState(null, "", "/");
});

test("keyword terms combine across metadata and distinguish card IDs from links", () => {
  expect(match({ search: "JO  bedroom Quick PAINT" })).toEqual([1]);
  expect(match({ search: "#1" })).toEqual([1]);
  expect(match({ links: "with" })).toEqual([1]);
  expect(match({ links: "without", tags: [1] })).toEqual([2]);
  expect(match({ members: ["none"], completion: [false], statuses: [1] })).toEqual([2, 3, 5]);
  expect(match({ tags: ["none"] })).toEqual([3, 4, 5]);
  expect(match({ tags: [1, 2] })).toEqual([1, 2]);
  expect(match({ tags: [1, 2], allTags: true })).toEqual([1]);
});

test("relative and absolute due dates exclude completed work from overdue and respect exclusive endpoints", () => {
  const date = "2026-03-15";
  expect(match({ comparison: "before", date })).toEqual([1, 4]);
  expect(match({ comparison: "after", date })).toEqual([3]);
  expect(match({ comparison: "on", date })).toEqual([2]);
  expect(match({ dates: ["none"] })).toEqual([5]);
  expect(match({ dates: ["late"] })).toEqual([1]);
  expect(match({ dates: ["today", "tomorrow"] })).toEqual([2, 3]);
  expect(match({ dates: [7] })).toEqual([2, 3]);
  expect(match({ activity: [7] })).toEqual([1]);
  expect(match({ activity: [14] })).toEqual([1, 2]);
  expect(match({ activity: ["inactive"] })).toEqual([3, 4, 5]);
});

test("combines filters, keeps them across board views, and calculates Stats from matching cards", async () => {
  const fetchApi = vi.fn(async (path) => {
    if (path === "/api/projects") return Response.json([{ id: 23, name: "House" }]);
    if (path.endsWith("/boards")) return Response.json([board]);
    if (path.endsWith("/assignees")) return Response.json([{ id: 7, display_name: "Jo" }]);
    if (path.endsWith("/tags")) return Response.json([home, quick]);
    if (path.endsWith("/cards")) return Response.json(cards);
    return Response.json([]);
  });
  vi.stubGlobal("fetch", fetchApi);
  render(<Projects accountId={7} />);
  await screen.findByText("Paint");
  fireEvent.click(screen.getByRole("button", { name: "Filter" }));
  const panel = within(screen.getByRole("region", { name: "Filter cards" }));
  fireEvent.change(panel.getByLabelText("Keyword"), { target: { value: "bedroom" } });
  fireEvent.click(panel.getByLabelText("Cards assigned to me"));
  fireEvent.click(panel.getByLabelText("Home"));
  fireEvent.click(panel.getByLabelText("Quick"));
  fireEvent.change(panel.getByLabelText("Tag matching"), { target: { value: "all" } });
  fireEvent.change(panel.getByLabelText("Date comparison"), { target: { value: "before" } });
  fireEvent.change(panel.getByLabelText("Compare with"), { target: { value: "2026-03-15" } });
  expect(panel.getByText("1 of 5 cards")).toBeTruthy();
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByText("Shop")).toBeNull();
  fireEvent.click(screen.getByText("Scrum"));
  expect(screen.getByText("Doing · 1")).toBeTruthy();
  fireEvent.click(screen.getByText("Timeline"));
  expect(screen.getByText("Paint")).toBeTruthy();
  expect(screen.queryByText("Shop")).toBeNull();
  fireEvent.click(screen.getByText("Calendar"));
  expect(screen.getByText("1 of 5 cards")).toBeTruthy();
  fireEvent.click(screen.getByText("Stats"));
  await screen.findByText("Aging work");
  expect(screen.getByText("Total cards").nextElementSibling.textContent).toBe("1");
  fireEvent.click(screen.getByText("Clear filters"));
  expect(screen.getByText("Total cards").nextElementSibling.textContent).toBe("5");
  expect(fetchApi.mock.calls.filter(([path]) => path.endsWith("/timings"))).toHaveLength(1);
});
