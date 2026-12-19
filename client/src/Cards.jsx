import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";

import { Blockers, CardDialog, CardSummary, Collaboration, Discussion, collaborationData } from "./Collaboration.jsx";
import { cardState, useToday } from "./cardDates.js";
import CardFilters, { emptyFilters, filterCards } from "./CardFilters.jsx";
import BoardShortcuts from "./BoardShortcuts.jsx";
import Calendar from "./Calendar.jsx";
import Stats from "./Stats.jsx";
import useList from "./useList.jsx";
import Timeline from "./Timeline.jsx";
import Description from "./Description.jsx";
import { workspacePath } from "./useWorkspaceRoute.js";
import { api } from "./api.js";

const fields = {
  board: "Board", title: "Title", description: "Description", status: "Status", position: "Position",
  start_date: "Start", due_date: "Due", tags: "Tags", assignees: "Assignees",
  blocker_ids: "Blocked by", related_ids: "Related cards", attachment: "Attachment",
};

export function Activity({ board, cardId }) {
  const path = `/projects/${board.project_id}/activity`;
  const { items, warning } = useList(cardId ? `${path}?card_id=${cardId}` : path, board);
  return (
    <section className="activity">
      {!cardId && <h3 className="font-semibold">Galeed · Project activity</h3>}
      {warning}
      {!warning && !items.length && <p className="muted">No events yet.</p>}
      {items.map(({ id, before, after, actor, occurred_at, action }) => {
        const snapshot = after ?? before;
        function display(record, key) {
          if (key === "position") return record.position + 1;
          if (key === "tags") {
            return record.tags?.map((tag) => typeof tag === "string" ? tag : `${tag.title} (${tag.color})`).join(", ") || "—";
          }
          if (Array.isArray(record[key])) {
            return record[key].map((value) => key.endsWith("_ids") ? `#${value}` : value).join(", ") || "—";
          }
          return record[key] || "—";
        }
        return (
          <article key={id}>
            <p><span className="user-chip">{actor}</span> {action} {snapshot.title}</p>
            <small className="muted">{new Date(occurred_at).toLocaleString()} · {snapshot.board} · {snapshot.status}</small>
            {after?.comment && <p className="whitespace-pre-wrap">{after.comment}</p>}
            {before && after && Object.entries(fields).map(([key, label]) =>
              display(before, key) !== display(after, key) && (
                <p key={key}>{label}: {display(before, key)} → {display(after, key)}</p>
              ))}
          </article>
        );
      })}
    </section>
  );
}

function MoveToBoard({ boards, card, saving, error, close, move }) {
  return (
    <CardDialog title="Move to board" closeLabel="Cancel" busy={saving} close={close}>
      <p className="muted mb-3">#{card.id} {card.title}</p>
      <div className="grid gap-2">
        {boards.map((target) => {
          const start = target.columns.find((column) => column.is_workflow_start) ?? target.columns[0];
          return start && (
            <button type="button" key={target.id} className="button text-left" disabled={saving}
              onClick={() => move(start.id)}>{target.name}</button>
          );
        })}
        {!boards.length && <p>No boards available.</p>}
        {error && <p role="alert">{error}</p>}
      </div>
    </CardDialog>
  );
}

function Destinations({ board, includeBacklog = true }) {
  return (
    <>
      {includeBacklog && <option value="">Backlog</option>}
      {board.columns.map((column) => (
        <option key={column.id} value={column.id}>{column.name}</option>
      ))}
    </>
  );
}

