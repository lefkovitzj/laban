import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import App from "./App.jsx";

const socket = vi.hoisted(() => ({
  callbacks: new Map(),
  connect: vi.fn(),
  disconnect: vi.fn(),
  on: vi.fn((event, callback) => socket.callbacks.set(event, callback)),
  off: vi.fn((event) => socket.callbacks.delete(event)),
}));
vi.mock("socket.io-client", () => ({ io: () => socket }));

afterEach(() => {
  window.history.replaceState(null, "", "/");
  cleanup();
  socket.callbacks.clear();
  vi.unstubAllGlobals();
});

test("shows the API status and links to the documentation", async () => {
  const fetchHealth = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
  vi.stubGlobal("fetch", fetchHealth);

  render(<App />);

  const status = screen.getByRole("status");
  expect(status.textContent).toBe("Checking API…");
  expect(screen.getByRole("link", { name: "API documentation" }).getAttribute("href"))
    .toBe("/api/docs");
  expect(fetchHealth).toHaveBeenCalledWith("/api/health", expect.anything());
  await within(status).findByText("API online");
});

test("shows the API as unavailable when the server returns an error", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 503 })));

  render(<App />);

  await within(screen.getByRole("status")).findByText("API unavailable");
});

test("shows the API as unavailable when the network request fails", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));

  render(<App />);

  await within(screen.getByRole("status")).findByText("API unavailable");
});

test("registers a new account directly from the landing page", async () => {
  const fetchApi = vi.fn().mockImplementation(async (path) => {
    if (path === "/api/auth/me") return Response.json({ detail: "Sign in to continue." }, { status: 401 });
    if (path === "/api/auth/register") return Response.json({ id: 2, email: "alice@example.com" }, { status: 201 });
    return new Response(null, { status: 200 });
  });
  vi.stubGlobal("fetch", fetchApi);

  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Register" }));
  fireEvent.change(await screen.findByLabelText("Display name"), { target: { value: "Alice" } });
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "alice@example.com" } });
  const password = screen.getByLabelText("Password");
  expect(password.minLength).toBe(6);
  fireEvent.change(password, { target: { value: "abc123" } });
  fireEvent.click(screen.getByRole("button", { name: "Create account" }));

  await screen.findByText("Account created. Sign in to continue.");
  expect(screen.getByLabelText("Email").value).toBe("alice@example.com");
  expect(fetchApi).toHaveBeenCalledWith("/api/auth/register", expect.objectContaining({
    method: "POST",
    body: JSON.stringify({
      display_name: "Alice",
      email: "alice@example.com",
      password: "abc123",
    }),
  }));
});

test("signs in and signs out", async () => {
  const fetchApi = vi.fn().mockImplementation(async (path) => {
    if (path === "/api/auth/me") return Response.json({ detail: "Sign in to continue." }, { status: 401 });
    if (path === "/api/auth/login") return Response.json({ id: 2, email: "alice@example.com", display_name: "Alice" });
    if (path === "/api/projects") return Response.json([]);
    if (path === "/api/invitations") return Response.json([]);
    return new Response(null, { status: path === "/api/auth/logout" ? 204 : 200 });
  });
  vi.stubGlobal("fetch", fetchApi);

  render(<App />);
  const email = await screen.findByLabelText("Email");
  fireEvent.change(email, { target: { value: "alice@example.com" } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "abc123" } });
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

  await screen.findByText("Signed in as Alice.");
  expect(fetchApi).toHaveBeenCalledWith("/api/auth/login", expect.objectContaining({
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Laban-Request": "1" },
    body: JSON.stringify({ email: "alice@example.com", password: "abc123" }),
  }));
  fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
  await screen.findByRole("button", { name: "Sign in" });
  expect(fetchApi).toHaveBeenCalledWith("/api/auth/logout", expect.objectContaining({ method: "POST" }));
});

test("restores the session and saves account changes", async () => {
  const fetchApi = vi.fn().mockImplementation(async (path, options) => {
    if (path === "/api/auth/me" && options.method === "PATCH") {
      return Response.json({ id: 2, email: "new@example.com", display_name: "Al" });
    }
    if (path === "/api/auth/me") {
      return Response.json({ id: 2, email: "alice@example.com", display_name: "Alice" });
    }
    if (path === "/api/projects") return Response.json([]);
    if (path === "/api/invitations") return Response.json([]);
    return new Response(null, { status: 200 });
  });
  vi.stubGlobal("fetch", fetchApi);

  render(<App />);
  await screen.findByText("Signed in as Alice.");
  fireEvent.click(screen.getByRole("button", { name: "Account" }));
  fireEvent.change(screen.getByLabelText("Display name"), { target: { value: "Al" } });
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "new@example.com" } });
  fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "abc123" } });
  fireEvent.click(screen.getByRole("button", { name: "Save account" }));

  await screen.findByText("Account saved.");
  expect(screen.queryByLabelText("Current password")).toBeNull();
  expect(fetchApi).toHaveBeenCalledWith("/api/auth/me", expect.objectContaining({
    method: "PATCH",
    body: JSON.stringify({ display_name: "Al", email: "new@example.com", current_password: "abc123" }),
  }));
});

