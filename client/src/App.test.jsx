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
    if (path === "/api/auth/register") return Response.json({ id: 2 }, { status: 201 });
    return new Response(null, { status: 200 });
  });
  vi.stubGlobal("fetch", fetchApi);

  render(<App />);
  fireEvent.click(screen.getByRole("button", { name: "Register" }));
  fireEvent.change(await screen.findByLabelText("Display name"), { target: { value: "Alice" } });
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "alice@example.com" } });
  const password = screen.getByLabelText("Password");
  expect(password.minLength).toBe(6);
  fireEvent.change(password, { target: { value: "abc123" } });
  fireEvent.click(screen.getByRole("button", { name: "Create account" }));

  await screen.findByText("Account created.");
  expect(fetchApi).toHaveBeenCalledWith("/api/auth/register", expect.objectContaining({
    method: "POST",
    body: JSON.stringify({
      display_name: "Alice",
      email: "alice@example.com",
      password: "abc123",
    }),
  }));
});
