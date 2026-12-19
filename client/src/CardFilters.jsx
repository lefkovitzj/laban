import { useEffect, useRef, useState } from "react";

import { dateKey } from "./cardDates.js";
import { tagStyle } from "./Collaboration.jsx";
import { hasWebLink } from "./Description.jsx";

export const emptyFilters = {
  search: "", members: [], statuses: [], completion: [], dates: [], comparison: "", date: "",
  tags: [], allTags: false, links: "", activity: [],
};

const dateOptions = [
  ["none", "No due date"], ["late", "Overdue"], ["today", "Due today"],
  ["tomorrow", "Due tomorrow"], [7, "Due in the next 7 days"], [30, "Due in the next 30 days"],
];

function daysBetween(from, to) {
  return (Date.parse(to) - Date.parse(from)) / 86400000;
}

function dueMatches(card, filter, today, done) {
  const due = card.due_date;
  const days = daysBetween(today, due);
  return filter.dates.some((choice) => {
    if (choice === "none") return !due;
    if (choice === "late") return !done && days < 0;
    if (choice === "today") return days === 0;
    if (choice === "tomorrow") return days === 1;
    return days >= 0 && days < choice;
  });
}

export function filterCards(cards, filter, names, board, today) {
  const terms = filter.search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const statuses = new Map(board.columns.map((column) => [column.id, column]));
  return cards.filter((card) => {
    const status = statuses.get(card.column_id);
    const done = !!status?.is_completion;
    const assigned = card.assignee_ids ?? [];
    const tags = card.tags ?? [];
    if (terms.length) {
      const text = [card.title, card.description, status?.name, ...tags.map((tag) => tag.title),
        ...assigned.map((id) => names.get(id))].join(" ").toLowerCase();
      if (!terms.every((term) => /^#\d+$/.test(term) ? term === `#${card.id}` : text.includes(term))) return false;
    }
    if (filter.members.length && !filter.members.some((id) => id === "none" ? !assigned.length : assigned.includes(id))) return false;
    const statusKey = board.backlog ? (card.ready ? "ready" : "refine") : card.column_id;
    if (filter.statuses.length && !filter.statuses.includes(statusKey)) return false;
    if (filter.completion.length && !filter.completion.includes(done)) return false;
    if (filter.dates.length && !dueMatches(card, filter, today, done)) return false;
    if (filter.comparison && filter.date) {
      if (!card.due_date) return false;
      if (filter.comparison === "before" && card.due_date >= filter.date) return false;
      if (filter.comparison === "after" && card.due_date <= filter.date) return false;
      if (filter.comparison === "on" && card.due_date !== filter.date) return false;
    }
    if (filter.tags.length) {
      const matches = (id) => id === "none" ? !tags.length : tags.some((tag) => tag.id === id);
      if (filter.allTags ? !filter.tags.every(matches) : !filter.tags.some(matches)) return false;
    }
    if (filter.links && hasWebLink(card.description) !== (filter.links === "with")) return false;
    if (filter.activity.length) {
      const age = card.last_activity_at ? daysBetween(dateKey(new Date(card.last_activity_at)), today) : Infinity;
      if (!filter.activity.some((days) => days === "inactive" ? age >= 28 : age >= 0 && age < days)) return false;
    }
    return true;
  });
}

export default function CardFilters({ filter, setFilter, count, total, members, accountId, board, tags, today, shortcuts }) {
  const [expanded, setExpanded] = useState(false);
  const root = useRef(null);
  const trigger = useRef(null);
  const active = Object.keys(emptyFilters).some((key) =>
    Array.isArray(filter[key]) ? filter[key].length : !["allTags", "date"].includes(key) && filter[key]);
  const update = (patch) => setFilter((previous) => ({ ...previous, ...patch }));

  function close() {
    setExpanded(false);
    trigger.current.focus();
  }

  useEffect(() => {
    if (!expanded) return;
    function outside(event) {
      if (!root.current?.contains(event.target)) setExpanded(false);
    }
    function escape(event) {
      if (event.key === "Escape") close();
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [expanded]);

  function option(field, value, label) {
    const values = filter[field];
    const checked = values.includes(value);
    return (
      <label className="filter-option" key={String(value)}>
        <input type="checkbox" checked={checked} onChange={() => update({
          [field]: checked ? values.filter((item) => item !== value) : [...values, value],
        })} />
        {label}
      </label>
    );
  }

  const matches = `${count} of ${total} cards`;
  return (
    <div className="filter-tools" ref={root}>
      <span className="muted text-sm" aria-live="polite">{matches}</span>
      {shortcuts?.(() => {
        setExpanded(true);
        root.current.querySelector('input[type="search"]')?.focus();
      })}
      {active && <button className="text-button" onClick={() => setFilter(emptyFilters)}>Clear filters</button>}
      <button className="button button-compact" ref={trigger} aria-expanded={expanded}
        aria-controls={expanded ? "card-filter-panel" : undefined} onClick={() => setExpanded(!expanded)}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <path d="M1 3h14M3.5 8h9M6 13h4" />
        </svg> Filter
      </button>
      {expanded && (
        <section className="filter-panel" id="card-filter-panel" aria-label="Filter cards">
          <header>
            <strong>Filter</strong>
            <button aria-label="Close filters" onClick={close}>×</button>
          </header>
          <div className="filter-body">
            <label className="filter-label">Keyword
              <input className="field" type="search" autoFocus placeholder="Enter a keyword…" value={filter.search}
                onChange={(event) => update({ search: event.target.value })} />
            </label>
            <small className="muted">Search titles, descriptions, #IDs, members, tags and statuses.</small>
            <fieldset>
              <legend>Members</legend>
              {option("members", "none", "No members")}
              {accountId != null && option("members", accountId, "Cards assigned to me")}
              <details>
                <summary>Select members</summary>
                {members.map((member) => option("members", member.id, member.display_name))}
              </details>
            </fieldset>
            <fieldset>
              {board.backlog ? (
                <>
                  <legend>Readiness</legend>
                  {option("statuses", "ready", "Ready")}
                  {option("statuses", "refine", "Needs refinement")}
                </>
              ) : (
                <>
                  <legend>Card status</legend>
                  {option("completion", true, "Marked as complete")}
                  {option("completion", false, "Not marked as complete")}
                  <details>
                    <summary>Select statuses</summary>
                    {board.columns.map((column) => option("statuses", column.id, column.name))}
                  </details>
                </>
              )}
            </fieldset>
            <fieldset>
              <legend>Due date</legend>
              {dateOptions.map(([key, text]) => option("dates", key, text))}
              <div className="flex gap-2 mt-2">
                <select className="field grow" aria-label="Date comparison" value={filter.comparison}
                  onChange={(event) => update({ comparison: event.target.value, date: filter.date || today })}>
                  <option value="">Any date</option>
                  <option value="before">Before</option>
                  <option value="on">On</option>
                  <option value="after">After</option>
                </select>
                {filter.comparison && <input type="date" className="field" aria-label="Compare with"
                  value={filter.date} onChange={(event) => update({ date: event.target.value })} />}
              </div>
            </fieldset>
            <fieldset>
              <legend>Tags</legend>
              {option("tags", "none", "No tags")}
              {tags.map((tag) => option("tags", tag.id,
                <span className="filter-tag" style={tagStyle(tag.color)}>{tag.title}</span>))}
              <select className="field w-full mt-2" aria-label="Tag matching" value={filter.allTags ? "all" : "any"}
                onChange={(event) => update({ allTags: event.target.value === "all" })}>
                <option value="any">Match any selected tag</option>
                <option value="all">Match all selected tags</option>
              </select>
            </fieldset>
            <fieldset>
              <legend>Activity</legend>
              {option("activity", 7, "Active in the last week")}
              {option("activity", 14, "Active in the last two weeks")}
              {option("activity", 28, "Active in the last four weeks")}
              {option("activity", "inactive", "Without activity in the last four weeks")}
            </fieldset>
            <label className="filter-label mt-4">Description links
              <select className="field" value={filter.links} onChange={(event) => update({ links: event.target.value })}>
                <option value="">Any</option><option value="with">Has web links</option><option value="without">No web links</option>
              </select>
            </label>
          </div>
          <footer>
            <span>{matches}</span>
            <button className="button button-compact" onClick={() => setFilter(emptyFilters)}>Clear all</button>
          </footer>
        </section>
      )}
    </div>
  );
}
