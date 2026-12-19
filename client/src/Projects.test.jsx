import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

import Projects from "./Projects.jsx";

const owner = { id: 7, display_name: "Alice", email: "alice@example.com", role: "owner" };
const member = { id: 8, display_name: "Bob", email: "bob@example.com", role: "member" };
const ownedProject = { id: 23, name: "Shared work", role: "owner" };

afterEach(() => {
  window.history.replaceState(null, "", "/");
  cleanup();
  vi.unstubAllGlobals();
});

test("creates a project and opens its owner settings", async () => {
  const projects = [];
  const fetchApi = vi.fn().mockImplementation(async (path, options) => {
    if (path === "/api/projects" && options.method === "POST") {
      projects.push(ownedProject);
      return Response.json(ownedProject, { status: 201 });
    }
    if (path === "/api/projects") return Response.json(projects);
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
  fireEvent.click(screen.getByRole("button", { name: "Project settings" }));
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
    if (path === "/api/projects") return Response.json([ownedProject, memberProject]);
    return Response.json(path === "/api/projects/23/members" ? [owner] : []);
  }));

  render(<Projects accountId={owner.id} />);
  fireEvent.click(await screen.findByRole("button", { name: "Project settings" }));
  fireEvent.click(screen.getByRole("button", { name: "Team project" }));

  const project = within(screen.getByRole("region", { name: "Team project" }));
  expect(screen.queryByRole("button", { name: "Project settings" })).toBeNull();
  expect(await project.findByText("No boards yet.")).toBeTruthy();
  expect(project.queryByRole("heading", { name: "Project settings" })).toBeNull();
  expect(project.queryByRole("heading", { name: "Project access" })).toBeNull();
});

test("changes a project member's role and confirms access removal", async () => {
  const fetchApi = vi.fn().mockImplementation(async (path) => {
    if (path === "/api/projects") return Response.json([ownedProject]);
    if (path === "/api/projects/23/boards") return Response.json([]);
    if (path === "/api/projects/23/members") return Response.json([owner, member]);
    if (path === "/api/projects/23/invitations") return Response.json([]);
    return new Response(null, { status: 204 });
  });
  vi.stubGlobal("fetch", fetchApi);

  render(<Projects accountId={owner.id} />);
  fireEvent.click(await screen.findByRole("button", { name: "Project settings" }));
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

test("sends and revokes an invitation from project settings", async () => {
  let invitations = [];
  const fetchApi = vi.fn().mockImplementation(async (path, options) => {
    if (path === "/api/projects") return Response.json([ownedProject]);
    if (path === "/api/projects/23/boards") return Response.json([]);
    if (path === "/api/projects/23/members") return Response.json([owner]);
    if (path === "/api/projects/23/invitations" && options.method === "POST") {
      invitations = [{ id: 9, recipient_name: "Bob", recipient_email: "bob@example.com" }];
      return Response.json(invitations[0], { status: 201 });
    }
    if (path === "/api/projects/23/invitations") return Response.json(invitations);
    if (path === "/api/projects/23/invitations/9" && options.method === "DELETE") {
      invitations = [];
      return new Response(null, { status: 204 });
    }
    return new Response(null, { status: 404 });
  });
  vi.stubGlobal("fetch", fetchApi);

  render(<Projects accountId={owner.id} />);
  fireEvent.click(await screen.findByRole("button", { name: "Project settings" }));
  fireEvent.change(await screen.findByLabelText("Account email"), { target: { value: "bob@example.com" } });
  fireEvent.click(screen.getByRole("button", { name: "Send invitation" }));
  await screen.findByText("bob@example.com");
  expect(fetchApi).toHaveBeenCalledWith("/api/projects/23/invitations", expect.objectContaining({
    method: "POST",
    body: JSON.stringify({ email: "bob@example.com" }),
  }));
  fireEvent.click(screen.getByRole("button", { name: "Revoke invitation" }));
  await screen.findByText("No pending project invitations.");
  expect(fetchApi).toHaveBeenCalledWith("/api/projects/23/invitations/9", expect.objectContaining({ method: "DELETE" }));
});

test("saves a project theme and background, with independent board overrides", async () => {
  const key = "a".repeat(32);
  const other = "b".repeat(32);
  const fetchApi = vi.fn(async (path, options) => {
    if (path === "/api/projects") return Response.json([ownedProject]);
    if (path === "/api/projects/23/appearance") {
      return Response.json({ ...ownedProject, theme: "clay", background_image_key: key });
    }
    if (path === "/api/projects/23/boards") return Response.json([
      { id: 31, name: "Weekly", project_id: 23, columns: [] },
      { id: 32, name: "Personal", project_id: 23, columns: [], theme: "slate", background_image_key: other },
    ]);
    return Response.json([]);
  });
  vi.stubGlobal("fetch", fetchApi);
  render(<Projects accountId={owner.id} />);
  fireEvent.click(await screen.findByRole("button", { name: "Project settings" }));
  fireEvent.change(screen.getByLabelText("Project theme"), { target: { value: "clay" } });
  const input = screen.getByLabelText("Background image");
  fireEvent.change(input, { target: { files: [new File(["bad"], "bad.svg", { type: "image/svg+xml" })] } });
  expect(screen.getByRole("alert").textContent).toContain("JPEG");
  fireEvent.change(input, { target: { files: [new File(["data"], "sky.jpg", { type: "image/jpeg" })] } });
  await screen.findByText("Remove background");
  fireEvent.click(screen.getByText("Save appearance"));
  await screen.findByText("Appearance saved");
  expect(fetchApi).toHaveBeenCalledWith("/api/projects/23/appearance", expect.objectContaining({
    method: "PUT", body: JSON.stringify({ theme: "clay", background_image_key: null, background_upload: btoa("data") }),
  }));
  fireEvent.click(screen.getByText("Back to board"));
  const weekly = await screen.findByRole("region", { name: "Weekly" });
  expect(weekly.dataset.theme).toBe("clay");
  expect(weekly.style.getPropertyValue("--background-image")).toContain("/api/projects/23/backgrounds/" + key);
  fireEvent.click(screen.getByRole("button", { name: "Personal" }));
  const personal = screen.getByRole("region", { name: "Personal" });
  expect(personal.dataset.theme).toBe("slate");
  expect(personal.style.getPropertyValue("--background-image")).toContain(other);
  fireEvent.click(screen.getByText("Board settings"));
  fireEvent.click(screen.getByText("Use project background"));
  expect(document.querySelector(".appearance-preview").style.getPropertyValue("--background-image")).toContain(key);
});
