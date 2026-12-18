import { useEffect, useRef, useState } from "react";

import { api } from "./api.js";

function useList(path, board) {
  const [items, setItems] = useState([]);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    api(path, { signal }).then((data) => {
      if (signal.aborted) return;
      setItems(data);
      setError("");
    }).catch((err) => {
      if (signal.aborted) return;
      if ([401, 403, 404].includes(err.status)) setItems([]);
      setError(err.message);
    });
    return () => controller.abort();
  }, [path, board, attempt]);
  const reload = () => setAttempt((value) => value + 1);
  return { items, reload, warning: error && (
    <p role="alert">{error} <button type="button" className="text-button" onClick={reload}>Retry</button></p>
  ) };
}

const fields = {
  title: "Title", description: "Description", status: "Status", position: "Position",
  start_date: "Start", due_date: "Due",
};

export function Activity({ board, cardId }) {
  const path = `/projects/${board.project_id}/activity`;
  const { items, warning } = useList(cardId ? `${path}?card_id=${cardId}` : path, board);
  return (
    <section className="activity">
      <h3 className="font-semibold">{cardId ? "History" : "Galeed · Project activity"}</h3>
      {warning}
      {!warning && !items.length && <p className="muted">No events yet.</p>}
      {items.map(({ id, before, after, actor, occurred_at, action }) => {
        const snapshot = after ?? before;
        const display = (record, key) => key === "position" ? record.position + 1 : record[key] || "—";
        return (
          <article key={id}>
            <p><strong>{actor}</strong> {action} {snapshot.title}</p>
            <small className="muted">{new Date(occurred_at).toLocaleString()} · {snapshot.board} · {snapshot.status}</small>
            {before && after && Object.entries(fields).map(([key, label]) =>
              before[key] !== after[key] && (
                <p key={key}>{label}: {display(before, key)} → {display(after, key)}</p>
              ))}
          </article>
        );
      })}
    </section>
  );
}

function Editor({ board, card, cards, save, close, saving, error }) {
  const dialog = useRef(null);
  const [columnId, setColumnId] = useState(card.column_id);
  const [position, setPosition] = useState(card.position ?? "");
  const [confirm, setConfirm] = useState(false);
  const siblings = cards.filter((item) => item.column_id === columnId && item.id !== card.id);
  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);

  function submit(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    save({
      ...card, ...data, column_id: columnId, position: position === "" ? null : Number(position),
      start_date: data.start_date || null, due_date: data.due_date || null,
    });
  }

  return (
    <dialog ref={dialog} className="surface card-editor" aria-labelledby="card-heading"
      onCancel={(event) => { event.preventDefault(); if (!saving) close(); }}>
      <form onSubmit={submit}>
        <fieldset disabled={saving} className="grid min-w-0 gap-3">
          <h2 id="card-heading">{card.id ? "Edit card" : "New card"}</h2>
          <label>Title<input autoFocus className="field" name="title" required maxLength={200}
            defaultValue={card.title} /></label>
          <label>Description<textarea className="field" name="description" rows={4} maxLength={50000}
            defaultValue={card.description} /></label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label>Start date<input type="date" className="field" name="start_date" defaultValue={card.start_date ?? ""} /></label>
            <label>Due date<input type="date" className="field" name="due_date" defaultValue={card.due_date ?? ""} /></label>
            <label>Column<select className="field" value={columnId} onChange={(event) => {
              setColumnId(Number(event.target.value));
              setPosition("");
            }}>
              {board.columns.map((column) => <option key={column.id} value={column.id}>{column.name}</option>)}
            </select></label>
            <label>Position<select className="field" value={position} onChange={(event) => setPosition(event.target.value)}>
              <option value="">Last</option>
              {siblings.map((item, i) => <option key={item.id} value={i}>{i + 1} · Before {item.title}</option>)}
              {position !== "" && Number(position) === siblings.length && <option value={position}>{Number(position) + 1} · Last</option>}
            </select></label>
          </div>
          {error && <p role="alert">{error}</p>}
          <div className="flex flex-wrap items-center justify-end gap-2">
            {card.id && <button className="mr-auto text-[var(--danger)]" type="button"
              onClick={() => confirm ? save(card, true) : setConfirm(true)}>
              {confirm ? "Confirm deletion" : "Delete card"}
            </button>}
            <button className="button" type="button" onClick={close}>Cancel</button>
            <button className="button button-primary">{card.id ? "Save card" : "Create card"}</button>
          </div>
        </fieldset>
      </form>
      {card.id && <Activity board={board} cardId={card.id} />}
    </dialog>
  );
}

