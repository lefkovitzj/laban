import { useEffect, useRef, useState } from "react";

import Cards, { Activity } from "./Cards.jsx";
import BoardForm from "./BoardForm.jsx";
import { api } from "./api.js";

export function useBoards({ projectId, revision = 0, membershipRevision = 0 }) {
  const [boards, setBoards] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [panel, setPanel] = useState(null);
  const [saving, setSaving] = useState(false);
  const boardLoad = useRef(null);
  const board = boards?.find((entry) => entry.id === selectedId) ?? boards?.[0];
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
      setSelectedId(updated.id);
      setPanel(null);
    } finally {
      setSaving(false);
    }
  }

  function openBoard(id) {
    setPanel(null);
    setSelectedId(id);
  }

  function reload() {
    setLoadError("");
    setPanel(null);
    setLoadAttempt((current) => current + 1);
  }

  return { boards, board, loadError, panel, setPanel, saving, saveBoard, openBoard, reload };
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
            aria-current={active && entry.id === board.id && panel !== "create" ? "page" : undefined}
            onClick={() => onOpen(entry.id)}>
            {entry.name}
          </button>
        ))}
      </nav>
    </details>
  );
}

export default function Boards({ projectName, workspace }) {
  const { boards, board, loadError, panel, setPanel, saving, saveBoard, reload } = workspace;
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
      {boards?.length === 0 && !creating && <p className="surface workspace-section muted">No boards yet.</p>}
      {creating ? (
        <div className="surface workspace-section">
          <BoardForm onSave={saveBoard} onCancel={() => setPanel(null)} saving={saving} />
        </div>
      ) : board && (
        <>
          <nav className="workspace-tabs" aria-label="Board views">
            <button aria-current={panel === null ? "page" : undefined} disabled={saving}
              onClick={() => setPanel(null)}>Kanban</button>
            <button aria-current={panel === "scrum" ? "page" : undefined} disabled={saving}
              onClick={() => setPanel("scrum")}>Scrum</button>
            <button aria-current={panel === "calendar" ? "page" : undefined} disabled={saving}
              onClick={() => setPanel("calendar")}>Calendar</button>
            <button aria-current={panel === "timeline" ? "page" : undefined} disabled={saving}
              onClick={() => setPanel("timeline")}>Timeline</button>
            <button aria-current={panel === "activity" ? "page" : undefined}
              onClick={() => setPanel("activity")}>Project activity</button>
            <button aria-current={panel === "settings" ? "page" : undefined} disabled={saving}
              onClick={() => setPanel("settings")}>Board settings</button>
          </nav>
          {panel === "settings" ? (
            <div className="surface">
              <BoardForm key={board.id} board={board} saving={saving} onCancel={() => setPanel(null)}
                onReload={reload} onSave={(data) => saveBoard(data, board.id)} />
            </div>
          ) : panel === "activity" ? (
            <Activity board={board} />
          ) : (
            <Cards key={board.id} board={board} view={panel} />
          )}
        </>
      )}
    </section>
  );
}
