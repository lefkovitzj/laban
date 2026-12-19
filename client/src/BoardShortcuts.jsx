import { useEffect, useRef, useState } from "react";
import { CardDialog } from "./Collaboration.jsx";

const edits = {
  e: ["title", "Edit title"],
  d: ["description", "Edit description"],
  t: ["tags", "Manage tags"],
  c: ["comment", "Add comment"],
  a: ["assignees", "Manage assignees"],
  u: ["due_date", "Set due date"],
  g: ["start_date", "Set start date"],
  s: ["column_id", "Change status"],
};

function cardButton(element) {
  return element?.matches("button") ? element : element?.querySelector("button");
}

export default function BoardShortcuts({ board, cards, completion, editor, controls, busy, open, save, search }) {
  const [guide, setGuide] = useState(false);
  const trigger = useRef(null);
  const pending = useRef(null);

  // A column change can remount the button or remove it from filtered results.
  useEffect(() => {
    if (!pending.current) return;
    const { id, source } = pending.current;
    pending.current = null;
    if (document.activeElement !== document.body && document.activeElement !== source) return;
    const moved = document.querySelector(`[data-card="${id}"]`);
    (cardButton(moved) ?? trigger.current).focus();
  }, [cards]);

  useEffect(() => {
    function handleKey(event) {
      if (busy || guide || event.defaultPrevented || event.isComposing || event.ctrlKey ||
          event.metaKey || event.altKey ||
          (editor ? !controls.current?.canUseShortcuts() : document.querySelector("dialog[open]")) ||
          event.target.closest?.("input, textarea, select, [contenteditable], [role=textbox]")) return;

      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
      if (event.shiftKey && key !== "?") return;
      if (key === "?" || key === "/" || key === "n") {
        event.preventDefault();
        if (event.repeat) return;
        if (key === "?") setGuide(true);
        else if (key === "/") {
          if (editor) open(null);
          search();
        } else if (!board.read_only) open({ column_id: board.columns[0].id });
        return;
      }

      const target = editor
        ? document.querySelector(`[data-card="${editor.id}"]`)
        : document.activeElement?.closest("[data-card]") ?? document.querySelector("[data-card]:hover");
      const card = editor ?? cards.find((item) => item.id === Number(target?.dataset.card));
      if (!card) return;
      if (key === "ArrowUp" || key === "ArrowDown") {
        event.preventDefault();
        if (!target) return;
        const group = target.closest("[data-column]") ?? document;
        const items = [...group.querySelectorAll("[data-card]")];
        const next = items[items.indexOf(target) + (key === "ArrowUp" ? -1 : 1)];
        if (!next) return;
        if (editor) open(cards.find((item) => item.id === Number(next.dataset.card)));
        else cardButton(next)?.focus();
        return;
      }
      if (board.read_only || event.repeat) return;
      if (Object.hasOwn(edits, key) || key === "Delete") {
        event.preventDefault();
        const field = key === "Delete" ? "delete" : board.backlog && key === "s" ? "move" : edits[key][0];
        if (editor) controls.current.focusField(field);
        else open(card, field);
        return;
      }
      if (board.backlog) return;
      if (key === "b") {
        event.preventDefault();
        save({ ...card, column_id: null, position: null });
        return;
      }
      if (!["ArrowLeft", "ArrowRight", "x"].includes(key)) return;
      event.preventDefault();
      const index = board.columns.findIndex((column) => column.id === card.column_id);
      const next = key === "x" ? completion : board.columns[index + (key === "ArrowLeft" ? -1 : 1)]?.id;
      if (!next || next === card.column_id) return;
      const moved = { ...card, column_id: next, position: null };
      if (editor) {
        save(moved, false, editor);
        return;
      }
      pending.current = { id: card.id, source: document.activeElement };
      save(moved).then((success) => {
        if (!success) pending.current = null;
      });
    }
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  });

  const rows = [
    ["?", "Show shortcuts"], ["/", "Search cards"], ["↑ / ↓", "Previous or next card"],
    ...board.read_only ? [] : [
      ["N", "New card"],
      ...(board.backlog ? [] : [["← / →", "Move to adjacent column"], ["B", "Move to backlog"]]),
      ...Object.entries(edits).map(([key, [, label]]) => [key.toUpperCase(), board.backlog && key === "s" ? "Move to board" : label]),
      ...(completion ? [["X", "Mark complete"]] : []),
      ["Delete", "Review deletion"], ["Ctrl/⌘ + Enter", "Save edits"],
    ],
    ["Esc", "Cancel edits or close dialog"],
  ];

  return (
    <>
      <button ref={trigger} className="button button-compact" aria-haspopup="dialog"
        aria-keyshortcuts="?" onClick={() => setGuide(true)}>Shortcuts</button>
      {guide && <CardDialog title="Board shortcuts" close={() => setGuide(false)}>
        <p className="muted text-sm">Open, focus or point at a card. Shortcuts pause in fields and while you have unsaved edits.</p>
        <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          {rows.map(([key, label]) => (
            <div className="contents" key={key}>
              <dt className="text-right"><kbd className="font-semibold">{key}</kbd></dt>
              <dd>{label}</dd>
            </div>
          ))}
        </dl>
      </CardDialog>}
    </>
  );
}
