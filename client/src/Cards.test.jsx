import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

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

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});

function mount(items, tags = [], currentBoard = board) {
  const tagPath = "/api/projects/23/boards/31/tags";
  const fetchApi = vi.fn(async (url, { method, body }) => {
    if (url === tagPath && method === "GET") return Response.json(tags);
    if (url.startsWith(tagPath)) {
      const data = JSON.parse(body);
      const id = method === "POST" ? tags.length + 1 : Number(url.split("/").pop());
      const tag = { ...data, id, version: (data.version ?? 0) + 1 };
      tags = [...tags.filter((item) => item.id !== id), tag];
      return Response.json(tag);
    }
    if (url.endsWith("/assignees")) return Response.json([{ id: 7, display_name: "Alex" }]);
    if (url.includes("/activity")) return Response.json([{
      id: 1, actor: "Jo", occurred_at: "2026-12-17T10:30:00Z", action: "created",
      after: { ...card, board: "Weekly", status: "Doing" },
    }]);
    if (method === "GET") return Response.json(items);
    items = method === "DELETE" ? [] : [{ ...card, ...JSON.parse(body) }];
    return method === "DELETE" ? new Response(null, { status: 204 }) : Response.json(items[0]);
  });
  vi.stubGlobal("fetch", fetchApi);
  render(<Cards board={currentBoard} />);
  return fetchApi;
}

test("creates a dated card in the selected column", async () => {
  const fetchApi = mount([]);
  fireEvent.click(screen.getAllByText("+ Add card")[1]);
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Review" } });
  fireEvent.change(screen.getByLabelText("Due date"), { target: { value: "2027-01-01" } });
  fireEvent.click(screen.getByText("Create card"));
  await screen.findByText("Review");
  expect(fetchApi).toHaveBeenCalledWith(path, expect.objectContaining({ method: "POST" }));
  expect(JSON.parse(fetchApi.mock.calls.find(([, options]) => options.method === "POST")[1].body))
    .toMatchObject({ column_id: 42, due_date: "2027-01-01", start_date: null });
});

