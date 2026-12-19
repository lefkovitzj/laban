import { useCallback, useEffect, useRef, useState } from "react";

import { boardViews } from "./boardViews.js";

// Kanban uses the board URL without a view query.
const views = new Set(Object.keys(boardViews).filter((id) => id !== "kanban"));

function readRoute() {
  const match = location.pathname.match(/^\/projects\/(\d+)(?:\/boards\/(\d+)(?:\/cards\/(\d+)|\/(settings))?)?\/?$/);
  const backlog = location.pathname.match(/^\/projects\/(\d+)\/backlog(?:\/cards\/(\d+))?\/?$/);
  const view = new URLSearchParams(location.search).get("view");
  return {
    backlog: !!backlog,
    projectId: backlog ? Number(backlog[1]) : match ? Number(match[1]) : null,
    boardId: match?.[2] ? Number(match[2]) : null,
    settings: Boolean(match?.[4]),
    cardId: backlog?.[2] ? Number(backlog[2]) : match?.[3] ? Number(match[3]) : null,
    view: views.has(view) ? view : null,
    path: location.pathname + location.search,
  };
}

export function workspacePath(projectId, boardId, cardId, view) {
  let path = `/projects/${projectId}`;
  if (view === "backlog") path += "/backlog";
  else if (boardId) path += `/boards/${boardId}`;
  if (cardId) path += `/cards/${cardId}`;
  if (views.has(view)) path += `?view=${view}`;
  return path;
}

export function boardSettingsPath(projectId, boardId, view) {
  const path = workspacePath(projectId, boardId) + "/settings";
  return views.has(view) ? path + `?view=${view}` : path;
}

export default function useWorkspaceRoute(onShowWorkspace) {
  const [route, setRoute] = useState(readRoute);
  const beforeLeave = useRef(null);
  const [revision, setRevision] = useState(0);
  const navigate = useCallback((path, replace = false) => {
    if (path === location.pathname + location.search) return;
    if (replace) history.replaceState(null, "", path);
    else history.pushState(null, "", path);
    setRoute(readRoute());
  }, []);

  useEffect(() => {
    async function restore() {
      const next = readRoute();
      const allowed = !beforeLeave.current || await beforeLeave.current();
      if (next.path !== location.pathname + location.search) return;
      if (!allowed) {
        history.pushState(null, "", route.path);
        return;
      }
      setRoute(next);
      setRevision((value) => value + 1);
      onShowWorkspace?.();
    }
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, [route.path, onShowWorkspace]);

  return { ...route, navigate, revision, beforeLeave };
}
