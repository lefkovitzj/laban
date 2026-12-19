import { useRef, useState } from "react";

import { cardState, dateKey, useToday } from "./cardDates.js";

const monthLabel = new Intl.DateTimeFormat("en", { month: "long", year: "numeric" });
const dayLabel = new Intl.DateTimeFormat("en-US", { dateStyle: "long" });
const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export default function Calendar({ cards, board, open, saving, save }) {
  const [month, setMonth] = useState(() => new Date());
  const viewport = useRef(null);
  const pointer = useRef(null);
  const dragged = useRef(false);
  const [preview, setPreview] = useState(null);
  const year = month.getFullYear();
  const index = month.getMonth();
  const first = new Date(year, index, 1);
  const offset = first.getDay();
  const days = new Date(year, index + 1, 0).getDate();
  const today = useToday();
  const completion = board.columns.find((column) => column.is_completion)?.id;
  const byDate = new Map();
  for (const card of cards) {
    if (!card.due_date) continue;
    if (!byDate.has(card.due_date)) byDate.set(card.due_date, []);
    byDate.get(card.due_date).push(card);
  }

  function targetDate(x, y) {
    const cell = document.elementFromPoint(x, y)?.closest("[data-calendar-date]");
    return cell && viewport.current.contains(cell) ? cell.dataset.calendarDate : null;
  }

  function startDrag(event, card) {
    if (!event.isPrimary || event.button !== 0 || saving) return;
    dragged.current = false;
    pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY, card };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function drag(event) {
    const start = pointer.current;
    if (!start || start.id !== event.pointerId) return;
    const { clientX: x, clientY: y } = event;
    if (!dragged.current && Math.hypot(x - start.x, y - start.y) < 6) return;
    dragged.current = true;
    const area = viewport.current.getBoundingClientRect();
    if (x < area.left + 28) viewport.current.scrollLeft -= 18;
    else if (x > area.right - 28) viewport.current.scrollLeft += 18;
    if (y < 32) window.scrollBy(0, -16);
    else if (y > window.innerHeight - 32) window.scrollBy(0, 16);
    setPreview({ card: start.card, x, y, date: targetDate(x, y) });
  }

  function endDrag(event) {
    const start = pointer.current;
    if (!start || start.id !== event.pointerId) return;
    pointer.current = null;
    setPreview(null);
    if (!dragged.current || event.type !== "pointerup") return;
    const date = targetDate(event.clientX, event.clientY);
    if (date && date !== start.card.due_date) save({ ...start.card, due_date: date });
  }

  function renderDay(day) {
    const adjacent = day < 1 || day > days;
    const date = new Date(year, index, day);
    const key = dateKey(date);
    const label = dayLabel.format(date);
    return (
      <div key={key} className="calendar-day" data-adjacent={adjacent} data-calendar-date={key} data-target={preview?.date === key} role="group" aria-label={label}>
        <button className="calendar-date" disabled={saving} aria-label={`Add card due ${label}`}
          title={`Add card due ${label}`} onClick={() => open({ column_id: board.columns[0].id, due_date: key })}>
          <time dateTime={key} aria-current={key === today ? "date" : undefined}>{date.getDate()}</time>
          <span aria-hidden="true">+</span>
        </button>
        {byDate.get(key)?.map((card) => {
          const state = cardState(card, completion, today);
          return (
            <button key={card.id} data-card={card.id} className="calendar-card" disabled={saving}
              data-state={state} data-dragging={preview?.card.id === card.id}
              onPointerDown={(event) => startDrag(event, card)} onPointerMove={drag}
              onPointerUp={endDrag} onPointerCancel={endDrag} onLostPointerCapture={endDrag}
              onClick={(event) => { if (!event.detail || !dragged.current) open(card); }}>
              {state === "done" ? <span aria-label="Completed">✓ </span> : state === "overdue" && <span aria-label="Overdue">! </span>}
              <span className="font-semibold">#{card.id}</span> {card.title}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <section className="board-calendar" aria-label="Due dates">
      <header className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <h3 className="text-lg font-semibold" aria-live="polite">{monthLabel.format(first)}</h3>
        <div className="flex gap-2">
          <button className="button button-compact" aria-label="Previous month"
            onClick={() => setMonth(new Date(year, index - 1, 1))}>←</button>
          <button className="button button-compact" onClick={() => setMonth(new Date())}>Today</button>
          <button className="button button-compact" aria-label="Next month"
            onClick={() => setMonth(new Date(year, index + 1, 1))}>→</button>
        </div>
      </header>
      {preview && (
        <div aria-hidden="true" className="calendar-preview" style={{ left: preview.x, top: preview.y }}>
          #{preview.card.id} {preview.card.title}
        </div>
      )}
      <div ref={viewport} className="overflow-x-auto">
        <div className="calendar-grid">
          {weekdays.map((day) => <div key={day} className="calendar-weekday">{day}</div>)}
          {Array.from({ length: Math.ceil((offset + days) / 7) * 7 }, (_, i) => renderDay(i - offset + 1))}
        </div>
      </div>
    </section>
  );
}
