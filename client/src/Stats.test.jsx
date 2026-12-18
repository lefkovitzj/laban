import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

import Stats from "./Stats.jsx";

const board = {
  id: 31, project_id: 23,
  columns: [
    { id: 1, name: "Ready" }, { id: 2, name: "Doing", is_workflow_start: true },
    { id: 3, name: "Review" }, { id: 4, name: "Done", is_completion: true },
  ],
};

function card(id, column_id, due_date = null) {
  return { id, title: `Task ${id}`, column_id, due_date };
}

function timing(card_id, created, started, finished) {
  const at = (day) => day ? new Date(2026, 2, day, 12).toISOString() : null;
  return { card_id, created_at: at(created), started_at: at(started), completed_at: at(finished) };
}

async function mount(cards, timings) {
  const open = vi.fn();
  const fetchApi = vi.fn(async () => Response.json(timings));
  vi.stubGlobal("fetch", fetchApi);
  render(<Stats cards={cards} board={board} today="2026-03-15" open={open} />);
  await screen.findByText("Aging work");
  expect(fetchApi).toHaveBeenCalledWith("/api/projects/23/boards/31/timings", expect.anything());
  return open;
}

function value(label) {
  return screen.getByText(label).nextElementSibling.textContent;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test("computes board counts, inclusive throughput periods and medians from recorded transitions", async () => {
  await mount([
    card(1, 1, "2026-03-14"), card(2, 2, "2026-03-15"), card(3, 4, "2026-03-01"), card(4, 4),
  ], [timing(1, 1), timing(2, 1, 10), timing(3, 2, 5, 9), timing(4, 1, 7, 8)]);
  expect(value("Total cards")).toBe("4");
  expect(value("Open")).toBe("2");
  expect(value("Completion")).toBe("50%");
  expect(value("Overdue today")).toBe("1");
  expect(screen.getByText("Done").parentElement.lastElementChild.textContent).toBe("2");
  expect(value("Throughput")).toBe("1");
  expect(value("Median cycle time")).toBe("2.5 days");
  expect(value("Median lead time")).toBe("7 days");
  expect(value("Median work item age")).toBe("5 days");
  fireEvent.change(screen.getByLabelText("Throughput period"), { target: { value: "14" } });
  expect(value("Throughput")).toBe("2");
});

test("orders started open work by age, retains reopened work and marks missing samples", async () => {
  const open = await mount([
    card(1, 2), card(2, 1), card(3, 3), card(4, 4), card(5, 4),
  ], [timing(1, 1, 12), timing(2, 1, 5), timing(5, 8, null, 15)]);
  expect(value("Work in progress")).toBe("3");
  expect(value("Median work item age")).toBe("6.5 days");
  expect(value("Median cycle time")).toBe("—");
  expect(value("Median lead time")).toBe("7 days");
  expect(screen.getByText(/Creation to completion · 1 measured/)).toBeTruthy();
  expect(screen.getByText(/Missing completion dates/)).toBeTruthy();
  const rows = within(screen.getByRole("list")).getAllByRole("button");
  expect(rows.map((row) => row.querySelector("strong").textContent)).toEqual(["10 days", "3 days", "Start unknown"]);
  fireEvent.click(rows[0]);
  expect(open).toHaveBeenCalledWith(expect.objectContaining({ id: 2 }));
});

test("empty boards show zero counts and unavailable timings", async () => {
  await mount([], []);
  expect(value("Completion")).toBe("0%");
  expect(value("Throughput")).toBe("0");
  expect(value("Median lead time")).toBe("—");
  expect(screen.getByText("No work in progress.")).toBeTruthy();
});
