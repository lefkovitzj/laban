import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

import Cards from "./Cards.jsx";

const board = { project_id: 23, id: 31, columns: [{ id: 41, name: "Doing" }, { id: 42, name: "Done" }] };
const path = "/api/projects/23/boards/31/cards";
const card = { id: 1, version: 1, column_id: 41, position: 0, title: "Review", description: "Check draft" };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete HTMLDialogElement.prototype.showModal;
  delete HTMLDialogElement.prototype.close;
});

function mount(items) {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  const fetchApi = vi.fn(async (url, { method, body }) => {
    if (url.includes("/activity")) return Response.json([{
      id: 1, actor: "Jo", occurred_at: "2026-12-17T10:30:00Z", action: "created",
      after: { ...card, board: "Weekly", status: "Doing" },
    }]);
    if (method === "GET") return Response.json(items);
    items = method === "DELETE" ? [] : [{ ...card, ...JSON.parse(body) }];
    return method === "DELETE" ? new Response(null, { status: 204 }) : Response.json(items[0]);
  });
  vi.stubGlobal("fetch", fetchApi);
  render(<Cards board={board} />);
  return fetchApi;
}

test("creates a dated card in the selected column", async () => {
  const fetchApi = mount([]);
  fireEvent.click(screen.getAllByText("+ Add card")[1]);
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Review" } });
  fireEvent.change(screen.getByLabelText("Due date"), { target: { value: "2027-01-01" } });
  fireEvent.click(screen.getByText("Create card"));
  await screen.findByText("Due 2027-01-01");
  expect(fetchApi).toHaveBeenCalledWith(path, expect.objectContaining({ method: "POST" }));
  expect(JSON.parse(fetchApi.mock.calls.find(([, options]) => options.method === "POST")[1].body))
    .toMatchObject({ column_id: 42, due_date: "2027-01-01", start_date: null });
});

test("reviews history, moves with the editor, and confirms deletion", async () => {
  const fetchApi = mount([card]);
  fireEvent.click(await screen.findByText("Review"));
  await screen.findByText("Jo");
  fireEvent.change(screen.getByLabelText("Column"), { target: { value: "42" } });
  fireEvent.click(screen.getByText("Save card"));
  await waitFor(() => expect(screen.getByText("Review").closest("li").dataset.column).toBe("42"));
  fireEvent.click(screen.getByText("Review"));
  fireEvent.click(screen.getByText("Delete card"));
  expect(fetchApi.mock.calls.some(([, options]) => options.method === "DELETE")).toBe(false);
  fireEvent.click(screen.getByText("Confirm deletion"));
  await waitFor(() => expect(screen.queryByText("Review")).toBeNull());
  expect(fetchApi).toHaveBeenCalledWith(`${path}/1?version=1`, expect.objectContaining({ method: "DELETE" }));
});

test("dragging to an empty column sends the new position and current version", async () => {
  const fetchApi = mount([card]);
  const handle = await screen.findByLabelText("Move Review");
  const destination = screen.getByText("Done").closest("li");
  handle.setPointerCapture = vi.fn();
  handle.hasPointerCapture = () => true;
  document.elementFromPoint = () => destination;
  try {
    fireEvent.pointerDown(handle, { pointerId: 1, isPrimary: true, button: 0, clientX: 10, clientY: 20 });
    fireEvent.pointerMove(handle, { pointerId: 1, clientX: 200, clientY: 20 });
    fireEvent.pointerUp(handle, { pointerId: 1, clientX: 200, clientY: 20 });
    await waitFor(() => expect(screen.getByText("Review").closest("li")).toBe(destination));
    const update = fetchApi.mock.calls.find(([, options]) => options.method === "PUT");
    expect(JSON.parse(update[1].body)).toMatchObject({ column_id: 42, position: 0, version: 1 });
  } finally {
    delete document.elementFromPoint;
  }
});
