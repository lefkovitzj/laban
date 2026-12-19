import { useMemo } from "react";

import { appearanceProps } from "./Appearance.jsx";
import Cards from "./Cards.jsx";

export default function Backlog({ project, workspace, accountId }) {
  // The list uses the same card controls as a board, with one unassigned column.
  const backlog = useMemo(() => ({
    project_id: project.id,
    backlog: true,
    columns: [{ id: null, name: "Ranked cards" }],
    destinations: workspace.boards ?? [],
  }), [project.id, workspace.boards]);

  return (
    <section {...appearanceProps(project)} aria-labelledby="backlog-title">
      <header className="workspace-hero">
        <div>
          <p className="muted">{project.name}</p>
          <h2 id="backlog-title">Backlog</h2>
        </div>
      </header>
      {workspace.loadError && <p role="alert">{workspace.loadError}
        <button className="text-button ml-2" onClick={workspace.reload}>Retry loading boards</button>
      </p>}
      <div className="workspace-section">
        <Cards board={backlog} view="backlog" accountId={accountId} route={workspace.route} />
      </div>
    </section>
  );
}
