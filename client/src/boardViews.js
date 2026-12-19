export const boardViews = {
  kanban: "Kanban",
  scrum: "Scrum",
  calendar: "Calendar",
  timeline: "Timeline",
  stats: "Stats",
};

export function enabledViews(project) {
  return Object.keys(boardViews).filter((id) => !project.enabled_views || project.enabled_views.includes(id));
}
