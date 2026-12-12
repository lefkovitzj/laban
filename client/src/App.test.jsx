import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import App from "./App.jsx";

afterEach(() => {
  cleanup();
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