export default function Cards({ board }) {
  const path = `/projects/${board.project_id}/boards/${board.id}/cards`;
  const { items: cards, warning, reload } = useList(path, board);
  const [editor, setEditor] = useState(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [drop, setDrop] = useState(null);
  const kanban = useRef(null);
  const origin = useRef(null);

  function open(card) {
    setError("");
    setEditor(card);
  }

  async function save({ id, ...data }, deleting = false) {
    setSaving(true);
    setError("");
    try {
      if (deleting) await api(`${path}/${id}?version=${data.version}`, { method: "DELETE" });
      else if (id) await api(`${path}/${id}`, { method: "PUT", data });
      else await api(path, { method: "POST", data });
      setEditor(null);
      reload();
    } catch (err) {
      setError(err.message);
      if ([404, 409].includes(err.status)) reload();
    } finally {
      setSaving(false);
    }
  }

  function drag(event, card) {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const { clientX: x, clientY: y } = event;
    if (origin.current && Math.hypot(x - origin.current.x, y - origin.current.y) < 5) return;
    origin.current = null;
    const area = kanban.current.getBoundingClientRect();
    if (x < area.left + 36 || x > area.right - 36) {
      kanban.current.scrollLeft += x < area.left + 36 ? -24 : 24;
    }
    const column = document.elementFromPoint(x, y)?.closest("[data-column]");
    if (!column) return setDrop(null);
    const targets = [...column.querySelectorAll("[data-card]")].filter((el) => Number(el.dataset.card) !== card.id);
    const before = targets.find((el) => {
      const rect = el.getBoundingClientRect();
      return y < rect.top + rect.height / 2;
    });
    setDrop({
      column_id: Number(column.dataset.column), position: before ? targets.indexOf(before) : targets.length,
      before: before?.dataset.card, id: card.id,
    });
  }

  return (
    <>
      {warning}
      {!editor && error && <p role="alert">{error}</p>}
      <ol aria-label="Board columns" className="kanban" ref={kanban}>
        {board.columns.map((column) => (
          <li key={column.id} className="kanban-column" data-column={column.id}>
            <div className="kanban-column-header">
              <h3>{column.name}</h3>
              {column.is_workflow_start && <span>Workflow start</span>}
              {column.is_completion && <span>Completion</span>}
            </div>
            {cards.filter((card) => card.column_id === column.id).map((card) => (
              <div key={card.id} data-card={card.id} className="task-card"
                data-before={drop?.before === String(card.id)} data-moving={drop?.id === card.id}>
                <button className="min-w-0 grow p-3 text-left" disabled={saving} onClick={() => open(card)}>
                  <strong>{card.title}</strong>
                  {card.description && <span className="line-clamp-2">{card.description}</span>}
                  {card.start_date && <span className="block">Start {card.start_date}</span>}
                  {card.due_date && <span className="block">Due {card.due_date}</span>}
                </button>
                <button className="drag-handle" aria-label={`Move ${card.title}`} disabled={saving}
                  title="Drag to move or click to choose a position"
                  onClick={(event) => { if (!event.detail) open(card); }}
                  onPointerDown={(event) => {
                    if (event.button !== 0 || !event.isPrimary) return;
                    origin.current = { x: event.clientX, y: event.clientY };
                    event.currentTarget.setPointerCapture(event.pointerId);
                  }}
                  onPointerMove={(event) => drag(event, card)}
                  onLostPointerCapture={() => setDrop(null)}
                  onPointerUp={(event) => {
                    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
                    if (origin.current) open(card);
                    else if (!drop) return;
                    else if (drop.column_id !== card.column_id || drop.position !== card.position) {
                      save({ ...card, column_id: drop.column_id, position: drop.position });
                    }
                    setDrop(null);
                  }}>⠿</button>
              </div>
            ))}
            <button className="text-button mt-3 w-full py-2" disabled={saving}
              data-before={drop?.column_id === column.id && !drop.before}
              onClick={() => open({ column_id: column.id })}>+ Add card</button>
          </li>
        ))}
      </ol>
      {editor && <Editor board={board} cards={cards} card={editor} save={save} saving={saving}
        close={() => open(null)} error={error} />}
    </>
  );
}
