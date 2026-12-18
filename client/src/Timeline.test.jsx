import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

import Timeline from "./Timeline.jsx";

const board = { columns: [{ id: 1, name: "Doing" }, { id: 2, name: "Done", is_completion: true }] };
const card = { id: 7, title: "Work", column_id: 1, start_date: "2026-03-07", due_date: "2026-03-09" };

function mount(cards) {
  const open = vi.fn();
  render(<Timeline board={board} cards={cards} today="2026-03-09" open={open} />);
  return open;
}

afterEach(cleanup);

test("draws inclusive ranges across daylight saving and opens the selected card", () => {
  const open = mount([card, { ...card, id: 8, title: "Finish", start_date: null, due_date: "2026-03-10" }]);
  const work = screen.getByRole("button", { name: /Work/ });
  const finish = screen.getByRole("button", { name: /Finish/ });
  expect(work.querySelector(".timeline-bar").style.width).toBe("75%");
  expect(finish.querySelector(".timeline-bar").style.left).toBe("75%");
  expect(finish.querySelector(".timeline-bar").style.width).toBe("25%");
  expect(screen.getByText("Today")).toBeTruthy();
  fireEvent.click(work.querySelector(".timeline-bar"));
  expect(open).toHaveBeenCalledWith(card);
});

test("shows one-day entries, handles completed and overdue work and excludes undated cards", () => {
  mount([
    { ...card, due_date: null },
    { ...card, id: 8, title: "Late", start_date: null, due_date: "2026-03-07" },
    { ...card, id: 9, title: "Closed", column_id: 2, due_date: "2026-03-07" },
    { ...card, id: 10, title: "Later", start_date: null, due_date: null },
  ]);
  expect(screen.getByText("Starts Mar 7, 2026")).toBeTruthy();
  expect(screen.getByRole("button", { name: /Late/ }).dataset.state).toBe("overdue");
  expect(screen.getByRole("button", { name: /Closed/ }).dataset.state).toBe("done");
  expect(screen.queryByText("Later")).toBeNull();
  expect(screen.queryByText("Today")).toBeNull();
});

test("explains how to populate an empty timeline", () => {
  mount([]);
  expect(screen.getByText(/Set a start or due date/)).toBeTruthy();
});
