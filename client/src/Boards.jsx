import { useEffect, useRef, useState } from "react";

import Cards, { Activity } from "./Cards.jsx";
import BoardForm from "./BoardForm.jsx";
import { workspacePath } from "./useWorkspaceRoute.js";
import { api } from "./api.js";

export function useBoards({ projectId, route, revision = 0, membershipRevision = 0 }) {
  const [boards, setBoards] = useState(null);
  const [selectedId, setSelectedId] = useState(route?.boardId ?? null);
  const [loadError, setLoadError] = useState("");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [panel, setPanel] = useState(route?.view ?? null);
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

  function reload() {
    setLoadError("");
    setPanel(route?.view ?? null);
    setLoadAttempt((current) => current + 1);
  }

  return { boards, board, route, missingBoard, loadError, panel, setPanel, saving, saveBoard, openBoard, reload };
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

export default function Boards({ projectName, workspace, accountId }) {
  const { boards, board, route, missingBoard, openBoard, loadError, panel, setPanel, saving, saveBoard, reload } = workspace;
  const creating = panel === "create";
  const title = creating ? "Create board" : board?.name ?? projectName;

  return (
    <section aria-labelledby="active-board-title">
      <header className="workspace-hero" data-theme={creating ? undefined : board?.theme}>
        <div className="min-w-0">
          {(board || creating) && <p className="muted">{projectName}</p>}
          <h2 id="active-board-title">{title}</h2>
        </div>
        {boards && !creating && (
          <button className="button button-primary" disabled={saving} onClick={() => setPanel("create")}>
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
          <BoardForm onSave={saveBoard} onCancel={() => setPanel(route?.view ?? null)} saving={saving} />
        </div>
      ) : board && (
        <>
          <nav className="workspace-tabs" aria-label="Board views">
            <button aria-current={panel === null ? "page" : undefined} disabled={saving}
              onClick={() => openBoard(board.id)}>Kanban</button>
            <button aria-current={panel === "scrum" ? "page" : undefined} disabled={saving}
              onClick={() => openBoard(board.id, "scrum")}>Scrum</button>
            <button aria-current={panel === "calendar" ? "page" : undefined} disabled={saving}
              onClick={() => openBoard(board.id, "calendar")}>Calendar</button>
            <button aria-current={panel === "timeline" ? "page" : undefined} disabled={saving}
              onClick={() => openBoard(board.id, "timeline")}>Timeline</button>
            <button aria-current={panel === "stats" ? "page" : undefined} disabled={saving}
              onClick={() => openBoard(board.id, "stats")}>Stats</button>
            <button aria-current={panel === "activity" ? "page" : undefined}
              onClick={() => setPanel("activity")}>Project activity</button>
            <button aria-current={panel === "settings" ? "page" : undefined} disabled={saving}
              onClick={() => setPanel("settings")}>Board settings</button>
          </nav>
          {panel === "settings" ? (
            <div className="surface">
              <BoardForm key={board.id} board={board} saving={saving} onCancel={() => setPanel(route?.view ?? null)}
                onReload={reload} onSave={(data) => saveBoard(data, board.id)} />
            </div>
          ) : panel === "activity" ? (
            <Activity board={board} />
          ) : (
            <Cards accountId={accountId} key={board.id} route={route} board={board} view={panel} />
          )}
        </>
      )}
    </section>
  );
}
