import { useEffect, useState } from "react";

import Boards, { BoardNavigation, useBoards } from "./Boards.jsx";
import ProjectSettings from "./ProjectSettings.jsx";
import { api } from "./api.js";

function sortProjects(projects) {
  return [...projects].sort((first, second) => first.name.localeCompare(second.name) || first.id - second.id);
}

export default function Projects({
  accountId, invitationRevision = 0, membershipRevision = 0, boardRevisions = {},
  pageContent, onShowWorkspace,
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
      onShowWorkspace?.();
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
    <ProjectWorkspace key={selected?.id ?? "empty"} selected={selected} projects={projects}
      onSelect={setSelectedId} accountId={accountId} invitationRevision={invitationRevision}
      membershipRevision={membershipRevision} boardRevision={boardRevisions[selected?.id]}
      onProjectUpdated={updateProject} onAccessRemoved={() => removeProject(selected.id)}
      pageContent={pageContent} onShowWorkspace={onShowWorkspace}>
      {projects && (
        <details className="project-create" open={projects.length === 0}>
          <summary><span aria-hidden="true">+</span> New project</summary>
          <form aria-label="Create project" className="grid gap-2" onSubmit={createProject}>
            <label className="grid gap-1">
              Project name
              <input className="field" name="name" maxLength={100} required />
            </label>
            {createError && <p role="alert">{createError}</p>}
            <button className="button button-primary justify-self-start" disabled={creating}>Create project</button>
          </form>
        </details>
      )}
      {loadError && (
        <div className="project-load-error">
          <p role="alert">{loadError}</p>
          <button className="text-button mt-2" onClick={() => {
            setLoadError("");
            setLoadAttempt((current) => current + 1);
          }}>Retry loading projects</button>
        </div>
      )}
    </ProjectWorkspace>
  );
}

function ProjectWorkspace({
  selected, projects, onSelect, accountId, invitationRevision, membershipRevision, boardRevision,
  onProjectUpdated, onAccessRemoved, pageContent, onShowWorkspace, children,
}) {
  const [showProjectSettings, setShowProjectSettings] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const workspace = useBoards({ projectId: selected?.id, revision: boardRevision, membershipRevision });
  const showSettings = showProjectSettings && selected?.role === "owner";

  return (
    <div className="workspace-layout">
      <aside className="project-sidebar" aria-labelledby="projects-title">
        <h2 id="projects-title">Projects</h2>
        <nav aria-label="Your projects">
          <ul className="project-list">
            {projects?.map((project) => {
              const active = selected?.id === project.id;
              const expanded = active && !collapsed;

              return (
                <li key={project.id}>
                  <button className="project-disclosure" aria-expanded={expanded}
                    aria-controls={expanded ? "project-navigation" : undefined}
                    onClick={() => {
                      if (active && !pageContent) setCollapsed(!collapsed);
                      else {
                        onSelect(project.id);
                        setCollapsed(false);
                        onShowWorkspace?.();
                      }
                    }}>
                    {project.name}
                  </button>
                  {expanded && (
                    <div id="project-navigation" className="project-links">
                      {project.role === "owner" && (
                        <button aria-current={showSettings && !pageContent ? "page" : undefined}
                          onClick={() => {
                            setShowProjectSettings(true);
                            onShowWorkspace?.();
                          }}>Project settings</button>
                      )}
                      <BoardNavigation workspace={workspace} active={!showSettings && !pageContent}
                        onOpen={(id) => {
                          workspace.openBoard(id);
                          setShowProjectSettings(false);
                          onShowWorkspace?.();
                        }} />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </nav>
        {children}
      </aside>
      <main id="workspace" className="workspace-content">
        {pageContent ?? (selected ? (
          showSettings ? (
            <section aria-labelledby="project-settings-page">
              <header className="workspace-hero">
                <div>
                  <p className="muted">{selected.name}</p>
                  <h2 id="project-settings-page">Project settings</h2>
                </div>
                <button className="button" onClick={() => {
                  setShowProjectSettings(false);
                  workspace.setPanel(null);
                }}>Back to board</button>
              </header>
              <ProjectSettings project={selected} accountId={accountId} invitationRevision={invitationRevision}
                membershipRevision={membershipRevision} onProjectUpdated={onProjectUpdated}
                onAccessRemoved={onAccessRemoved} />
            </section>
          ) : (
            <Boards projectName={selected.name} workspace={workspace} />
          )
        ) : (
          <section className="workspace-hero" aria-labelledby="empty-workspace-title">
            <div>
              <h2 id="empty-workspace-title">{projects ? "No projects yet." : "Projects"}</h2>
              {projects && <p className="muted">Create a project to start organizing boards.</p>}
            </div>
          </section>
        ))}
      </main>
    </div>
  );
}
