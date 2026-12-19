import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import Projects from "./Projects.jsx";

const path = "/projects/23/backlog";
const url = "/api" + path + "/cards";
const boardPath = "/projects/23/boards/31";
const card = { id: 1, title: "Review", column_id: null, ready: false, version: 1, description: "", position: 0 };
const board = { id: 31, project_id: 23, name: "Weekly", columns: [{ id: 41, name: "Queue" }] };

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

function mount(location, items, boards = [board]) {
  history.replaceState(null, "", location);
  const fetchApi = vi.fn(async (request, { method, body }) => {
    if (request === "/api/projects") return Response.json([{ id: 23, name: "Work", role: "member" }]);
    if (request === "/api/projects/23/boards") return Response.json(boards);
    if (request === "/api/projects/23/tags") return Response.json([{ id: 6, title: "Shared", color: "#ffeeaa" }]);
    if (request === url) {
      if (method === "GET") return Response.json(items.filter((item) => item.column_id === null));
      const created = { ...card, ...JSON.parse(body) };
      items.push(created);
      return Response.json(created);
    }
    if (request === "/api" + boardPath + "/cards") return Response.json(items.filter((item) => item.column_id));
    if (method === "PUT") {
      const item = items.find((entry) => entry.id === Number(request.split("/").pop()));
      const data = JSON.parse(body);
      if (item.column_id === null && data.column_id === null && item.position !== data.position) {
        items.splice(items.indexOf(item), 1);
        items.splice(data.position, 0, item);
        items.forEach((entry, index) => { entry.position = index; });
      }
      Object.assign(item, data);
      return Response.json(item);
    }
    return Response.json([]);
  });
  vi.stubGlobal("fetch", fetchApi);
  render(<Projects accountId={7} />);
  return fetchApi;
}

test("a member can add a tagged backlog card before any board exists", async () => {
  const fetchApi = mount("/projects/23", [], []);
  fireEvent.click(await screen.findByRole("button", { name: "Backlog" }));
  expect(location.pathname).toBe(path);
  await screen.findByText("No backlog cards yet.");
  expect(screen.queryByRole("navigation", { name: "Board views" })).toBeNull();
  fireEvent.click(screen.getByText("+ Add to backlog"));
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Research" } });
  const ready = screen.getByRole("switch", { name: "Ready for a board" });
  expect(ready.checked).toBe(false);
  fireEvent.click(ready);
  expect(ready.checked).toBe(true);
  fireEvent.click(screen.getByLabelText("Add tags"));
  fireEvent.click(await screen.findByText("Shared"));
  fireEvent.click(screen.getByText("Done"));
  fireEvent.click(screen.getByText("Create card"));
  await screen.findByText("Research");
  const [, options] = fetchApi.mock.calls.find(([, options]) => options.method === "POST");
  expect(JSON.parse(options.body)).toMatchObject({ title: "Research", column_id: null, ready: true, tag_ids: [6] });
});

test("backlog links open the card editor and readiness filters the ranked list", async () => {
  mount(path + "/cards/1", [{ ...card }, { ...card, id: 2, title: "Plan", position: 1 }]);
  expect((await screen.findByLabelText("Title")).value).toBe("Review");
  fireEvent.click(screen.getByText("Cancel"));
  expect(location.pathname).toBe(path);
  fireEvent.click(screen.getByLabelText("Ready: Review"));
  await waitFor(() => expect(screen.getByLabelText("Ready: Review").getAttribute("aria-pressed")).toBe("true"));
  fireEvent.click(screen.getByText("Filter"));
  fireEvent.click(screen.getByLabelText("Ready"));
  expect(screen.queryByText("Plan")).toBeNull();
  expect(screen.getByText("Review")).toBeTruthy();
});

