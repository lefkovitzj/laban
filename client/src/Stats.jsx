import { useState } from "react";

import { cardState, dateKey } from "./cardDates.js";
import useList from "./useList.jsx";

function elapsed(start, end) {
  if (!start || !end || start > end) return null;
  return (Date.parse(end) - Date.parse(start)) / 86400000;
}

function duration(days) {
  return `${days} ${days === 1 ? "day" : "days"}`;
}

function Metric({ label, value, detail }) {
  return (
    <div className="stats-metric">
      <dt>{label}</dt>
      <dd>{value}</dd>
      {detail && <dd className="muted text-sm">{detail}</dd>}
    </div>
  );
}

function Median({ label, samples, detail }) {
  const values = samples.filter(Number.isFinite).sort((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  const median = values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
  return <Metric label={label} value={values.length ? duration(median) : "—"}
    detail={`${detail} · ${values.length} measured`} />;
}

function localDay(timestamp) {
  return timestamp ? dateKey(new Date(timestamp)) : null;
}

function Flow({ cards, revision, board, today, open, saving }) {
  const [period, setPeriod] = useState(7);
  const path = `/projects/${board.project_id}/boards/${board.id}/timings`;
  const { items, loaded, warning } = useList(path, revision);
  if (warning) return warning;
  if (!loaded) return <p className="muted" role="status">Loading workflow history…</p>;

  const timings = new Map(items.map((item) => [item.card_id, item]));
  const start = board.columns.findIndex((column) => column.is_workflow_start);
  const finish = board.columns.findIndex((column) => column.is_completion);
  const columns = new Map(board.columns.map((column, index) => [column.id, index]));
  const aging = [];
  const completed = [];
  let missingCompletion = 0;

  for (const card of cards) {
    const column = columns.get(card.column_id);
    const timing = timings.get(card.id);
    const started = localDay(timing?.started_at);
    const finished = localDay(timing?.completed_at);
    if (column === finish) {
      if (!finished || finished > today) {
        missingCompletion++;
        continue;
      }
      completed.push({
        since: elapsed(finished, today),
        cycle: elapsed(started, finished),
        lead: elapsed(localDay(timing?.created_at), finished),
      });
    } else if (started || (start >= 0 && column >= start && (finish < 0 || column < finish))) {
      aging.push({ card, days: elapsed(started, today) });
    }
  }
  aging.sort((a, b) => (b.days ?? -1) - (a.days ?? -1) || a.card.id - b.card.id);
  const throughput = completed.filter((item) => !period || item.since < period).length;
  const missingStart = aging.some((item) => item.days == null) || completed.some((item) => item.cycle == null);

  return (
    <>
      <div className="stats-heading">
        <h3>Delivery and flow</h3>
        <label className="flex flex-wrap items-center gap-2 text-sm">Throughput period
          <select className="field" value={period} onChange={(event) => setPeriod(Number(event.target.value))}>
            {[7, 14, 30, 90].map((days) => <option key={days} value={days}>Last {days} days</option>)}
            <option value={0}>All time</option>
          </select>
        </label>
      </div>
      <dl className="stats-grid">
        <Metric label="Throughput" value={throughput}
          detail={period ? `Completions in the last ${period} days, including today` : "All dated completions"} />
        <Metric label="Work in progress" value={aging.length} detail="Started and still open" />
        <Median label="Median cycle time" samples={completed.map((item) => item.cycle)} detail="Start to completion" />
        <Median label="Median lead time" samples={completed.map((item) => item.lead)} detail="Creation to completion" />
        <Median label="Median work item age" samples={aging.map((item) => item.days)} detail="Time since start" />
      </dl>
      <div className="muted text-sm grid gap-1">
        <p>Times use calendar days from Galeed. Completed cards count once, at their latest completion.</p>
        {(start < 0 || finish < 0) && <p>Set workflow start and completion in Board settings to track both boundaries.</p>}
        {missingCompletion > 0 && <p>Missing completion dates exclude {missingCompletion} completed {missingCompletion === 1 ? "card" : "cards"} from throughput and timing.</p>}
        {missingStart && <p>Cards without a recorded workflow start are excluded from cycle time and age.</p>}
        {completed.some((item) => item.lead == null) && <p>Cards without a creation date are excluded from lead time.</p>}
      </div>
      <section className="surface">
        <h3>Aging work</h3>
        {!aging.length && <p className="muted mt-2">No work in progress.</p>}
        <ol>
          {aging.map(({ card, days }) => (
            <li key={card.id}>
              <button data-card={card.id} className="aging-row" disabled={saving} onClick={() => open(card)}>
                <span><span className="card-id">#{card.id}</span> {card.title}</span>
                <span className="muted">{board.columns[columns.get(card.column_id)]?.name}</span>
                <strong>{days == null ? "Start unknown" : duration(days)}</strong>
              </button>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}

export default function Stats({ cards, revision = cards, board, today, open, saving }) {
  const counts = new Map(board.columns.map((column) => [column.id, 0]));
  const completion = board.columns.find((column) => column.is_completion)?.id;
  let overdue = 0;
  for (const card of cards) {
    counts.set(card.column_id, (counts.get(card.column_id) ?? 0) + 1);
    if (cardState(card, completion, today) === "overdue") overdue++;
  }
  const done = counts.get(completion) ?? 0;
  const percentage = (value) => cards.length ? Math.round(value / cards.length * 100) : 0;

  return (
    <section className="board-stats" aria-label="Board metrics">
      <dl className="stats-grid">
        <Metric label="Total cards" value={cards.length} />
        <Metric label="Open" value={cards.length - done} />
        <Metric label="Completion" value={`${percentage(done)}%`} detail={`${done} of ${cards.length} completed`} />
        <Metric label="Overdue today" value={<span className={overdue ? "danger" : undefined}>{overdue}</span>} />
      </dl>
      <section className="surface">
        <h3>Cards by status</h3>
        {board.columns.map((column) => (
          <div key={column.id} className="status-count">
            <span>{column.name}</span>
            <div aria-hidden="true"><div style={{ width: `${percentage(counts.get(column.id))}%` }} /></div>
            <strong>{counts.get(column.id)}</strong>
          </div>
        ))}
      </section>
      <Flow revision={revision} board={board} cards={cards} today={today} open={open} saving={saving} />
    </section>
  );
}
