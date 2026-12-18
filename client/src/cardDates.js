import { useEffect, useState } from "react";

// Due dates are calendar days. Converting to UTC can shift the date.
export function dateKey(date) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

export function useToday() {
  const [today, setToday] = useState(() => dateKey(new Date()));
  useEffect(() => {
    const now = new Date();
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const timer = setTimeout(() => setToday(dateKey(new Date())), midnight - now);
    return () => clearTimeout(timer);
  }, [today]);
  return today;
}

export function cardState(card, completion, today) {
  if (card.column_id === completion) return "done";
  return card.due_date && card.due_date < today ? "overdue" : "open";
}
