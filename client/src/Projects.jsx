import { useEffect, useState } from "react";

import Boards from "./Boards.jsx";
import ProjectSettings from "./ProjectSettings.jsx";
import { api } from "./api.js";

function sortProjects(projects) {
  return [...projects].sort((first, second) => first.name.localeCompare(second.name) || first.id - second.id);
}

export default function Projects({
  accountId, invitationRevision = 0, membershipRevision = 0, boardRevisions = {},
}) {
  const [projects, setProjects] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [createError, setCreateError] = useState("");
  const [creating, setCreating] = useState(false);
  const selected = projects?.find((project) => project.id === selectedId) ?? projects?.[0];

  useEffect(() => {
    const controller = new AbortController();

    async function loadProjects() {
      try {
        const data = await api("/projects", { signal: controller.signal });
        if (!controller.signal.aborted) {
          setProjects(sortProjects(data));
          setLoadError("");
        }
      } catch (error) {
        if (!controller.signal.aborted) setLoadError(error.message);
      }
    }

    loadProjects();
    return () => controller.abort();
  }, [loadAttempt, membershipRevision]);

  async function createProject(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    setCreateError("");
    setCreating(true);
    try {
      const project = await api("/projects", { method: "POST", data });
      setProjects((current) => sortProjects([...current.filter((entry) => entry.id !== project.id), project]));
      setSelectedId(project.id);
      setLoadAttempt((current) => current + 1);
      form.reset();
    } catch (error) {
      setCreateError(error.message);
    } finally {
      setCreating(false);
    }
  }

  function updateProject(updated) {
    setProjects((current) => sortProjects(current.map((project) => project.id === updated.id ? updated : project)));
  }

  function removeProject(id) {
    setProjects((current) => current.filter((project) => project.id !== id));
  }

  return (
    <section className="mt-8 grid gap-8 md:grid-cols-[14rem_1fr]" aria-label="Projects">
      <aside className="space-y-4">
        <nav aria-label="Your projects">
          <h2 className="mb-2 text-xl font-semibold">Projects</h2>
          {loadError && (
            <>
              <p role="alert">{loadError}</p>
              <button className="mt-2 underline" onClick={() => {
                setLoadError("");
                setLoadAttempt((current) => current + 1);
              }}>
                Retry loading projects
              </button>
            </>
          )}
          {projects === null && !loadError && <p>Loading projects…</p>}
          {projects?.length === 0 && <p className="text-slate-600">No projects yet.</p>}
          {projects?.length > 0 && (
            <ul className="grid gap-1">
              {projects.map((project) => (
                <li key={project.id}>
                  <button
                    className="w-full break-words rounded px-3 py-2 text-left hover:bg-slate-100 aria-pressed:bg-slate-100 aria-pressed:font-semibold"
                    aria-pressed={project.id === selected?.id}
                    onClick={() => setSelectedId(project.id)}
                  >
                    {project.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </nav>
        {projects && (
          <form aria-label="Create project" className="grid gap-2" onSubmit={createProject}>
            <label className="grid gap-1">
              Project name
              <input className="rounded border border-slate-400 p-2" name="name" maxLength={100} required />
            </label>
            {createError && <p role="alert">{createError}</p>}
            <button className="justify-self-start rounded bg-slate-900 px-4 py-2 text-white" disabled={creating}>
              Create project
            </button>
          </form>
        )}
      </aside>
      {selected && (
        <section aria-labelledby="selected-project" className="min-w-0">
          <h2 id="selected-project" className="break-words text-2xl font-semibold">{selected.name}</h2>
          <p className="mt-1 capitalize text-slate-600">{selected.role}</p>
          <Boards key={selected.id} projectId={selected.id}
            revision={boardRevisions[selected.id]} membershipRevision={membershipRevision} />
          {selected.role === "owner" && (
            <ProjectSettings
              key={selected.id}
              project={selected}
              accountId={accountId}
              invitationRevision={invitationRevision}
              membershipRevision={membershipRevision}
              onProjectUpdated={updateProject}
              onAccessRemoved={() => removeProject(selected.id)}
            />
          )}
        </section>
      )}
    </section>
  );
}
