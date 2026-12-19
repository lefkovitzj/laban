import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import Boards, { useBoards } from "./Boards.jsx";

const board = {
  id: 31, project_id: 23, name: "Weekly",
  columns: [{ id: 41, name: "Doing" }, { id: 42, name: "Done", is_completion: true }],
};
const base = "/api/projects/23/boards";
const card = { id: 1, version: 1, column_id: 41, title: "Draft", position: 0, due_date: "2028-02-29" };

function Workspace() {
  const workspace = useBoards({ projectId: 23 });
  return <Boards workspace={workspace} project={{ id: 23, name: "Work" }} />;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2028, 1, 15, 12));
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete HTMLDialogElement.prototype.showModal;
  delete HTMLDialogElement.prototype.close;
});

async function mount(items) {
  const fetchApi = vi.fn(async (url, { method, body }) => {
    if (url === base) return Response.json([board]);
    if (method !== "GET") {
      items = [{ ...card, ...JSON.parse(body) }];
      return Response.json(items[0]);
    }
    return Response.json(url === `${base}/31/cards` ? items : []);
  });
  vi.stubGlobal("fetch", fetchApi);
  render(<Workspace />);
  fireEvent.click(await screen.findByRole("button", { name: "Calendar" }));
  return fetchApi;
}

test("places cards on local due dates, including leap day, and omits undated cards", async () => {
  await mount([card, { ...card, id: 2, title: "Review", column_id: 42 },
    { ...card, id: 3, title: "Later", due_date: null, start_date: "2028-02-29" },
    { ...card, id: 4, title: "Late", due_date: "2028-02-01" }]);
  const leap = within(screen.getByRole("group", { name: "February 29, 2028" }));
  await leap.findByRole("button", { name: /Draft/ });
  expect(leap.getByRole("button", { name: /Review/ }).dataset.state).toBe("done");
  expect(screen.getByRole("button", { name: /Late/ }).dataset.state).toBe("overdue");
  expect(screen.queryByText(/Later/)).toBeNull();
  expect(screen.getByText("15").getAttribute("aria-current")).toBe("date");
});

