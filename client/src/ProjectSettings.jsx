import { useEffect, useState } from "react";

import { boardViews, enabledViews } from "./boardViews.js";
import { ProjectAppearance } from "./Appearance.jsx";
import ProjectInvitations from "./ProjectInvitations.jsx";
import { api } from "./api.js";

function BoardViewSettings({ project, onProjectUpdated }) {
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const current = enabledViews(project);
  const selected = draft ?? current;
  const hasKanban = selected.includes("kanban");
  const hasScrum = selected.includes("scrum");
  const changed = selected.length !== current.length || selected.some((id) => !current.includes(id));

  async function submit(event) {
    event.preventDefault();
    if (!changed || saving || (!hasKanban && !hasScrum)) return;
    setSaving(true);
    setError("");
    try {
      const updated = await api(`/projects/${project.id}/views`, {
        method: "PUT", data: { enabled_views: selected },
      });
      onProjectUpdated(updated);
      setDraft(null);
      setSaved(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="surface" aria-label="Board views" onSubmit={submit}>
      <fieldset disabled={saving} className="grid gap-3">
        <legend className="text-xl font-semibold mb-2">Board views</legend>
        <p className="muted">Choose which views appear on every board in this project. Keep Kanban or Scrum enabled, or use both.</p>
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          {Object.entries(boardViews).map(([id, label]) => (
            <label key={id} className="flex items-center gap-2 py-1">
              <input type="checkbox" className="size-4 accent-[var(--accent)]" checked={selected.includes(id)}
                disabled={(id === "kanban" && !hasScrum) || (id === "scrum" && !hasKanban)}
                onChange={(event) => {
                  setDraft(event.target.checked ? [...selected, id] : selected.filter((item) => item !== id));
                  setSaved(false);
                  setError("");
                }} />
              {label}
            </label>
          ))}
        </div>
        {error && <p role="alert">{error}</p>}
        <div className="flex items-center gap-3">
          <button className="button" disabled={!changed}>Save board views</button>
          {saved && <span role="status">Board views saved</span>}
        </div>
      </fieldset>
    </form>
  );
}

function MemberAccess({ member, lastOwner, pending, onRoleChange, onRemove }) {
  const [role, setRole] = useState(member.role);
  const [confirmingRemoval, setConfirmingRemoval] = useState(false);

  if (lastOwner) return <p className="text-sm muted">The project must have at least one owner.</p>;

  return (
    <div className="mt-2 flex flex-wrap items-center gap-3">
      <form className="flex flex-wrap items-center gap-2" onSubmit={(event) => {
        event.preventDefault();
        onRoleChange(role);
      }}>
        <label className="flex items-center gap-2">
          Role
          <select className="button button-compact" value={role} onChange={(event) => setRole(event.target.value)} disabled={pending}>
            <option value="owner">Owner</option>
            <option value="member">Member</option>
          </select>
        </label>
        <button className="button button-compact" disabled={pending || role === member.role}>
          Save role
        </button>
      </form>
      {confirmingRemoval ? (
        <>
          <button className="text-button danger" disabled={pending} onClick={onRemove}>Confirm removal</button>
          <button className="text-button" disabled={pending} onClick={() => setConfirmingRemoval(false)}>Cancel</button>
        </>
      ) : (
        <button className="text-button" disabled={pending} onClick={() => setConfirmingRemoval(true)}>Remove access</button>
      )}
    </div>
  );
}

export default function ProjectSettings({
  project, accountId, invitationRevision, membershipRevision, onProjectUpdated, onAccessRemoved,
}) {
  const [name, setName] = useState(project.name);
  const [renaming, setRenaming] = useState(false);
  const [renameError, setRenameError] = useState("");
  const [members, setMembers] = useState(null);
  const [memberError, setMemberError] = useState("");
  const [updatingMembers, setUpdatingMembers] = useState(false);
  const [memberLoadAttempt, setMemberLoadAttempt] = useState(0);
  const path = `/projects/${project.id}`;
  const saving = renaming || updatingMembers;
  const ownerCount = members?.filter((member) => member.role === "owner").length;

  useEffect(() => {
    const controller = new AbortController();

    async function loadMembers() {
      try {
        const data = await api(`${path}/members`, { signal: controller.signal });
        if (!controller.signal.aborted) {
          setMembers(data);
          setMemberError("");
        }
      } catch (error) {
        if (!controller.signal.aborted) setMemberError(error.message);
      }
    }

    loadMembers();
    return () => controller.abort();
  }, [path, memberLoadAttempt, membershipRevision]);

  async function saveName(event) {
    event.preventDefault();
    setRenameError("");
    setRenaming(true);
    try {
      const updated = await api(path, { method: "PATCH", data: { name } });
      setName(updated.name);
      onProjectUpdated(updated);
    } catch (error) {
      setRenameError(error.message);
    } finally {
      setRenaming(false);
    }
  }

  async function updateAccess(member, role) {
    setMemberError("");
    setUpdatingMembers(true);
    try {
      const memberPath = `${path}/members/${member.id}`;
      if (role === null) {
        await api(memberPath, { method: "DELETE" });
        setMembers((current) => current.filter((entry) => entry.id !== member.id));
        if (member.id === accountId) onAccessRemoved();
      } else {
        await api(memberPath, { method: "PATCH", data: { role } });
        setMembers((current) => current.map((entry) => entry.id === member.id ? { ...entry, role } : entry));
        if (member.id === accountId) onProjectUpdated({ ...project, role });
      }
    } catch (error) {
      setMemberError(error.message);
    } finally {
      setUpdatingMembers(false);
    }
  }

  return (
    <div className="workspace-section grid gap-4">
      <section className="surface" aria-labelledby="project-settings-title">
        <h3 id="project-settings-title" className="text-xl font-semibold">Project details</h3>
        <form aria-label="Rename project" className="mt-3 grid max-w-sm gap-2" onSubmit={saveName}>
          <label className="grid gap-1">
            Project name
            <input className="field" value={name} onChange={(event) => setName(event.target.value)} maxLength={100} required />
          </label>
          {renameError && <p role="alert">{renameError}</p>}
          <button className="justify-self-start button" disabled={saving || name.trim() === project.name}>
            Save project name
          </button>
        </form>
      </section>
      <BoardViewSettings project={project} onProjectUpdated={onProjectUpdated} />
      <ProjectAppearance project={project} onProjectUpdated={onProjectUpdated} />
      <section className="surface" aria-labelledby="project-access-title">
        <h3 id="project-access-title" className="text-xl font-semibold">Project access</h3>
        {memberError && <p className="mt-3" role="alert">{memberError}</p>}
        {members === null && (
          memberError ? (
            <button className="mt-2 underline" onClick={() => {
              setMemberError("");
              setMemberLoadAttempt((current) => current + 1);
            }}>
              Retry loading project access
            </button>
          ) : <p className="mt-3">Loading project access…</p>
        )}
        {members && (
          <ul className="mt-3 divide-y divide-workspace">
            {members.map((member) => (
              <li className="py-3" key={member.id}>
                <p className="font-medium">{member.display_name}</p>
                <p className="break-words text-sm muted">{member.email} · <span className="capitalize">{member.role}</span></p>
                <MemberAccess
                  member={member}
                  lastOwner={member.role === "owner" && ownerCount === 1}
                  pending={saving}
                  onRoleChange={(role) => updateAccess(member, role)}
                  onRemove={() => updateAccess(member, null)}
                />
              </li>
            ))}
          </ul>
        )}
      </section>
      <ProjectInvitations projectId={project.id} revision={invitationRevision} />
    </div>
  );
}
