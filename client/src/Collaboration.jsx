import { useEffect, useRef, useState } from "react";

const palette = ["#daf38a", "#90d4ff", "#ffb5a5", "#ceb5ff", "#ffd282", "#7cdccc"];

export function tagStyle(color) {
  const channels = color.slice(1).match(/../g).map((hex) => (parseInt(hex, 16) / 255) ** 2.2);
  const light = channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722;
  return { backgroundColor: color, color: light > .18 ? "#101410" : "#fff" };
}

export function CardDialog({ title, close, closeLabel = "Done", busy, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog ref={ref} className="surface card-picker" aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        if (!busy) close();
      }}
      onClick={(event) => {
        if (busy || event.target !== event.currentTarget) return;
        const rect = event.currentTarget.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right ||
            event.clientY < rect.top || event.clientY > rect.bottom) close();
      }}>
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-lg font-semibold">{title}</h3>
        <button type="button" className="button button-compact" onClick={close} disabled={busy}>{closeLabel}</button>
      </div>
      {children}
    </dialog>
  );
}

function Tags({ initial, catalog, changed, saveTag, busy }) {
  const [selected, setSelected] = useState(initial);
  const [editing, setEditing] = useState(null);
  const [expanded, setExpanded] = useState(false);
  const [title, setTitle] = useState("");
  const [color, setColor] = useState(palette[0]);
  const [error, setError] = useState("");
  const tags = new Map([...selected, ...catalog.items].map((tag) => [tag.id, tag]));
  const selectedIds = new Set(selected.map((tag) => tag.id));
  const duplicate = [...tags.values()].some((tag) =>
    tag.id !== editing?.id && tag.title.toLowerCase() === title.trim().toLowerCase());

  function edit(tag) {
    setError("");
    setEditing(tag);
    setTitle(tag.title ?? "");
    setColor(tag.color ?? palette[tags.size % palette.length]);
  }

  function toggle(tag) {
    setSelected((items) => items.some((item) => item.id === tag.id)
      ? items.filter((item) => item.id !== tag.id) : [...items, tag]);
    changed();
  }

  async function submit() {
    if (!title.trim() || duplicate || busy) return;
    setError("");
    try {
      const saved = await saveTag(editing, { title: title.trim(), color });
      if (!editing.id) toggle(saved);
      setEditing(null);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <section className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-baseline gap-2" aria-label="Tags">
      <h3>Tags</h3>
      <div className="chips">
        {selected.map(({ id }) => {
          const tag = tags.get(id);
          return (
            <span key={id} className="card-tag" style={tagStyle(tag.color)}>
              <button type="button" aria-label={`Manage tags from ${tag.title}`} aria-haspopup="dialog" aria-expanded={expanded}
                onClick={() => { setEditing(null); setExpanded(true); }}>{tag.title}</button>
              <button type="button" aria-label={`Remove tag ${tag.title}`} onClick={() => toggle(tag)}>×</button>
              <input type="hidden" name="tag_ids" value={id} />
            </span>
          );
        })}
        <button type="button" className="user-chip" name="tags" aria-label="Add tags" aria-haspopup="dialog" aria-expanded={expanded}
          onClick={() => setExpanded(true)}>Add +</button>
      </div>
      {expanded && (
        <CardDialog title="Tags" busy={busy} close={() => { setEditing(null); setExpanded(false); }}>
          <div className="grid gap-3">
            {catalog.warning}
            {editing ? (
              <>
                <div className="flex items-center gap-2">
                  <input className="field flex-1" aria-label="Tag title" placeholder="Tag title" maxLength={50}
                    value={title} autoFocus onChange={(event) => setTitle(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        submit();
                      }
                    }} />
                  <input type="color" className="tag-color" aria-label="Tag color" value={color}
                    onChange={(event) => setColor(event.target.value)} />
                </div>
                <small className="muted">{editing.id
                  ? "Saving updates this tag on every card in this project."
                  : "This creates a shared project tag and selects it for this card."}</small>
                {(duplicate || error) && <small role="alert">{duplicate ? "This tag already exists." : error}</small>}
                <div className="flex flex-wrap justify-end gap-2">
                  <button className="button" type="button" onClick={() => setEditing(null)}>Cancel tag edit</button>
                  <button className="button button-primary" type="button" disabled={!title.trim() || duplicate || busy}
                    onClick={submit}>{editing.id ? "Update tag" : "Create tag"}</button>
                </div>
              </>
            ) : (
              <>
                <div className="grid gap-2 max-h-52 overflow-auto">
                  {[...tags.values()].map((tag) => (
                    <div key={tag.id} className="flex items-center gap-2">
                      <button type="button" className="card-tag flex-1 justify-between" style={tagStyle(tag.color)}
                        aria-pressed={selectedIds.has(tag.id)} onClick={() => toggle(tag)}>
                        {tag.title}<span aria-hidden="true">{selectedIds.has(tag.id) ? "✓" : "+"}</span>
                      </button>
                      <button type="button" className="button button-compact" aria-label={`Edit tag ${tag.title}`}
                        onClick={() => edit(tag)}>Edit</button>
                    </div>
                  ))}
                </div>
                <button type="button" className="button" onClick={() => edit({})}>+ New tag</button>
              </>
            )}
          </div>
        </CardDialog>
      )}
    </section>
  );
}

