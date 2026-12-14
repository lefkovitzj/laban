import { useEffect, useRef, useState } from "react";

import BoardForm from "./BoardForm.jsx";
import { api } from "./api.js";

export default function Boards({ projectId, revision = 0, membershipRevision = 0 }) {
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
  }, [path, loadAttempt, revision, membershipRevision]);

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

  return (
    <section aria-labelledby="project-boards-title" className="mt-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="project-boards-title" className="text-xl font-semibold">Boards</h3>
        {boards && panel !== "create" && (
          <button className="rounded border border-slate-400 px-3 py-2" disabled={saving}
            onClick={() => setPanel("create")}>New board</button>
        )}
      </div>
      {loadError && (
        <div className="mt-3">
          <p role="alert">{loadError}</p>
          <button className="mt-2 underline" onClick={() => {
            setLoadError("");
            setLoadAttempt((current) => current + 1);
          }}>Retry loading boards</button>
        </div>
      )}
      {boards === null && !loadError && <p className="mt-3 text-slate-600">Loading boards…</p>}
      {boards?.length === 0 && panel !== "create" && <p className="mt-3 text-slate-600">No boards yet.</p>}
      {boards?.length > 0 && (
        <nav aria-label="Project boards" className="mt-3 flex flex-wrap gap-2">
          {boards.map((entry) => (
            <button key={entry.id} type="button" disabled={saving} aria-pressed={entry.id === board.id && panel !== "create"}
              className="max-w-full break-words rounded border border-slate-300 px-3 py-2 aria-pressed:border-slate-900 aria-pressed:bg-slate-900 aria-pressed:text-white"
              onClick={() => {
                if (entry.id !== board.id || panel === "create") setPanel(null);
                setSelectedId(entry.id);
              }}>{entry.name}</button>
          ))}
        </nav>
      )}
      {panel === "create" ? (
        <div className="mt-4 rounded border border-slate-200 p-4">
          <h4 className="mb-3 font-semibold">Create board</h4>
          <BoardForm onSave={saveBoard} onCancel={() => setPanel(null)} saving={saving} />
        </div>
      ) : board && (
        <section className="mt-4 rounded border border-slate-200 p-4" aria-labelledby="active-board-title">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 id="active-board-title" className="min-w-0 break-words text-lg font-semibold">{board.name}</h4>
            {panel !== "settings" && (
              <button className="rounded border border-slate-400 px-3 py-2"
                onClick={() => setPanel("settings")}>Board settings</button>
            )}
          </div>
          {panel === "settings" ? (
            <div className="mt-3">
              <BoardForm key={board.id} board={board} saving={saving} onCancel={() => setPanel(null)}
                onReload={() => {
                  setPanel(null);
                  setLoadAttempt((current) => current + 1);
                }}
                onSave={(data) => saveBoard(data, board.id)} />
            </div>
          ) : (
            <ol aria-label="Board columns" className="mt-3 grid auto-cols-[minmax(9rem,1fr)] grid-flow-col gap-2 overflow-x-auto pb-2">
              {board.columns.map((column) => (
                <li key={column.id} className="min-h-24 min-w-0 rounded bg-slate-100 p-3">
                  <h5 className="break-words font-medium">{column.name}</h5>
                  {column.is_workflow_start && <p className="mt-1 text-xs text-slate-600">Workflow start</p>}
                  {column.is_completion && <p className="mt-1 text-xs text-slate-600">Completion</p>}
                </li>
              ))}
            </ol>
          )}
        </section>
      )}
    </section>
  );
}
