import { useEffect, useRef, useState } from "react";

import { appearanceProps } from "./Appearance.jsx";
import Cards, { Activity } from "./Cards.jsx";
import { boardViews, enabledViews } from "./boardViews.js";
import BoardForm from "./BoardForm.jsx";
import { boardSettingsPath, workspacePath } from "./useWorkspaceRoute.js";
import { api } from "./api.js";

export function useBoards({ projectId, route, revision = 0, membershipRevision = 0 }) {
  const [boards, setBoards] = useState(null);
  const [selectedId, setSelectedId] = useState(route?.boardId ?? null);
  const [loadError, setLoadError] = useState("");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [panel, setPanel] = useState(route?.settings ? "settings" : route?.view ?? null);
  const [saving, setSaving] = useState(false);
  const boardLoad = useRef(null);
  const board = selectedId == null ? boards?.[0] : boards?.find((entry) => entry.id === selectedId);
  const missingBoard = boards && selectedId != null && !board;
  const path = `/projects/${projectId}/boards`;

  useEffect(() => {
    if (projectId == null) return;
    const controller = new AbortController();
    boardLoad.current = controller;

    async function loadBoards() {
      try {
        const data = await api(path, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setBoards(data);
        setLoadError("");
      } catch (error) {
        if (controller.signal.aborted) return;
        if ([401, 403, 404].includes(error.status)) {
          setBoards(null);
          setPanel(null);
        }
        setLoadError(error.message);
      } finally {
        if (boardLoad.current === controller) boardLoad.current = null;
      }
    }

    loadBoards();
    return () => controller.abort();
  }, [path, projectId, loadAttempt, revision, membershipRevision]);

  async function saveBoard(data, boardId = null) {
    setSaving(true);
    try {
      const updated = boardId === null
        ? await api(path, { method: "POST", data })
        : await api(`${path}/${boardId}/settings`, { method: "PUT", data });
      if (boardLoad.current) {
        // This request may have taken its snapshot before the save committed.
        boardLoad.current.abort();
        setLoadAttempt((current) => current + 1);
      }
      setBoards((current) => current && [...current.filter((entry) => entry.id !== updated.id), updated]
        .sort((first, second) => first.id - second.id));
      openBoard(updated.id);
    } finally {
      setSaving(false);
    }
  }

  function openBoard(id, view = null) {
    route?.navigate(workspacePath(projectId, id, null, view));
    setPanel(view);
    setSelectedId(id);
  }

  function leaveSettings() {
    if (route?.settings) route.navigate(workspacePath(projectId, route.boardId, null, route.view), true);
    setPanel(route?.view ?? null);
  }

  function reload() {
    setLoadError("");
    leaveSettings();
    setLoadAttempt((current) => current + 1);
  }

  return { boards, board, route, missingBoard, loadError, panel, setPanel, saving, saveBoard, openBoard, leaveSettings, reload };
}

export function BoardNavigation({ workspace, active, onOpen }) {
  const { boards, board, panel, saving } = workspace;
  if (!boards?.length) return null;

  return (
    <details className="board-navigation" open>
      <summary>Boards</summary>
      <nav aria-label="Project boards">
        {boards.map((entry) => (
          <button key={entry.id} type="button" disabled={saving}
            aria-current={active && entry.id === board?.id && panel !== "create" ? "page" : undefined}
            onClick={() => onOpen(entry.id)}>
            {entry.name}
          </button>
        ))}
      </nav>
    </details>
  );
}

export default function Boards({ project, workspace, accountId }) {
  const projectName = project.name;
  const { boards, board, route, missingBoard, openBoard, loadError, panel, setPanel, saving, saveBoard, leaveSettings, reload } = workspace;
  const owner = project.role === "owner";
  const views = enabledViews(project);
  const requested = panel ?? "kanban";
  const viewingBoard = Object.hasOwn(boardViews, requested);
  const active = views.includes(requested) ? requested : views[0];

  useEffect(() => {
    if (!board || !viewingBoard || active === requested) return;
    const view = active === "kanban" ? null : active;
    setPanel(view);
    route?.navigate(workspacePath(project.id, board.id, route.cardId, view), true);
  }, [board, viewingBoard, active, requested, route, project.id, setPanel]);

  const creating = owner && panel === "create";

  useEffect(() => {
    if (!owner && (route?.settings || panel === "settings" || panel === "create")) leaveSettings();
  }, [owner, panel, route?.settings, leaveSettings]);

  function openPanel(next) {
    if (next === "settings") {
      route.navigate(boardSettingsPath(project.id, board.id, route.view));
    } else if (route?.settings) {
      route.navigate(workspacePath(project.id, board.id, null, route.view));
    }
    setPanel(next);
  }
  const title = creating ? "Create board" : board?.name ?? projectName;

  return (
    <section {...appearanceProps(project, creating ? null : board)} aria-labelledby="active-board-title">
      <header className="workspace-hero" data-theme={creating ? project.theme : board?.theme ?? project.theme}>
        <div className="min-w-0">
          {(board || creating) && <p className="muted">{projectName}</p>}
          <h2 id="active-board-title">{title}</h2>
        </div>
        {owner && boards && !creating && (
          <button className="button button-primary" disabled={saving} onClick={() => openPanel("create")}>
            <span aria-hidden="true">+</span> New board
          </button>
        )}
      </header>
      {loadError && (
        <div className="surface workspace-section">
          <p role="alert">{loadError}</p>
          <button className="text-button mt-2" onClick={reload}>Retry loading boards</button>
        </div>
      )}
      {boards === null && !loadError && <p className="workspace-section muted">Loading boards…</p>}
      {missingBoard && !creating && <p role="alert">Board unavailable. Choose another board.</p>}
      {boards?.length === 0 && !missingBoard && !creating && <p className="surface workspace-section muted">No boards yet.</p>}
      {creating ? (
        <div className="surface workspace-section">
          <BoardForm project={project} onSave={saveBoard} onCancel={() => setPanel(route?.view ?? null)} saving={saving} />
        </div>
      ) : board && (
        <>
          <nav className="workspace-tabs" aria-label="Board views">
            {views.map((id) => (
              <button key={id} aria-current={viewingBoard && active === id ? "page" : undefined} disabled={saving}
                onClick={() => openBoard(board.id, id === "kanban" ? null : id)}>{boardViews[id]}</button>
            ))}
            <button aria-current={panel === "activity" ? "page" : undefined}
              onClick={() => openPanel("activity")}>Project activity</button>
            {owner && (
              <button aria-current={panel === "settings" ? "page" : undefined} disabled={saving}
                onClick={() => openPanel("settings")}>Board settings</button>
            )}
          </nav>
          {owner && panel === "settings" ? (
            <div className="surface">
              <BoardForm project={project} key={board.id} board={board} saving={saving} onCancel={leaveSettings}
                onReload={reload} onSave={(data) => saveBoard(data, board.id)} />
            </div>
          ) : panel === "activity" ? (
            <Activity board={board} />
          ) : (
            <Cards accountId={accountId} key={board.id} route={route} board={board} view={active} />
          )}
        </>
      )}
    </section>
  );
}
