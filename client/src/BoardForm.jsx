import { useEffect, useRef, useState } from "react";

const inputClass = "min-w-0 rounded border border-slate-400 bg-white p-2";
const buttonClass = "rounded border border-slate-400 px-3 py-2 disabled:opacity-50";
const defaultColumns = [
  { id: 1, name: "To Do", is_workflow_start: false, is_completion: false },
  { id: 2, name: "Doing", is_workflow_start: true, is_completion: false },
  { id: 3, name: "Done", is_workflow_start: false, is_completion: true },
];

function ColumnSetup({ columns, setColumns }) {
  const nextId = useRef(4);

  function moveColumn(index, offset) {
    const reordered = [...columns];
    const [column] = reordered.splice(index, 1);
    reordered.splice(index + offset, 0, column);
    setColumns(reordered);
  }

  function addColumn() {
    setColumns([
      ...columns,
      { id: nextId.current++, name: "", is_workflow_start: false, is_completion: false },
    ]);
  }

  function boundarySelect(label, flag) {
    return (
      <label className="grid gap-1">
        {label}
        <select className={inputClass} value={columns.find((column) => column[flag])?.id ?? ""} onChange={(event) => {
          const id = Number(event.target.value);
          setColumns(columns.map((column) => ({ ...column, [flag]: column.id === id })));
        }}>
          <option value="">None</option>
          {columns.map((column, index) => (
            <option key={column.id} value={column.id}>{column.name.trim() || `Column ${index + 1}`}</option>
          ))}
        </select>
      </label>
    );
  }

  return (
    <fieldset className="grid min-w-0 gap-3 rounded border border-slate-200 p-3">
      <legend className="px-1 font-medium">Columns</legend>
      <ol className="space-y-2">
        {columns.map((column, index) => (
          <li className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]" key={column.id}>
            <input
              className={inputClass}
              aria-label={`Column ${index + 1} name`}
              value={column.name}
              maxLength={100}
              required
              onChange={(event) => {
                const name = event.target.value;
                setColumns(columns.map((entry) => entry.id === column.id ? { ...entry, name } : entry));
              }}
            />
            <div className="flex gap-1">
              <button type="button" className={buttonClass} aria-label={`Move column ${index + 1} up`}
                disabled={index === 0} onClick={() => moveColumn(index, -1)}>↑</button>
              <button type="button" className={buttonClass} aria-label={`Move column ${index + 1} down`}
                disabled={index === columns.length - 1} onClick={() => moveColumn(index, 1)}>↓</button>
              <button type="button" className={buttonClass} aria-label={`Remove column ${index + 1}`}
                disabled={columns.length === 1} onClick={() => {
                  setColumns(columns.filter((entry) => entry.id !== column.id));
                }}>Remove</button>
            </div>
          </li>
        ))}
      </ol>
      <button type="button" className={`${buttonClass} justify-self-start`} onClick={addColumn}>Add column</button>
      <div className="grid gap-3 sm:grid-cols-2">
        {boundarySelect("Workflow start column", "is_workflow_start")}
        {boundarySelect("Completion column", "is_completion")}
      </div>
    </fieldset>
  );
}

export default function BoardForm({ board, onSave, onCancel, saving }) {
  const [columns, setColumns] = useState(defaultColumns);
  const [error, setError] = useState("");
  const nameInput = useRef(null);
  const creating = !board;
  const calendarChoice = board?.publish_to_google_calendar;

  useEffect(() => {
    nameInput.current.focus();
  }, []);

  async function submit(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const calendar = fields.get("calendar");
    const settings = {
      name: fields.get("name").trim(),
      theme: fields.get("theme") || null,
      background_image_key: fields.get("background").trim() || null,
      publish_to_google_calendar: calendar === "" ? null : calendar === "enabled",
    };
    setError("");
    try {
      const data = creating
        ? { ...settings, columns: columns.map(({ id, ...column }) => ({ ...column, name: column.name.trim() })) }
        : settings;
      await onSave(data);
    } catch (error) {
      setError(error.message);
    }
  }

  return (
    <form aria-label={creating ? "Create board" : "Board settings"} onSubmit={submit}>
      <fieldset className="grid min-w-0 gap-4 disabled:opacity-70" disabled={saving}>
        <label className="grid gap-1">
          Board name
          <input ref={nameInput} className={inputClass} name="name" defaultValue={board?.name ?? ""}
            maxLength={100} required />
        </label>
        {creating && <ColumnSetup columns={columns} setColumns={setColumns} />}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1">
            Board theme
            <select className={inputClass} name="theme" defaultValue={board?.theme ?? ""}>
              <option value="">Inherit from project</option>
              <option value="olive">Olive</option>
              <option value="slate">Slate</option>
              <option value="clay">Clay</option>
            </select>
          </label>
          <label className="grid gap-1">
            Google Calendar publishing
            <select className={inputClass} name="calendar" defaultValue={
              calendarChoice == null ? "" : calendarChoice ? "enabled" : "disabled"
            }>
              <option value="">Inherit from project</option>
              <option value="enabled">Enabled</option>
              <option value="disabled">Disabled</option>
            </select>
          </label>
        </div>
        <label className="grid gap-1">
          Background image key
          <input className={inputClass} name="background" defaultValue={board?.background_image_key ?? ""}
            placeholder="Inherit from project" maxLength={128} />
        </label>
        <p className="text-sm text-slate-600">Appearance and calendar publishing take effect when those features are available.</p>
        {error && <p role="alert">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <button className="rounded bg-slate-900 px-4 py-2 text-white">
            {saving ? "Saving…" : creating ? "Create board" : "Save board settings"}
          </button>
          <button type="button" className={buttonClass} onClick={onCancel}>Cancel</button>
        </div>
      </fieldset>
    </form>
  );
}