test("navigates across years and returns to the current month", async () => {
  await mount([{ ...card, due_date: "2027-12-31" }]);
  const prev = screen.getByRole("button", { name: "Previous month" });
  fireEvent.click(prev);
  fireEvent.click(prev);
  await screen.findByRole("button", { name: /Draft/ });
  expect(screen.getByText("December 2027")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Next month" }));
  expect(screen.getByText("January 2028")).toBeTruthy();
  fireEvent.click(screen.getByText("Today"));
  expect(screen.getByText("February 2028")).toBeTruthy();
});

test("edits a due date in the calendar and returns to the same board in Kanban", async () => {
  await mount([card]);
  fireEvent.click(await screen.findByRole("button", { name: /Draft/ }));
  fireEvent.change(screen.getByLabelText("Due date"), { target: { value: "2028-02-17" } });
  fireEvent.click(screen.getByText("Save card"));
  await within(screen.getByRole("group", { name: "February 17, 2028" })).findByRole("button", { name: /Draft/ });
  fireEvent.click(screen.getByText("Kanban"));
  expect(screen.getByText("Draft")).toBeTruthy();
});

test("creates a card on the chosen day without resetting the displayed month", async () => {
  const fetchApi = await mount([]);
  fireEvent.click(screen.getByRole("button", { name: "Next month" }));
  fireEvent.click(screen.getByRole("button", { name: "Add card due March 1, 2028" }));
  expect(screen.getByLabelText("Due date").value).toBe("2028-03-01");
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Plan" } });
  fireEvent.click(screen.getByText("Create card"));
  await screen.findByRole("button", { name: /Plan/ });
  const create = fetchApi.mock.calls.find(([, options]) => options.method === "POST");
  expect(JSON.parse(create[1].body)).toMatchObject({ due_date: "2028-03-01", column_id: 41 });
});

test("starts weeks on Sunday and aligns February 1, 2028 with Tuesday", async () => {
  await mount([]);
  const cells = [...screen.getByText("Sun").parentElement.children];
  expect(cells.slice(0, 7).map((cell) => cell.textContent)).toEqual(["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]);
  expect(cells[9].getAttribute("aria-label")).toBe("February 1, 2028");
});

function dragCard(source, target, cancel = false) {
  const point = { pointerId: 1, isPrimary: true, button: 0, clientX: 120, clientY: 120 };
  source.setPointerCapture = vi.fn();
  document.elementFromPoint = () => target;
  try {
    fireEvent.pointerDown(source, { ...point, clientX: 40 });
    fireEvent.pointerMove(source, point);
    if (cancel) fireEvent.pointerCancel(source, point);
    else fireEvent.pointerUp(source, point);
    fireEvent.click(source, { detail: 1 });
  } finally {
    delete document.elementFromPoint;
  }
}

test("dropping on another date updates only the due date without opening the editor", async () => {
  const fetchApi = await mount([{ ...card, start_date: "2028-02-01" }]);
  const source = await screen.findByRole("button", { name: /Draft/ });
  const target = screen.getByRole("group", { name: "February 17, 2028" });
  dragCard(source, within(target).getByText("17"));
  await within(target).findByRole("button", { name: /Draft/ });
  expect(screen.queryByRole("dialog")).toBeNull();
  const writes = fetchApi.mock.calls.filter(([, options]) => options.method === "PUT");
  expect(writes).toHaveLength(1);
  expect(writes[0][0]).toBe(`${base}/31/cards/1`);
  expect(JSON.parse(writes[0][1].body)).toEqual({
    title: "Draft", version: 1, column_id: 41, position: 0, start_date: "2028-02-01", due_date: "2028-02-17",
  });
});

test("cancelled, outside and same-day drops do not save or open the card", async () => {
  const fetchApi = await mount([card]);
  const source = await screen.findByRole("button", { name: /Draft/ });
  dragCard(source, source);
  dragCard(source, null);
  dragCard(source, screen.getByText("17"), true);
  expect(fetchApi.mock.calls.every(([, options]) => options.method === "GET")).toBe(true);
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("a failed reschedule leaves the original due date visible", async () => {
  const fetchApi = await mount([card]);
  const source = await screen.findByRole("button", { name: /Draft/ });
  fetchApi.mockRejectedValueOnce(new Error("Offline"));
  dragCard(source, screen.getByText("17"));
  await screen.findByText("Offline");
  expect(within(screen.getByRole("group", { name: "February 29, 2028" })).getByText(/Draft/)).toBeTruthy();
});

test("Kanban highlights only unfinished cards due before today", async () => {
  await mount([card, { ...card, id: 2, title: "Past", due_date: "2028-02-14" },
    { ...card, id: 3, title: "Finished", due_date: "2028-02-14", column_id: 42 },
    { ...card, id: 4, title: "Current", due_date: "2028-02-15" },
    { ...card, id: 5, title: "Undated", due_date: null }]);
  fireEvent.click(screen.getByText("Kanban"));
  await screen.findByText("Past");
  const state = (title) => screen.getByText(title).closest("[data-card]").dataset.state;
  expect(state("Past")).toBe("overdue");
  expect(state("Finished")).toBe("done");
  expect(["Draft", "Current", "Undated"].map(state)).toEqual(["open", "open", "open"]);
});

test("fills partial weeks with adjacent dates and allows dragging across the month boundary", async () => {
  await mount([{ ...card, due_date: "2028-01-30" }]);
  const first = screen.getByRole("group", { name: "January 30, 2028" });
  const last = screen.getByRole("group", { name: "March 4, 2028" });
  expect(first.dataset.adjacent).toBe("true");
  expect(last.dataset.adjacent).toBe("true");
  expect(within(first).getByText("30")).toBeTruthy();
  expect(within(last).getByText("4")).toBeTruthy();
  expect(screen.getByRole("group", { name: "February 1, 2028" }).dataset.adjacent).toBe("false");
  dragCard(await within(first).findByRole("button", { name: /Draft/ }), last);
  await within(last).findByRole("button", { name: /Draft/ });
  expect(screen.getByText("February 2028")).toBeTruthy();
});

test("opens the same card from Timeline and reflects its changed dates in Calendar", async () => {
  await mount([card]);
  fireEvent.click(screen.getByRole("button", { name: "Timeline" }));
  fireEvent.click(await screen.findByRole("button", { name: /Draft/ }));
  fireEvent.change(screen.getByLabelText("Due date"), { target: { value: "2028-02-18" } });
  fireEvent.click(screen.getByText("Save card"));
  await screen.findByText("Due Feb 18, 2028");
  fireEvent.click(screen.getByText("Calendar"));
  expect(within(screen.getByRole("group", { name: "February 18, 2028" })).getByText(/Draft/)).toBeTruthy();
});