test("B moves a board card to the project backlog and a member can pull it back", async () => {
  const fetchApi = mount(boardPath, [{ ...card, column_id: 41 }]);
  const button = (await screen.findByText("Review")).closest("button");
  button.focus();
  fireEvent.keyDown(button, { key: "b" });
  await waitFor(() => expect(screen.queryByText("Review")).toBeNull());
  fireEvent.click(screen.getByRole("button", { name: "Backlog" }));
  await screen.findByText("Review");
  fireEvent.click(screen.getByText("Move to board"));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Weekly" }));
  await screen.findByText("No backlog cards yet.");
  const moves = fetchApi.mock.calls.filter(([, options]) => options.method === "PUT");
  expect(moves.map(([request, options]) => [request, JSON.parse(options.body).column_id])).toEqual([
    ["/api" + boardPath + "/cards/1", null], [url + "/1", 41],
  ]);
});

test("dragging changes backlog rank without separate up and down buttons", async () => {
  const fetchApi = mount(path, [{ ...card }, { ...card, id: 2, title: "Plan", position: 1 }]);
  const handle = await screen.findByLabelText("Move Plan");
  expect(screen.queryByRole("button", { name: /Move Plan (up|down)/ })).toBeNull();
  const first = screen.getByText("Review").closest("[data-card]");
  first.getBoundingClientRect = () => ({ top: 100, height: 60 });
  handle.setPointerCapture = vi.fn();
  handle.hasPointerCapture = () => true;
  document.elementFromPoint = () => first;
  try {
    fireEvent.pointerDown(handle, { pointerId: 1, isPrimary: true, button: 0, clientX: 100, clientY: 180 });
    fireEvent.pointerMove(handle, { pointerId: 1, clientX: 100, clientY: 110 });
    fireEvent.pointerUp(handle, { pointerId: 1, clientX: 100, clientY: 110 });
  } finally {
    delete document.elementFromPoint;
  }
  await waitFor(() => expect(screen.getByLabelText("Rank 1").closest("button").textContent).toContain("Plan"));
  const [request, options] = fetchApi.mock.calls.find(([, options]) => options.method === "PUT");
  expect(request).toBe(url + "/2");
  expect(JSON.parse(options.body)).toMatchObject({ version: 1, column_id: null, position: 0 });
});

test.each(["Move to board", "editor"])("%s offers each board once and uses its workflow start", async (control) => {
  const weekly = { ...board, columns: [
    { id: 41, name: "Queue" }, { id: 42, name: "Doing", is_workflow_start: true },
    { id: 43, name: "Done", is_completion: true },
  ] };
  const other = { ...board, id: 32, name: "Other", columns: [{ id: 51, name: "First" }, { id: 52, name: "Second" }] };
  const fetchApi = mount(path, [{ ...card }], [weekly, other]);
  const editor = control === "editor";
  fireEvent.click(await screen.findByText(editor ? "Review" : control));
  if (editor) {
    const form = within(screen.getByRole("dialog", { name: "Edit card" }));
    expect(form.queryByLabelText("Location")).toBeNull();
    fireEvent.change(form.getByLabelText("Title"), { target: { value: "Revised" } });
    fireEvent.click(form.getByText("Move to board"));
    fireEvent.click(within(screen.getByRole("dialog", { name: "Move to board" })).getByText("Cancel"));
    expect(form.getByLabelText("Title").value).toBe("Revised");
    expect(fetchApi.mock.calls.every(([, options]) => options.method === "GET")).toBe(true);
    fireEvent.click(form.getByText("Move to board"));
  }
  const dialog = within(screen.getByRole("dialog", { name: "Move to board" }));
  expect(dialog.getAllByRole("button").map((button) => button.textContent)).toEqual(["Cancel", "Weekly", "Other"]);
  fireEvent.click(dialog.getByText("Weekly"));
  await screen.findByText("No backlog cards yet.");
  const [, options] = fetchApi.mock.calls.find(([, options]) => options.method === "PUT");
  expect(JSON.parse(options.body)).toMatchObject({ column_id: 42, position: null, title: editor ? "Revised" : "Review" });
});

test("the backlog move popup can be dismissed without changing the card", async () => {
  const fetchApi = mount(path, [{ ...card }]);
  fireEvent.click(await screen.findByText("Move to board"));
  expect(screen.queryByRole("combobox")).toBeNull();
  fireEvent.click(screen.getByText("Cancel"));
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(screen.getByLabelText("Move Review"));
  fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByText("Review")).toBeTruthy();
  expect(fetchApi.mock.calls.every(([, options]) => options.method === "GET")).toBe(true);
});