function Assignees({ members, initial, changed }) {
  const [selected, setSelected] = useState(initial);
  const [expanded, setExpanded] = useState(false);
  const names = new Map(members.map((member) => [member.id, member.display_name]));

  function toggle(id) {
    setSelected((ids) => ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]);
    changed();
  }

  return (
    <section className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-baseline gap-2" aria-label="Assignees">
      <h3>Assignees</h3>
      <div className="chips">
        {selected.map((id) => {
          const name = names.get(id) ?? `#${id}`;
          return (
            <span key={id} className="user-chip">
              <button type="button" aria-label={`Manage assignees from ${name}`} aria-haspopup="dialog" aria-expanded={expanded}
                onClick={() => setExpanded(true)}>{name}</button>
              <button type="button" aria-label={`Unassign ${name}`} onClick={() => toggle(id)}>×</button>
              <input type="hidden" name="assignee_ids" value={id} />
            </span>
          );
        })}
        <button type="button" className="user-chip" name="assignees" aria-label="Add assignees" aria-haspopup="dialog" aria-expanded={expanded}
          onClick={() => setExpanded(true)}>Add +</button>
      </div>
      {expanded && (
        <CardDialog title="Assignees" close={() => setExpanded(false)}>
          <div className="chips max-h-52 overflow-auto">
            {members.map(({ id, display_name }) => (
              <button key={id} className="user-chip" type="button" aria-pressed={selected.includes(id)}
                title={`${display_name} · #${id}`} onClick={() => toggle(id)}>
                {display_name}<span aria-hidden="true">{selected.includes(id) ? "✓" : "+"}</span>
              </button>
            ))}
          </div>
        </CardDialog>
      )}
    </section>
  );
}