test("refreshes invitations after a Socket.IO event and opens access after acceptance", async () => {
  let pending = [];
  let projects = [];
  const fetchApi = vi.fn().mockImplementation(async (path, options) => {
    if (path === "/api/auth/me") {
      return Response.json({ id: 2, email: "alice@example.com", display_name: "Alice" });
    }
    if (path === "/api/invitations") return Response.json(pending);
    if (path === "/api/projects") return Response.json(projects);
    if (path === "/api/projects/23/boards") return Response.json([]);
    if (path === "/api/invitations/8" && options.method === "PATCH") {
      pending = [];
      projects = [{ id: 23, name: "Shared work", role: "member" }];
      return new Response(null, { status: 204 });
    }
    return new Response(null, { status: 200 });
  });
  vi.stubGlobal("fetch", fetchApi);

  render(<App />);
  pending = [{ id: 8, project_id: 23, project_name: "Shared work", inviter_name: "Bob" }];
  await screen.findByRole("button", { name: "Account", exact: true });
  act(() => socket.callbacks.get("connect")());
  fireEvent.click(await screen.findByRole("button", { name: "Invitations (1 pending)" }));
  await screen.findByText("Invited by Bob");
  const inbox = within(screen.getByRole("region", { name: "Invitations" }));
  fireEvent.click(inbox.getByRole("button", { name: "Accept" }));
  await screen.findByRole("button", { name: "Shared work" });
  expect(fetchApi).toHaveBeenCalledWith("/api/invitations/8", expect.objectContaining({
    method: "PATCH",
    body: JSON.stringify({ status: "accepted" }),
  }));
  await screen.findByText("No pending invitations.");
  pending = [{ id: 9, project_id: 24, project_name: "Another project", inviter_name: "Sam" }];
  act(() => socket.callbacks.get("invitations:changed")({ membershipChanged: false }));
  await screen.findByText("Invited by Sam");
});

test("refreshes boards after project events and catches up after reconnecting", async () => {
  const original = { id: 31, project_id: 23, name: "This week", columns: [] };
  const boards = [original];
  const boardsPath = "/api/projects/23/boards";
  const fetchApi = vi.fn().mockImplementation(async (path) => {
    if (path === "/api/auth/me") return Response.json({ id: 2, display_name: "Alice" });
    if (path === "/api/projects") return Response.json([{ id: 23, name: "Shared work", role: "member" }]);
    if (path === "/api/invitations") return Response.json([]);
    if (path === boardsPath) return Response.json(boards);
    return new Response(null, { status: 200 });
  });
  vi.stubGlobal("fetch", fetchApi);

  render(<App />);
  await screen.findByRole("region", { name: "This week" });
  const receive = socket.callbacks.get("boards:created");
  const boardLoads = () => fetchApi.mock.calls.filter(([path]) => path === boardsPath).length;
  const initialLoads = boardLoads();

  act(() => receive({ projectId: 24, boardId: 99 }));
  expect(boardLoads()).toBe(initialLoads);

  boards.push({ ...original, id: 32, name: "Next week" });
  act(() => receive({ projectId: 23, boardId: 32 }));
  await screen.findByRole("button", { name: "Next week" });
  expect(screen.getByRole("region", { name: "This week" })).toBeTruthy();

  boards[0] = { ...original, columns: [{ id: 1, name: "Review" }] };
  act(() => socket.callbacks.get("boards:updated")({ projectId: 23, boardId: 31 }));
  await within(screen.getByRole("region", { name: "This week" })).findByRole("heading", { name: "Review" });

  boards.push({ ...original, id: 33, name: "Later" });
  act(() => socket.callbacks.get("connect")());
  await screen.findByRole("button", { name: "Later" });
  expect(screen.getAllByRole("button", { name: "Next week" })).toHaveLength(1);
});