function Editor({ controls, initialField, beforeLeave, board, card, cards, members, tagPicker, complete, open, save, close, saving, error }) {
  const dirty = useRef(false);
  const dialog = useRef(null);
  const cardForm = useRef(null);
  const [movingToBoard, setMovingToBoard] = useState(false);
  const [history, setHistory] = useState(false);
  const [confirm, setConfirm] = useState(initialField === "delete");
  const current = cards.find((item) => item.id === card.id);
  function focusField(name) {
    if (name === "delete") setConfirm(true);
    const field = cardForm.current.elements.namedItem(name);
    field?.focus();
    if (name === "tags" || name === "assignees" || name === "move") field?.click();
  }

  useImperativeHandle(controls, () => ({
    canUseShortcuts: () => card.id && !dirty.current && !confirm && !saving &&
      dialog.current.open && document.querySelectorAll("dialog[open]").length === 1,
    focusField,
  }));

  useLayoutEffect(() => {
    const element = dialog.current;
    element.showModal();
    if (initialField || !card.id) focusField(initialField || "title");
    else cardForm.current.focus();
    return () => element.close();
  }, [initialField, card.id]);

  function navigate(item) {
    if (!dirty.current) open(item);
    else if (cardForm.current.reportValidity()) saveDraft(item);
  }

  useEffect(() => {
    if (!beforeLeave) return;
    beforeLeave.current = () => {
      if (saving) return false;
      if (!dirty.current) return true;
      return cardForm.current.reportValidity() && saveDraft(null, true);
    };
    return () => { beforeLeave.current = null; };
  });

  function saveDraft(destination = null, restoring = false, moveTo = null) {
    const form = new FormData(cardForm.current);
    const data = Object.fromEntries(form);
    const columnId = moveTo ?? (data.column_id ? Number(data.column_id) : null);
    return save({
      ...card, ...data, ...collaborationData(form),
      ready: columnId === null && form.has("ready"),
      column_id: columnId, position: columnId === card.column_id ? card.position : null,
      start_date: data.start_date || null, due_date: data.due_date || null,
    }, false, destination, restoring);
  }

  return (
    <dialog ref={dialog} className="surface card-editor" aria-label={card.id ? "Edit card" : "New card"}
      onKeyDown={(event) => {
        if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey) || event.defaultPrevented ||
            event.nativeEvent.isComposing || event.target.closest("dialog") !== dialog.current) return;
        event.preventDefault();
        if (!saving && !event.repeat) cardForm.current.requestSubmit();
      }}
      onClick={(event) => {
        if (event.target !== event.currentTarget || saving) return;
        const rect = event.currentTarget.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right ||
            event.clientY < rect.top || event.clientY > rect.bottom) {
          if (dirty.current) cardForm.current.requestSubmit();
          else close();
        }
      }}
      onCancel={(event) => { event.preventDefault(); if (!saving) close(); }}>
      <form ref={cardForm} tabIndex={-1} className="outline-none" onSubmit={(event) => { event.preventDefault(); saveDraft(); }} onChange={(event) => {
        if (event.target.name) dirty.current = true;
      }}>
        <fieldset disabled={saving} className="min-w-0">
          <div className="card-layout">
            <div className="card-main">
              <div className="grid gap-1">
                <label htmlFor="card-title">Title</label>
                <div className="flex items-center gap-3">
                  {card.id && <span className="card-id">#{card.id}</span>}
                  <input id="card-title" className="field text-lg font-semibold" name="title"
                    required maxLength={200} defaultValue={card.title} />
                </div>
              </div>
              <div className={board.backlog && !card.id ? "" : "grid items-start gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]"}>
                {board.backlog ? card.id && (
                  <button type="button" name="move" className="button self-end" aria-haspopup="dialog"
                    onClick={() => {
                      if (cardForm.current.reportValidity()) setMovingToBoard(true);
                    }}>Move to board</button>
                ) : (
                  <label>Status
                    <select className="field" name="column_id" defaultValue={card.column_id}>
                      <Destinations board={board} includeBacklog={!!card.id} />
                    </select>
                  </label>
                )}
                <div className="grid min-w-0 gap-2">
                  <Blockers card={card} cards={cards} complete={complete} navigate={navigate}
                    changed={() => { dirty.current = true; }} />
                </div>
              </div>
              {board.backlog && <label className="backlog-ready">
                <input type="checkbox" role="switch" name="ready" defaultChecked={card.ready} /> Ready for a board
              </label>}
              <Collaboration tagPicker={tagPicker} card={card} members={members.items}
                changed={() => { dirty.current = true; }} />
              {members.warning}
              <Description initial={card.description} cards={cards} cardId={card.id} navigate={navigate} />
              <div className="grid gap-3 sm:grid-cols-2">
                <label>Start date<input type="date" className="field" name="start_date" defaultValue={card.start_date ?? ""} /></label>
                <label>Due date<input type="date" className="field" name="due_date" defaultValue={card.due_date ?? ""} /></label>
              </div>
            </div>
            <aside className="card-discussion">
              <Discussion comments={current?.comments} />
              {card.id && (
                <details onToggle={(event) => setHistory(event.currentTarget.open)}>
                  <summary className="cursor-pointer font-semibold">History</summary>
                  {history && <Activity board={board} cardId={card.id} />}
                </details>
              )}
            </aside>
          </div>
          <footer className="card-actions">
            {error && <p role="alert">{error}</p>}
            <div className="flex flex-wrap items-center justify-end gap-2">
              {card.id && <button name="delete" className="mr-auto text-[var(--danger)]" type="button"
                onClick={() => confirm ? save(card, true) : setConfirm(true)}>
                {confirm ? "Confirm deletion" : "Delete card"}
              </button>}
              <button className="button" type="button" onClick={close}>Cancel</button>
              <button className="button button-primary">{card.id ? "Save card" : "Create card"}</button>
            </div>
          </footer>
        </fieldset>
      </form>
      {movingToBoard && (
        <MoveToBoard boards={board.destinations} card={card} saving={saving} error={error}
          close={() => setMovingToBoard(false)} move={(columnId) => saveDraft(null, false, columnId)} />
      )}
    </dialog>
  );
}