function CardSearch({ label, name, initial, options, navigate, changed }) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(initial);
  const term = query.trim().toLowerCase();
  const results = term ? options.filter(({ id, title }) =>
    !selected.includes(id) && `#${id} ${title}`.toLowerCase().includes(term)) : [];
  const [index, setIndex] = useState(0);
  const input = useRef(null);
  const active = results[index] ?? results[0];

  function clearSearch() {
    setQuery("");
    setIndex(0);
  }

  function add(id) {
    setSelected([...selected, id]);
    clearSearch();
    changed();
    input.current.focus({ preventScroll: true });
  }

  function handleKey(event) {
    if (event.key === "Enter" && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      if (active) add(active.id);
    } else if (event.key === "Escape" && query) {
      event.preventDefault();
      event.stopPropagation();
      clearSearch();
    } else if (results.length && ["ArrowDown", "ArrowUp"].includes(event.key)) {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      const next = (index + step + results.length) % results.length;
      setIndex(next);
      document.getElementById(`blocker-option-${results[next].id}`)?.scrollIntoView?.({ block: "nearest" });
    }
  }

  return (
    <div className="min-w-0">
      <div className="relative">
        <label>{label}
          <input ref={input} type="search" className="field" placeholder="Search by title or #ID" value={query}
            role="combobox" aria-autocomplete="list" aria-expanded={!!term}
            aria-controls={term ? "blocker-results" : undefined}
            aria-activedescendant={active ? `blocker-option-${active.id}` : undefined}
            onChange={(event) => { setQuery(event.target.value); setIndex(0); }}
            onBlur={clearSearch} onKeyDown={handleKey} />
        </label>
        {term && (
          <div id="blocker-results" role="listbox" aria-label="Matching cards" className="blocker-results">
            {!results.length && <small className="muted block p-2">No matches</small>}
            {results.map((item) => (
              <button type="button" role="option" tabIndex={-1} key={item.id} id={`blocker-option-${item.id}`}
                aria-selected={item === active} className="card-reference"
                onMouseDown={(event) => event.preventDefault()} onClick={() => add(item.id)}>
                {item.text}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="blocker-links">
        {selected.map((id) => {
          const item = options.find((option) => option.id === id);
          return (
            <div key={id} className="flex items-center gap-2">
              <input type="hidden" name={name} value={id} />
              <button className="card-reference truncate" type="button" title={item?.text} disabled={!item}
                onClick={() => navigate(item)}>{item?.text ?? `#${id} unavailable`}</button>
              <button type="button" aria-label={`Remove ${label} #${id}`} className="blocker-remove shrink-0"
                onClick={() => { setSelected(selected.filter((value) => value !== id)); changed(); }}>×</button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function collaborationData(form) {
  const ids = (field) => form.getAll(field).map(Number);
  return {
    tag_ids: ids("tag_ids"),
    comment: form.get("comment").trim() || null,
    assignee_ids: ids("assignee_ids"),
    blocker_ids: ids("blocker_ids"),
  };
}

export function Collaboration({ card, members, changed, tagPicker }) {
  return (
    <>
      <Assignees members={members} initial={card.assignee_ids ?? []} changed={changed} />
      <Tags {...tagPicker} initial={card.tags ?? []} changed={changed} />
    </>
  );
}

export function Blockers({ card, cards, complete, navigate, changed }) {
  const other = cards.filter((item) => item.id !== card.id);
  const options = other.map((item) => ({
    id: item.id, title: item.title, card: item,
    text: `#${item.id} ${item.title}${complete(item) ? " · Complete" : ""}`,
  }));
  const search = { options, changed, navigate: (option) => navigate(option.card) };
  return (
    <>
      <CardSearch label="Blocked by" name="blocker_ids" initial={card.blocker_ids ?? []} {...search} />
      {other.filter((item) => item.blocker_ids?.includes(card.id)).map((item) => (
        <button key={item.id} type="button" className="card-reference" onClick={() => navigate(item)}>
          Blocks: #{item.id} {item.title} ↗
        </button>
      ))}
    </>
  );
}

export function Discussion({ comments }) {
  return (
    <>
      <section aria-label="Comments" className="activity">
        <h3 className="font-semibold">Comments</h3>
        {comments?.map((comment) => (
          <article key={comment.id}>
            <span className="user-chip">{comment.actor}</span> <small className="muted">{new Date(comment.created_at).toLocaleString()}</small>
            <p className="whitespace-pre-wrap mt-2">{comment.body}</p>
          </article>
        ))}
      </section>
      <label>Add comment<textarea name="comment" className="field" rows={3} maxLength={1000} /></label>
    </>
  );
}

export function CardSummary({ card, names }) {
  return (
    <>
      {!!card.tags?.length && <span className="chips mt-2">
        {card.tags.map((tag) => <span className="card-tag" style={tagStyle(tag.color)} key={tag.id}>{tag.title}</span>)}
      </span>}
      {!!card.assignee_ids?.length && <span className="chips mt-2">
        {card.assignee_ids.map((id) => <span className="user-chip" key={id}>{names.get(id) ?? `#${id}`}</span>)}
      </span>}
    </>
  );
}