test("shows remote column additions and removals in open settings while preserving an edited draft", async () => {
  const boardsPath = "/api/projects/23/boards";
  let board = {
    id: 31, project_id: 23, name: "This week", settings_version: "original",
    columns: [{ id: 1, name: "Queue" }, { id: 2, name: "Review" }],
  };
  vi.stubGlobal("fetch", vi.fn().mockImplementation(async (path) => {
    if (path === "/api/auth/me") return Response.json({ id: 2, display_name: "Alice" });
    if (path === "/api/projects") return Response.json([{ id: 23, name: "Shared work", role: "owner" }]);
    if (path === "/api/invitations") return Response.json([]);
    if (path === boardsPath) return Response.json([board]);
    return new Response(null, { status: 200 });
  }));

  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Board settings" }));
  expect(screen.getByLabelText("Column 2 name").value).toBe("Review");

  board = {
    ...board, settings_version: "remote-change",
    columns: [{ id: 1, name: "Queue" }, { id: 3, name: "Done" }, { id: 4, name: "Archive" }],
  };
  const update = { projectId: 23, boardId: 31 };
  await act(async () => socket.callbacks.get("boards:updated")(update));
  expect(screen.getAllByRole("textbox", { name: /Column \d+ name/ }).map((input) => input.value))
    .toEqual(["Queue", "Done", "Archive"]);

  fireEvent.click(screen.getByRole("button", { name: "Add column" }));
  fireEvent.change(screen.getByLabelText("Column 4 name"), { target: { value: "Draft" } });
  board = { ...board, settings_version: "latest", columns: [{ id: 5, name: "Published" }] };
  await act(async () => socket.callbacks.get("boards:updated")(update));
  expect(screen.getByLabelText("Column 4 name").value).toBe("Draft");
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.getByRole("heading", { name: "Published" })).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Archive" })).toBeNull();
});

test("a board creation event during a save cannot overwrite the saved board with an older list", async () => {
  const board = { id: 31, project_id: 23, name: "This week", columns: [] };
  const boardsPath = "/api/projects/23/boards";
  let boardReads = 0;
  let finishSave;
  let finishOlderRead;
  let olderReadSignal;
  vi.stubGlobal("fetch", vi.fn().mockImplementation(async (path, options) => {
    if (path === "/api/auth/me") return Response.json({ id: 2, display_name: "Alice" });
    if (path === "/api/projects") return Response.json([{ id: 23, name: "Shared work", role: "owner" }]);
    if (path === "/api/invitations") return Response.json([]);
    if (path !== boardsPath) return new Response(null, { status: 200 });
    if (options.method === "POST") {
      return await new Promise((resolve) => { finishSave = resolve; });
    }
    boardReads += 1;
    if (boardReads === 1) return Response.json([]);
    if (boardReads === 2) {
      olderReadSignal = options.signal;
      return await new Promise((resolve) => { finishOlderRead = resolve; });
    }
    return Response.json([board]);
  }));

  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "New board" }));
  fireEvent.change(screen.getByLabelText("Board name"), { target: { value: "This week" } });
  fireEvent.click(screen.getByRole("button", { name: "Create board" }));
  act(() => socket.callbacks.get("boards:created")({ projectId: 23, boardId: 31 }));

  await act(async () => finishSave(Response.json(board, { status: 201 })));
  expect(olderReadSignal.aborted).toBe(true);
  await act(async () => finishOlderRead(Response.json([])));
  expect(screen.getByRole("region", { name: "This week" })).toBeTruthy();
  expect(screen.getAllByRole("button", { name: "This week" })).toHaveLength(1);
});

test("a role downgrade closes board settings while keeping cards accessible", async () => {
  let role = "owner";
  const board = { id: 31, project_id: 23, name: "Weekly", columns: [{ id: 1, name: "Queue" }] };
  vi.stubGlobal("fetch", vi.fn(async (path) => {
    if (path === "/api/auth/me") return Response.json({ id: 2, display_name: "Alice" });
    if (path === "/api/projects") return Response.json([{ id: 23, name: "Work", role }]);
    if (path === "/api/projects/23/boards") return Response.json([board]);
    return Response.json([]);
  }));

  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Board settings" }));
  expect(screen.getByLabelText("Background image")).toBeTruthy();
  role = "member";
  await act(async () => socket.callbacks.get("projects:updated")({ projectId: 23 }));
  expect(screen.queryByRole("button", { name: "New board" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Board settings" })).toBeNull();
  expect(screen.queryByLabelText("Background image")).toBeNull();
  expect(screen.queryByLabelText("Board theme")).toBeNull();
  expect(screen.queryByRole("button", { name: "Project settings" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Kanban" }));
  expect(screen.getByText("+ Add card")).toBeTruthy();
});
