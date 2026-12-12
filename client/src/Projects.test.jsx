import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

import Projects from "./Projects.jsx";

const owner = { id: 7, display_name: "Alice", email: "alice@example.com", role: "owner" };
const member = { id: 8, display_name: "Bob", email: "bob@example.com", role: "member" };
const ownedProject = { id: 23, name: "Shared work", role: "owner" };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test("creates a project and opens its owner settings", async () => {
  const fetchApi = vi.fn().mockImplementation(async (path, options) => {
    if (path === "/api/projects" && options.method === "POST") {
      return Response.json(ownedProject, { status: 201 });
    }
    if (path === "/api/projects/23/members") return Response.json([owner]);
    return Response.json([]);
  });
  vi.stubGlobal("fetch", fetchApi);

  render(<Projects accountId={owner.id} />);
  await screen.findByText("No projects yet.");
  const create = within(screen.getByRole("form", { name: "Create project" }));
  fireEvent.change(create.getByLabelText("Project name"), { target: { value: "Shared work" } });
  fireEvent.click(create.getByRole("button", { name: "Create project" }));

  await screen.findByRole("heading", { name: "Shared work" });
  expect(screen.getByRole("heading", { name: "Project settings" })).toBeTruthy();
  await screen.findByText("The project must have at least one owner.");
  expect(fetchApi).toHaveBeenCalledWith("/api/projects", expect.objectContaining({
    method: "POST",
    body: JSON.stringify({ name: "Shared work" }),
  }));
});

test("switches projects and only shows settings for owners", async () => {
  const memberProject = { id: 24, name: "Team project", role: "member" };
  vi.stubGlobal("fetch", vi.fn().mockImplementation(async (path) => {
    return path === "/api/projects" ? Response.json([ownedProject, memberProject]) : Response.json([owner]);
  }));

  render(<Projects accountId={owner.id} />);
  await screen.findByRole("heading", { name: "Project settings" });
  fireEvent.click(screen.getByRole("button", { name: "Team project" }));

  const project = within(screen.getByRole("region", { name: "Team project" }));
  expect(project.getByText("member")).toBeTruthy();
  expect(project.queryByRole("heading", { name: "Project settings" })).toBeNull();
  expect(project.queryByRole("heading", { name: "Project access" })).toBeNull();
});

test("changes a project member's role and confirms access removal", async () => {
  const fetchApi = vi.fn().mockImplementation(async (path) => {
    if (path === "/api/projects") return Response.json([ownedProject]);
    if (path === "/api/projects/23/members") return Response.json([owner, member]);
    return new Response(null, { status: 204 });
  });
  vi.stubGlobal("fetch", fetchApi);

  render(<Projects accountId={owner.id} />);
  const bob = () => within(screen.getByText("Bob").closest("li"));
  await screen.findByText("Bob");
  fireEvent.change(bob().getByLabelText("Role"), { target: { value: "owner" } });
  fireEvent.click(bob().getByRole("button", { name: "Save role" }));

  await bob().findByText("owner");
  expect(fetchApi).toHaveBeenCalledWith("/api/projects/23/members/8", expect.objectContaining({
    method: "PATCH",
    body: JSON.stringify({ role: "owner" }),
  }));
  fireEvent.click(bob().getByRole("button", { name: "Remove access" }));
  expect(fetchApi).not.toHaveBeenCalledWith("/api/projects/23/members/8", expect.objectContaining({
    method: "DELETE",
  }));
  fireEvent.click(bob().getByRole("button", { name: "Confirm removal" }));
  await screen.findByText("The project must have at least one owner.");
  expect(screen.queryByText("Bob")).toBeNull();
  expect(fetchApi).toHaveBeenCalledWith("/api/projects/23/members/8", expect.objectContaining({
    method: "DELETE",
  }));
});