test("reviews history, moves on the board, and confirms deletion", async () => {
  const fetchApi = mount([card]);
  fireEvent.click(await screen.findByText("Review"));
  expect(screen.getByText("History").parentElement.open).toBe(false);
  expect(screen.queryByText("Jo")).toBeNull();
  fireEvent.click(screen.getByText("History"));
  await screen.findByText("Jo");
  expect(screen.getByLabelText("Status").value).toBe("41");
  const fields = ["Status", "Blocked by", "Assignees", "Tags", "Description"].map((label) => screen.getByLabelText(label));
  fields.slice(1).forEach((field, index) => {
    expect(fields[index].compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
  fireEvent.click(screen.getByText("Cancel"));
  fireEvent.click(screen.getByLabelText("Move Review"));
  fireEvent.change(screen.getByLabelText("Move to"), { target: { value: "42" } });
  expect(screen.queryByRole("dialog")).toBeNull();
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
    const update = fetchApi.mock.calls.find(([url, options]) => url === `${path}/1` && options.method === "PUT");
    expect(JSON.parse(update[1].body)).toMatchObject({ column_id: 42, position: 0, version: 1 });
  } finally {
    delete document.elementFromPoint;
  }
});

test("saves member, tag, link, blocker and comment inputs without resending the thread", async () => {
  const fetchApi = mount([{ ...card, comments: [{
    id: 2, actor: "Kim", body: "Please review", created_at: "2026-12-17T10:30:00Z",
  }] }, { ...card, id: 2, title: "Draft" }]);
  fireEvent.click(await screen.findByText("Review"));
  await screen.findByText("Please review");
  fireEvent.click(screen.getByLabelText("Add assignees"));
  const member = screen.getByRole("button", { name: "Alex" });
  fireEvent.click(member);
  expect(member.getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByText("Done", { selector: "button" }));
  expect(screen.queryByText("#2 Draft")).toBeNull();
  fireEvent.change(screen.getByLabelText("Blocked by"), { target: { value: "dra" } });
  fireEvent.click(screen.getByText("#2 Draft"));
  fireEvent.click(screen.getByRole("button", { name: "Add tags" }));
  fireEvent.click(screen.getByText("+ New tag"));
  fireEvent.change(screen.getByLabelText("Tag title"), { target: { value: "Home" } });
  fireEvent.click(screen.getByText("Create tag"));
  fireEvent.click(await screen.findByLabelText("Edit tag Home"));
  fireEvent.change(screen.getByLabelText("Tag title"), { target: { value: "Urgent" } });
  fireEvent.change(screen.getByLabelText("Tag color"), { target: { value: "#ffaabb" } });
  fireEvent.click(screen.getByText("Update tag"));
  await screen.findByLabelText("Edit tag Urgent");
  fireEvent.click(screen.getByText("Done", { selector: "button" }));
  expect(fetchApi).toHaveBeenCalledWith("/api/projects/23/boards/31/tags/1", expect.objectContaining({
    method: "PUT", body: JSON.stringify({ title: "Urgent", color: "#ffaabb", version: 1 }),
  }));
  fireEvent.change(screen.getByLabelText("Add comment"), { target: { value: "Looks good" } });
  fireEvent.change(screen.getByLabelText("Description"), { target: { value: "https://example.org/file" } });
  fireEvent.click(screen.getByText("Save card"));
  await waitFor(() => expect(screen.queryByText("Save card")).toBeNull());
  const update = fetchApi.mock.calls.find(([url, options]) => url === `${path}/1` && options.method === "PUT");
  const data = JSON.parse(update[1].body);
  expect(data).toMatchObject({
    assignee_ids: [7], blocker_ids: [2], tag_ids: [1],
    comment: "Looks good", description: "https://example.org/file",
  });
  expect(data).not.toHaveProperty("comments");
  expect(data).not.toHaveProperty("related_ids");
});

test("shows blocker completion in the editor and opens a linked card", async () => {
  const workflow = { ...board, columns: [board.columns[0], { ...board.columns[1], is_completion: true }] };
  const items = [
    { ...card, blocker_ids: [2, 3] },
    { ...card, id: 2, title: "Draft" },
    { ...card, id: 3, title: "Plan", column_id: 42 },
  ];
  vi.stubGlobal("fetch", async (url) => Response.json(url === path ? items : []));
  render(<Cards board={workflow} />);
  fireEvent.click(await screen.findByText("Review"));
  expect(screen.getByText(/#3 Plan · Complete/)).toBeTruthy();
  fireEvent.click(screen.getByText(/#2 Draft/));
  expect(screen.getByLabelText("Title").value).toBe("Draft");
  expect(screen.getByText(/Blocks: #1 Review/)).toBeTruthy();
});

test("dismisses the editor on backdrop click", async () => {
  const fetchApi = mount([card]);
  fireEvent.click(await screen.findByText("Review"));
  const dialog = screen.getByRole("dialog");
  expect(screen.queryByText("Edit card")).toBeNull();
  expect(screen.queryByLabelText("Position")).toBeNull();
  dialog.getBoundingClientRect = () => ({ left: 10, right: 400, top: 10, bottom: 400 });
  fireEvent.click(dialog, { clientX: 50, clientY: 50 });
  expect(screen.getByRole("dialog")).toBe(dialog);
  fireEvent.click(dialog, { clientX: 5, clientY: 5 });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(fetchApi.mock.calls.every(([, options]) => options.method === "GET")).toBe(true);
});

test("selects existing board tags and unassigns a tag without editing its definition", async () => {
  const home = { id: 4, title: "Home", color: "#abcdef", version: 1 };
  const work = { id: 6, title: "Work", color: "#123456", version: 1 };
  const fetchApi = mount([{ ...card, tags: [home] }], [home, work]);
  fireEvent.click(await screen.findByText("Review"));
  const add = screen.getByRole("button", { name: "Add tags" });
  expect(add.textContent).toBe("Add +");
  expect(add.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(screen.getByLabelText("Manage tags from Home"));
  expect(add.getAttribute("aria-expanded")).toBe("true");
  expect(screen.getByLabelText("Edit tag Home")).toBeTruthy();
  expect(screen.getByText("+ New tag")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Work" }));
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  fireEvent.click(screen.getByLabelText("Manage tags from Work"));
  fireEvent.click(screen.getByRole("button", { name: "Home" }));
  expect(screen.getByRole("button", { name: "Home" }).getAttribute("aria-pressed")).toBe("false");
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  fireEvent.click(screen.getByText("Save card"));
  await waitFor(() => expect(screen.queryByText("Save card")).toBeNull());
  const writes = fetchApi.mock.calls.filter(([, options]) => options.method !== "GET");
  expect(writes).toHaveLength(1);
  expect(JSON.parse(writes[0][1].body).tag_ids).toEqual([6]);
});

test("description links update while typing without an edit or preview toggle", async () => {
  const description = "See (https://example.org/doc) and http://localhost:3000/wiki/A_(B).\nIgnore javascript:alert(1)";
  const fetchApi = mount([{ ...card, description }]);
  fireEvent.click(await screen.findByText("Review"));
  expect(screen.queryByLabelText("Attachment link")).toBeNull();
  expect(screen.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
    "https://example.org/doc", "http://localhost:3000/wiki/A_(B)",
  ]);
  expect(screen.queryByText("Edit description")).toBeNull();
  expect(screen.getByLabelText("Description").value).toBe(description);
  fireEvent.change(screen.getByLabelText("Description"), { target: { value: "New\nhttps://example.org/new" } });
  expect(screen.queryByText("Preview")).toBeNull();
  expect(screen.getByRole("link").textContent).toBe("https://example.org/new");
  fireEvent.click(screen.getByText("Save card"));
  const update = fetchApi.mock.calls.find(([, options]) => options.method === "PUT");
  expect(JSON.parse(update[1].body).description).toBe("New\nhttps://example.org/new");
  expect(JSON.parse(update[1].body)).not.toHaveProperty("attachment");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

test("shows stable IDs and opens same-board description references without linking fragments", async () => {
  const description = "See #2. Ignore #1, #99, abc#2 and https://example.org/task#2";
  mount([{ ...card, description }, { ...card, id: 2, title: "Draft", position: 1 }]);
  fireEvent.click(await screen.findByText("#1"));
  expect(screen.getAllByText("#1")).toHaveLength(2);
  expect(screen.queryByLabelText("Related cards")).toBeNull();
  expect(screen.getByRole("link").getAttribute("href")).toBe("https://example.org/task#2");
  expect(screen.getAllByRole("button", { name: /^Open #/ })).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Open #2 Draft" }));
  expect(screen.getByLabelText("Title").value).toBe("Draft");
  expect(screen.getAllByText("#2")).toHaveLength(2);
});

test("clicking outside the tag picker closes it without closing the card or losing selections", async () => {
  mount([card], [{ id: 4, title: "Home", color: "#abcdef", version: 1 }]);
  fireEvent.click(await screen.findByText("Review"));
  const add = screen.getByRole("button", { name: "Add tags" });
  fireEvent.click(add);
  fireEvent.click(screen.getByRole("button", { name: "Home" }));
  fireEvent.click(screen.getByLabelText("Edit tag Home"));
  fireEvent.click(screen.getByLabelText("Tag title"));
  expect(add.getAttribute("aria-expanded")).toBe("true");
  fireEvent.click(screen.getByRole("dialog", { name: "Tags" }), { clientX: 5, clientY: 5 });
  expect(add.getAttribute("aria-expanded")).toBe("false");
  expect(screen.getByLabelText("Remove tag Home")).toBeTruthy();
  fireEvent.click(add);
  expect(screen.getByRole("button", { name: "Home" }).getAttribute("aria-pressed")).toBe("true");
});

test("clicking outside saves edits and comments without confirming a pending deletion", async () => {
  const fetchApi = mount([card]);
  fireEvent.click(await screen.findByText("Review"));
  fireEvent.change(screen.getByLabelText("Description"), { target: { value: "Updated" } });
  fireEvent.change(screen.getByLabelText("Add comment"), { target: { value: "Ready" } });
  fireEvent.click(screen.getByText("Delete card"));
  fireEvent.click(screen.getByRole("dialog"), { clientX: 5, clientY: 5 });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  const writes = fetchApi.mock.calls.filter(([, options]) => options.method !== "GET");
  expect(writes).toHaveLength(1);
  expect(writes[0][1].method).toBe("PUT");
  expect(JSON.parse(writes[0][1].body)).toMatchObject({ description: "Updated", comment: "Ready", version: 1 });
});

test("outside click validates new cards and keeps the draft open when autosave fails", async () => {
  const fetchApi = mount([]);
  fireEvent.click(screen.getAllByText("+ Add card")[0]);
  const dialog = screen.getByRole("dialog");
  fireEvent.change(screen.getByLabelText("Description"), { target: { value: "Draft" } });
  fireEvent.click(dialog, { clientX: 5, clientY: 5 });
  expect(fetchApi.mock.calls.every(([, options]) => options.method === "GET")).toBe(true);
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "New task" } });
  fetchApi.mockRejectedValueOnce(new Error("Offline"));
  fireEvent.click(dialog, { clientX: 5, clientY: 5 });
  await screen.findByText("Offline");
  expect(screen.getByLabelText("Description").value).toBe("Draft");
  fireEvent.click(dialog, { clientX: 5, clientY: 5 });
  await screen.findByText("New task");
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("changing only the editor status autosaves to the end of the destination", async () => {
  const fetchApi = mount([card]);
  fireEvent.click(await screen.findByText("Review"));
  fireEvent.change(screen.getByLabelText("Status"), { target: { value: "42" } });
  fireEvent.click(screen.getByRole("dialog"), { clientX: 5, clientY: 5 });
  await waitFor(() => expect(screen.getByText("Review").closest("li").dataset.column).toBe("42"));
  const update = fetchApi.mock.calls.find(([, options]) => options.method === "PUT");
  expect(JSON.parse(update[1].body)).toMatchObject({ column_id: 42, position: null });
});

test("assignee chips hide unselected members and support reopening and quick removal", async () => {
  mount([card]);
  fireEvent.click(await screen.findByText("Review"));
  expect(screen.getByRole("heading", { name: "Tags" })).toBeTruthy();
  expect(screen.queryByText("Alex")).toBeNull();
  fireEvent.click(screen.getByLabelText("Add assignees"));
  fireEvent.click(screen.getByRole("button", { name: "Alex" }));
  fireEvent(screen.getByRole("dialog", { name: "Assignees" }), new Event("cancel", { cancelable: true }));
  expect(screen.getByLabelText("Add assignees").getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(screen.getByLabelText("Manage assignees from Alex"));
  expect(screen.getByRole("button", { name: "Alex" }).getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  fireEvent.click(screen.getByLabelText("Unassign Alex"));
  fireEvent.click(screen.getByLabelText("Add tags"));
  expect(screen.queryByText("Alex")).toBeNull();
});

test("Kanban card content is limited to ID, title, tags and assignees", async () => {
  mount([{ ...card, tags: [{ id: 4, title: "Home", color: "#abcdef" }], assignee_ids: [7],
    start_date: "2027-01-01", due_date: "2027-01-02", comments: [{ id: 1 }], blocker_ids: [2] },
    { ...card, id: 2, title: "Draft" }]);
  const button = (await screen.findByText("Alex")).closest("button");
  expect(button.textContent).toBe("#1ReviewHomeAlex");
});

test("shows titles for card references and explicitly labeled web links", async () => {
  mount([{ ...card, description: "See #2 and [Project notes](https://example.org/notes)" },
    { ...card, id: 2, title: "Draft" }]);
  fireEvent.click(await screen.findByText("Review"));
  expect(screen.getByRole("button", { name: "Open #2 Draft" }).textContent).toBe("#2 Draft");
  expect(screen.getByRole("link", { name: "Project notes" }).href).toBe("https://example.org/notes");
});

test("switching cards saves changes on the server before opening the linked card", async () => {
  const fetchApi = mount([{ ...card, description: "See #2" }, { ...card, id: 2, title: "Draft" }]);
  fireEvent.click(await screen.findByText("Review"));
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Revised" } });
  fireEvent.click(screen.getByRole("button", { name: "Open #2 Draft" }));
  expect(screen.queryByText("Unsaved changes")).toBeNull();
  await waitFor(() => expect(screen.getByLabelText("Title").value).toBe("Draft"));
  const writes = fetchApi.mock.calls.filter(([, options]) => options.method === "PUT");
  expect(writes).toHaveLength(1);
  expect(JSON.parse(writes[0][1].body).title).toBe("Revised");
});

test("failed autosave prevents switching to a blocker and preserves the draft", async () => {
  const fetchApi = mount([{ ...card, blocker_ids: [2] }, { ...card, id: 2, title: "Draft" }]);
  fireEvent.click(await screen.findByText("Review"));
  fireEvent.change(screen.getByLabelText("Add comment"), { target: { value: "New comment" } });
  fetchApi.mockRejectedValueOnce(new Error("Offline"));
  fireEvent.click(screen.getByText("#2 Draft"));
  await screen.findByText("Offline");
  expect(screen.getByLabelText("Title").value).toBe("Review");
  expect(screen.getByLabelText("Add comment").value).toBe("New comment");
});

test("blocker suggestions support keyboard selection and Escape only dismisses search", async () => {
  mount([card, { ...card, id: 2, title: "Draft" }, { ...card, id: 3, title: "Draw" }]);
  fireEvent.click(await screen.findByText("Review"));
  const search = screen.getByRole("combobox", { name: "Blocked by" });
  fireEvent.change(search, { target: { value: "dr" } });
  expect(screen.getAllByRole("option", { name: /^#/ })).toHaveLength(2);
  fireEvent.keyDown(search, { key: "ArrowDown" });
  fireEvent.keyDown(search, { key: "Enter" });
  expect(screen.getByRole("button", { name: "#3 Draw" })).toBeTruthy();
  fireEvent.change(search, { target: { value: "dr" } });
  fireEvent.keyDown(search, { key: "Escape" });
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(screen.getByLabelText("Title").value).toBe("Review");
});

test("filtering does not prevent opening a hidden card from a description reference", async () => {
  mount([{ ...card, description: "See #2" }, { ...card, id: 2, title: "Draft" }]);
  await screen.findByText("Review");
  fireEvent.click(screen.getByText("Filter"));
  fireEvent.change(screen.getByLabelText("Keyword"), { target: { value: "Review" } });
  fireEvent.click(screen.getByLabelText("Close filters"));
  expect(screen.queryByText("Draft")).toBeNull();
  fireEvent.click(screen.getByText("Review"));
  fireEvent.click(screen.getByLabelText("Open #2 Draft"));
  expect(screen.getByLabelText("Title").value).toBe("Draft");
});

test("a filtered drag uses the underlying column order and omits read-only activity data", async () => {
  const fetchApi = mount([{ ...card, last_activity_at: "2026-04-03T12:00:00Z" },
    { ...card, id: 2, column_id: 42, title: "Hidden" }]);
  const handle = await screen.findByLabelText("Move Review");
  fireEvent.click(screen.getByText("Filter"));
  fireEvent.change(screen.getByLabelText("Keyword"), { target: { value: "Review" } });
  fireEvent.click(screen.getByLabelText("Close filters"));
  expect(screen.queryByText("Hidden")).toBeNull();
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
    expect(JSON.parse(update[1].body)).toMatchObject({ column_id: 42, position: 1 });
    expect(JSON.parse(update[1].body)).not.toHaveProperty("last_activity_at");
  } finally {
    delete document.elementFromPoint;
  }
});

test("opens shortcut help and search without intercepting typing or browser commands", async () => {
  mount([card]);
  await screen.findByText("Review");
  fireEvent.keyDown(document, { key: "?", shiftKey: true });
  const guide = screen.getByRole("dialog", { name: "Board shortcuts" });
  fireEvent.keyDown(guide, { key: "n" });
  expect(screen.queryByLabelText("Title")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  fireEvent.keyDown(document, { key: "/" });
  const search = screen.getByRole("searchbox");
  expect(document.activeElement).toBe(search);
  fireEvent.keyDown(search, { key: "n" });
  fireEvent.keyDown(search, { key: "Escape" });
  fireEvent.keyDown(document, { key: "n", metaKey: true });
  fireEvent.keyDown(document, { key: "n", isComposing: true });
  expect(screen.queryByLabelText("Title")).toBeNull();
  fireEvent.keyDown(document, { key: "n" });
  expect(document.activeElement).toBe(screen.getByLabelText("Title"));
  fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
  expect(screen.queryByRole("dialog")).toBeNull();
});

test.each([
  ["e", "title"], ["d", "description"], ["c", "comment"],
  ["s", "column_id"], ["g", "start_date"], ["u", "due_date"],
])("%s focuses the requested card field", async (key, name) => {
  mount([card]);
  const button = (await screen.findByText("Review")).closest("button");
  button.focus();
  fireEvent.keyDown(button, { key });
  expect(document.activeElement.name).toBe(name);
});

test.each([["a", "Assignees"], ["t", "Tags"]])("%s opens the picker without saving the editor", async (key, name) => {
  const fetchApi = mount([card]);
  const button = (await screen.findByText("Review")).closest("button");
  button.focus();
  fireEvent.keyDown(button, { key });
  const picker = screen.getByRole("dialog", { name });
  fireEvent.keyDown(picker, { key: "Enter", ctrlKey: true });
  expect(fetchApi.mock.calls.every(([, options]) => options.method === "GET")).toBe(true);
});

test("navigates a column, moves with focus, and completes in the configured column", async () => {
  const fetchApi = mount([card, { ...card, id: 2, title: "Next" }], [], {
    ...board, columns: [{ ...board.columns[0], is_completion: true }, board.columns[1]],
  });
  const first = (await screen.findByText("Review")).closest("button");
  first.focus();
  fireEvent.keyDown(first, { key: "ArrowDown" });
  expect(document.activeElement).toBe(screen.getByText("Next").closest("button"));
  fireEvent.keyDown(document.activeElement, { key: "ArrowUp" });
  expect(document.activeElement).toBe(first);
  fireEvent.keyDown(first, { key: "ArrowLeft" });
  expect(fetchApi.mock.calls.every(([, options]) => options.method === "GET")).toBe(true);
  fireEvent.keyDown(first, { key: "ArrowRight" });
  await waitFor(() => expect(document.activeElement.closest("[data-column]")?.dataset.column).toBe("42"));
  fireEvent.keyDown(document.activeElement, { key: "x" });
  await waitFor(() => expect(document.activeElement.closest("[data-column]")?.dataset.column).toBe("41"));
  expect(fetchApi.mock.calls.filter(([, options]) => options.method === "PUT")).toHaveLength(2);
});

test("Delete requires confirmation and a comment can be saved with Command Enter", async () => {
  const fetchApi = mount([card]);
  const button = (await screen.findByText("Review")).closest("button");
  button.focus();
  fireEvent.keyDown(button, { key: "Delete" });
  expect(document.activeElement).toBe(screen.getByText("Confirm deletion"));
  fireEvent.click(screen.getByText("Cancel"));
  button.focus();
  fireEvent.keyDown(button, { key: "c" });
  const comment = screen.getByLabelText("Add comment");
  fireEvent.change(comment, { target: { value: "Ready" } });
  fireEvent.keyDown(comment, { key: "Enter", metaKey: true });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(fetchApi.mock.calls.some(([, options]) => options.method === "DELETE")).toBe(false);
  expect(JSON.parse(fetchApi.mock.calls.find(([, options]) => options.method === "PUT")[1].body).comment).toBe("Ready");
});

test("read-only board shortcuts leave cards unchanged", async () => {
  const fetchApi = mount([card], [], { ...board, read_only: true });
  const button = (await screen.findByText("Review")).closest("button");
  button.focus();
  for (const key of ["n", "e", "Delete", "ArrowRight"]) fireEvent.keyDown(button, { key });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(fetchApi.mock.calls.every(([, options]) => options.method === "GET")).toBe(true);
});

test("uses the hovered card unless another card has keyboard focus", async () => {
  mount([card, { ...card, id: 2, title: "Next" }]);
  const first = (await screen.findByText("Review")).closest("button");
  // jsdom does not update :hover for synthetic pointer events.
  const query = document.querySelector.bind(document);
  vi.spyOn(document, "querySelector").mockImplementation((selector) =>
    selector === "[data-card]:hover" ? first.closest("[data-card]") : query(selector));
  fireEvent.keyDown(document, { key: "e" });
  expect(screen.getByLabelText("Title").value).toBe("Review");
  fireEvent.click(screen.getByText("Cancel"));
  const next = screen.getByText("Next").closest("button");
  next.focus();
  fireEvent.keyDown(next, { key: "e" });
  expect(screen.getByLabelText("Title").value).toBe("Next");
});

test("an open card accepts shortcuts until a field is focused or edits are pending", async () => {
  const fetchApi = mount([card]);
  fireEvent.click(await screen.findByText("Review"));
  fireEvent.keyDown(document.activeElement, { key: "d" });
  const description = screen.getByLabelText("Description");
  expect(document.activeElement).toBe(description);
  fireEvent.keyDown(description, { key: "Delete" });
  expect(screen.queryByText("Confirm deletion")).toBeNull();
  fireEvent.change(description, { target: { value: "Draft" } });
  const history = screen.getByText("History");
  history.focus();
  for (const key of ["n", "/", "ArrowRight", "Delete", "e"]) fireEvent.keyDown(history, { key });
  expect(document.activeElement).toBe(history);
  expect(screen.getByLabelText("Description").value).toBe("Draft");
  expect(fetchApi.mock.calls.every(([, options]) => options.method === "GET")).toBe(true);
});

test("navigates between open cards and keeps the moved card open", async () => {
  const fetchApi = mount([{ ...card, id: 2, title: "First" }, card]);
  fireEvent.click(await screen.findByText("First"));
  fireEvent.keyDown(document.activeElement, { key: "ArrowDown" });
  expect(screen.getByLabelText("Title").value).toBe("Review");
  fireEvent.keyDown(document.activeElement, { key: "ArrowRight" });
  await waitFor(() => expect(screen.getByLabelText("Status").value).toBe("42"));
  expect(fetchApi).toHaveBeenCalledWith(path + "/1", expect.objectContaining({ method: "PUT" }));
  fireEvent.keyDown(document.activeElement, { key: "Delete" });
  expect(document.activeElement).toBe(screen.getByText("Confirm deletion"));
});

test("opens help and pickers from a card and suspends shortcuts inside them", async () => {
  mount([card]);
  fireEvent.click(await screen.findByText("Review"));
  for (const [key, name] of [["?", "Board shortcuts"], ["a", "Assignees"]]) {
    fireEvent.keyDown(screen.getByRole("dialog", { name: "Edit card" }), { key });
    const picker = screen.getByRole("dialog", { name });
    fireEvent.keyDown(picker, { key: "n" });
    expect(screen.getByLabelText("Title").value).toBe("Review");
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
  }
  fireEvent.keyDown(screen.getByText("History"), { key: "/" });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole("searchbox"));
});