export default function Cards({ board, view, route, accountId }) {
  const backlog = board.backlog;
  const scope = backlog ? "backlog" : `boards/${board.id}`;
  const path = `/projects/${board.project_id}/${scope}/cards`;
  const { items: cards, loaded, warning, reload } = useList(path, board);
  const tagPath = `/projects/${board.project_id}/tags`;
  const catalog = useList(tagPath, board);
  const [tagBusy, setTagBusy] = useState(false);
  const members = useList(`/projects/${board.project_id}/assignees`, board);
  const names = new Map(members.items.map((member) => [member.id, member.display_name]));
  const today = useToday();
  const completion = board.columns.find((column) => column.is_completion)?.id;
  const complete = (item) => item.column_id === completion;
  const controls = useRef(null);
  const [initialField, setInitialField] = useState(null);
  const [editor, setEditor] = useState(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [moving, setMoving] = useState(null);
  const [backlogCard, setBacklogCard] = useState(null);

  function showMove(card) {
    if (backlog) {
      setError("");
      setBacklogCard(card);
    } else {
      setMoving(card.id);
    }
  }
  const [drop, setDrop] = useState(null);
  const list = useRef(null);
  const scrum = backlog || view === "scrum";
  const [filter, setFilter] = useState(emptyFilters);
  const visible = filterCards(cards, filter, names, board, today);
  const groups = new Map(board.columns.map((column) => [column.id, []]));
  for (const card of visible) groups.get(card.column_id)?.push(card);
  const origin = useRef(null);

  const linkedId = route?.cardId;
  const linkedCard = linkedId != null && cards.find((item) => item.id === linkedId);
  useEffect(() => {
    if (linkedCard) setEditor((current) => current ?? linkedCard);
  }, [linkedCard]);

  function open(card, field = null) {
    setInitialField(field);
    if (route && (card?.id || linkedId != null)) {
      route.navigate(workspacePath(board.project_id, board.id, card?.id, view), !card?.id);
    }
    setError("");
    setEditor(card);
  }

  async function saveTag({ id, version }, data) {
    setTagBusy(true);
    try {
      const tag = id
        ? await api(`${tagPath}/${id}`, { method: "PUT", data: { ...data, version } })
        : await api(tagPath, { method: "POST", data });
      catalog.setItems((items) => [...items.filter((item) => item.id !== tag.id), tag].sort((a, b) => a.id - b.id));
      reload();
      return tag;
    } catch (err) {
      catalog.reload();
      throw err;
    } finally {
      setTagBusy(false);
    }
  }

  async function save({ id, comments, tags, last_activity_at, ...data }, deleting = false, destination = null, restoring = false) {
    setSaving(true);
    setError("");
    try {
      let updated;
      if (deleting) await api(`${path}/${id}?version=${data.version}`, { method: "DELETE" });
      else if (id) updated = await api(`${path}/${id}`, { method: "PUT", data });
      else await api(path, { method: "POST", data });
      if (updated && destination?.id === id) {
        setInitialField(null);
        setEditor(updated);
      } else if (!restoring) open(destination);
      reload();
      return true;
    } catch (err) {
      setError(err.message);
      if ([404, 409].includes(err.status)) reload();
      return false;
    } finally {
      setSaving(false);
    }
  }

  function drag(event, card) {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const { clientX: x, clientY: y } = event;
    if (origin.current && Math.hypot(x - origin.current.x, y - origin.current.y) < 5) return;
    origin.current = null;
    const area = list.current.getBoundingClientRect();
    if (scrum) {
      if (y < 36) window.scrollBy(0, -24);
      else if (y > window.innerHeight - 36) window.scrollBy(0, 24);
    } else if (x < area.left + 36 || x > area.right - 36) {
      list.current.scrollLeft += x < area.left + 36 ? -24 : 24;
    }
    const column = document.elementFromPoint(x, y)?.closest("[data-column]");
    if (!column) return setDrop(null);
    const targets = [...column.querySelectorAll("[data-card]")].filter((el) => Number(el.dataset.card) !== card.id);
    const before = targets.find((el) => {
      const rect = el.getBoundingClientRect();
      return y < rect.top + rect.height / 2;
    });
    // Translate the visible drop target into the full column order, including hidden cards.
    const columnId = backlog ? null : Number(column.dataset.column);
    const siblings = cards.filter((item) => item.column_id === columnId && item.id !== card.id);
    const position = before ? siblings.findIndex((item) => item.id === Number(before.dataset.card)) : siblings.length;
    setDrop({
      column_id: columnId, position,
      before: before?.dataset.card, id: card.id,
    });
  }

  return (
    <>
      {warning}
      {loaded && !warning && !editor && linkedId != null && !linkedCard && (
        <p role="alert">{backlog ? "Card unavailable in this backlog." : "Card unavailable on this board."} <button className="text-button" onClick={() => open(null)}>Dismiss</button></p>
      )}
      {!editor && !backlogCard && error && <p role="alert">{error}</p>}
      {backlogCard && (
        <MoveToBoard boards={board.destinations} card={backlogCard} saving={saving} error={error}
          close={() => { setBacklogCard(null); setError(""); }}
          move={async (columnId) => {
            if (await save({ ...backlogCard, column_id: columnId, position: null })) setBacklogCard(null);
          }} />
      )}
      <CardFilters shortcuts={(search) => (
        <BoardShortcuts board={board} cards={cards} completion={completion} search={search}
          editor={editor} controls={controls} busy={saving || !!moving || !!drop || !!warning} open={open} save={save} />
      )} filter={filter} setFilter={setFilter} count={visible.length} total={cards.length}
        members={members.items} accountId={accountId} board={board} tags={catalog.items} today={today} />
      {view === "stats" ? (
        loaded && !warning && <Stats board={board} cards={visible} revision={cards} today={today} open={open} saving={saving} />
      ) : view === "timeline" ? (
        <Timeline cards={visible} board={board} today={today} open={open} saving={saving} />
      ) : view === "calendar" ? (
        <Calendar cards={visible} board={board} open={open} saving={saving} save={save} />
      ) : (
        <ol aria-label={backlog ? "Backlog cards" : scrum ? "Sprint work" : "Board columns"} className={scrum ? "scrum" : "kanban"} ref={list}>
          {board.columns.map((column) => (
            <li key={column.id ?? "backlog"} className={scrum ? "surface scrum-group" : "kanban-column"} data-column={column.id ?? "backlog"}>
              <div className="kanban-column-header">
                <h3>{column.name}{scrum && ` · ${groups.get(column.id).length}`}</h3>
                {column.is_workflow_start && <span>Workflow start</span>}
                {column.is_completion && <span>Completion</span>}
              </div>
              {backlog && loaded && !warning && !visible.length && (
                <p className="muted py-4">{cards.length ? "No matching cards." : "No backlog cards yet."}</p>
              )}
              {groups.get(column.id).map((card) => (
                <div key={card.id} data-card={card.id} className="task-card"
                  data-state={cardState(card, completion, today)}
                  data-before={drop?.before === String(card.id)} data-moving={drop?.id === card.id}>
                  <button className="min-w-0 grow p-3 text-left" disabled={saving} onClick={() => open(card)}>
                    <span className="min-w-0 grow">
                      {backlog && <span className="muted mr-3 tabular-nums" aria-label={`Rank ${card.position + 1}`}>{card.position + 1}.</span>}
                      <span className="card-id mr-2">#{card.id}</span>
                      <strong>{card.title}</strong>
                    </span>
                    <CardSummary card={card} names={names} />
                    {scrum && card.due_date && (
                      <time dateTime={card.due_date} className="text-sm whitespace-nowrap">
                        {cardState(card, completion, today) === "overdue" ? "Overdue" : "Due"} {card.due_date}
                      </time>
                    )}
                  </button>
                  {backlog && <div className="flex flex-wrap items-center gap-2 px-2 max-sm:order-last max-sm:basis-full">
                    <button className="button button-compact aria-pressed:text-[var(--accent)]" disabled={saving} aria-pressed={card.ready}
                      aria-label={`Ready: ${card.title}`} onClick={() => save({ ...card, ready: !card.ready })}>
                      {card.ready ? "✓ Ready" : "Mark ready"}
                    </button>
                    {board.destinations.length > 0 && <button className="text-button p-2" disabled={saving}
                      aria-haspopup="dialog" onClick={() => showMove(card)}>Move to board</button>}
                  </div>}
                  <button className="drag-handle" aria-label={`Move ${card.title}`} disabled={saving}
                    title={backlog ? "Drag to reorder or click to move to a board" : "Drag to reorder or click to change column"}
                    aria-haspopup={backlog ? "dialog" : undefined}
                    aria-expanded={backlog ? backlogCard?.id === card.id : moving === card.id}
                    onClick={(event) => { if (!event.detail) showMove(card); }}
                    onPointerDown={(event) => {
                      if (event.button !== 0 || !event.isPrimary) return;
                      origin.current = { x: event.clientX, y: event.clientY };
                      event.currentTarget.setPointerCapture(event.pointerId);
                    }}
                    onPointerMove={(event) => drag(event, card)}
                    onLostPointerCapture={() => setDrop(null)}
                    onPointerUp={(event) => {
                      if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
                      if (origin.current) showMove(card);
                      else if (!drop) return;
                      else if (drop.column_id !== card.column_id || drop.position !== card.position) {
                        save({ ...card, column_id: drop.column_id, position: drop.position });
                      }
                      setDrop(null);
                    }}>⠿</button>
                  {!backlog && moving === card.id && (
                    <label className="basis-full px-3 pb-3 text-sm">Move to
                      <select autoFocus className="field mt-1 w-full" value={column.id ?? ""}
                        onBlur={() => setMoving(null)}
                        onKeyDown={(event) => { if (event.key === "Escape") setMoving(null); }}
                        onChange={(event) => {
                          setMoving(null);
                          save({ ...card, column_id: event.target.value ? Number(event.target.value) : null, position: null });
                        }}>
                        <Destinations board={board} />
                      </select>
                    </label>
                  )}
                </div>
              ))}
              <button className="text-button mt-3 w-full py-2" disabled={saving}
                data-before={drop?.column_id === column.id && !drop.before}
                onClick={() => open({ column_id: column.id })}>{backlog ? "+ Add to backlog" : "+ Add card"}</button>
            </li>
          ))}
        </ol>
      )}
      {editor && <Editor controls={controls} initialField={initialField} beforeLeave={route?.beforeLeave} tagPicker={{ catalog, saveTag, busy: tagBusy }} key={`${editor.id ?? "new"}-${editor.column_id}`} members={members} complete={complete} open={open} board={board} cards={cards} card={editor} save={save} saving={saving || tagBusy}
        close={() => open(null)} error={error} />}
    </>
  );
}
