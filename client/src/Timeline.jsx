import { cardState } from "./cardDates.js";

const dayMs = 86400000;
const fullDate = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });
const tickDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

// Use UTC for date-only arithmetic so daylight saving never changes a bar's width.
function dayNumber(key) {
  return Date.parse(`${key}T00:00:00Z`) / dayMs;
}

function rangeLabel(card, start, end) {
  if (!card.start_date) return `Due ${fullDate.format(end * dayMs)}`;
  if (!card.due_date) return `Starts ${fullDate.format(start * dayMs)}`;
  return fullDate.formatRange(start * dayMs, end * dayMs);
}

export default function Timeline({ board, cards, today, open, saving }) {
  const rows = cards.filter((card) => card.start_date || card.due_date).map((card) => ({
    card,
    start: dayNumber(card.start_date || card.due_date),
    end: dayNumber(card.due_date || card.start_date),
  })).sort((a, b) => a.start - b.start || a.end - b.end || a.card.id - b.card.id);

  if (!rows.length) {
    return <p className="surface muted">Set a start or due date on a card to show it here.</p>;
  }

  const first = rows[0].start;
  const last = rows.reduce((max, row) => Math.max(max, row.end), first);
  const span = last - first + 1;
  const columns = new Map(board.columns.map((column) => [column.id, column]));
  const completion = board.columns.find((column) => column.is_completion)?.id;
  const now = dayNumber(today);
  // Keep the axis bounded even when cards are years apart.
  const step = span <= 21 ? 1 : span <= 140 ? 7 : Math.ceil(span / 16);
  const ticks = Array.from({ length: Math.ceil(span / step) }, (_, i) => first + i * step);
  const percent = (days) => `${days / span * 100}%`;

  return (
    <section aria-label="Card timeline">
      <header className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h3 className="text-lg font-semibold">{fullDate.formatRange(first * dayMs, last * dayMs)}</h3>
        <span className="muted text-sm">{rows.length} {rows.length === 1 ? "card" : "cards"} · {step === 1 ? "Daily" : step === 7 ? "Weekly" : `Every ${step} days`}</span>
      </header>
      <div className="timeline-scroll" tabIndex={0} role="region" aria-label="Timeline chart">
        <div className="timeline-chart" style={{
          "--track-width": `${Math.max(20, ticks.length * (span > 365 ? 7 : 4.2))}rem`,
          "--tick": percent(step),
        }}>
          <div className="timeline-row timeline-axis">
            <div className="timeline-label">Card</div>
            <div className="timeline-track">
              {ticks.filter((day) => last - day + 1 >= step * .85).map((day) => (
                <span key={day} style={{ left: percent(day - first) }}>
                  {(span > 365 ? fullDate : tickDate).format(day * dayMs)}
                </span>
              ))}
            </div>
          </div>
          {rows.map(({ card, start, end }) => {
            const range = rangeLabel(card, start, end);
            const state = cardState(card, completion, today);
            const status = columns.get(card.column_id)?.name;
            return (
              <button key={card.id} data-card={card.id} className="timeline-row" disabled={saving} data-state={state}
                onClick={() => open(card)} title={`${card.title} · ${status} · ${range}`}>
                <span className="timeline-label">
                  <span><span className="card-id">#{card.id}</span> <strong>{card.title}</strong></span>
                  <small>{range}</small>
                  <small>{state === "overdue" ? "Overdue · " : state === "done" ? "✓ " : ""}{status}</small>
                </span>
                <span className="timeline-track" aria-hidden="true">
                  <span className="timeline-bar" style={{ left: percent(start - first), width: percent(end - start + 1) }} />
                </span>
              </button>
            );
          })}
          {now >= first && now <= last && (
            <div className="timeline-overlay">
              <div className="timeline-marker" style={{ left: percent(now - first + .5) }} />
              <span style={{ left: `clamp(1.5rem, ${percent(now - first + .5)}, 100% - 1.5rem)` }}>Today</span>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
