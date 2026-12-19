import { useRef, useState } from "react";
import { api } from "./api.js";

export function appearanceProps(project, board) {
  const key = board?.background_image_key ?? project.background_image_key;
  return {
    "data-theme": board?.theme ?? project.theme ?? "olive",
    style: key ? { "--background-image": `url("/api/projects/${project.id}/backgrounds/${encodeURIComponent(key)}")` } : { "--background-image": "none" },
  };
}

export function AppearanceFields({ project, board, onEdit, onReading }) {
  const input = useRef(null);
  const reader = useRef(null);
  const [theme, setTheme] = useState(board ? board.theme ?? "" : project.theme ?? "olive");
  const [key, setKey] = useState((board ?? project).background_image_key ?? "");
  const [preview, setPreview] = useState("");
  const [error, setError] = useState("");
  const inherited = board && !key && !preview;
  const props = appearanceProps(project, {
    theme: theme || null, background_image_key: key || (board ? null : ""),
  });

  function choose(file) {
    reader.current?.abort();
    onEdit?.();
    setPreview("");
    setError("");
    onReading(false);
    if (!file) return;
    if (file.size > 5 * 1024 * 1024 || !["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setError("Choose a JPEG, PNG or WebP up to 5 MiB.");
      input.current.value = "";
      return;
    }
    const next = new FileReader();
    reader.current = next;
    onReading(true);
    next.onload = () => setPreview(next.result);
    next.onerror = () => setError("Unable to read this image.");
    next.onloadend = () => onReading(false);
    next.readAsDataURL(file);
  }

  return (
    <div className="grid min-w-0 gap-3">
      <label className="grid gap-1">
        {board ? "Board theme" : "Project theme"}
        <select className="field" name="theme" value={theme} onChange={(event) => setTheme(event.target.value)}>
          {board && <option value="">Inherit from project</option>}
          <option value="olive">Olive</option>
          <option value="slate">Slate</option>
          <option value="clay">Clay</option>
        </select>
      </label>
      <div className="workspace-hero appearance-preview" {...props}
        style={preview ? { "--background-image": `url("${preview}")` } : props.style}>
        <strong>{board?.name || project.name}</strong>
      </div>
      <label className="grid gap-1">
        Background image
        <input type="file" className="field min-w-0 w-full file:mr-3 file:cursor-pointer file:font-semibold"
          accept="image/jpeg,image/png,image/webp" ref={input} onChange={(event) => choose(event.target.files[0])} />
      </label>
      <p className="muted text-sm">Static JPEG, PNG or WebP up to 5 MiB and 16 megapixels.
        {inherited && " Using the project background."}</p>
      {error && <p role="alert">{error}</p>}
      <input type="hidden" name="background" value={key} />
      {preview && <input type="hidden" name="upload" value={preview.split(",")[1]} />}
      {(preview || key) && <button type="button" className="text-button justify-self-start" onClick={() => {
        input.current.value = "";
        choose(null);
        setKey("");
      }}>{board ? "Use project background" : "Remove background"}</button>}
    </div>
  );
}

export function appearanceData(fields) {
  return {
    theme: fields.get("theme") || null,
    background_image_key: fields.get("background") || null,
    background_upload: fields.get("upload") || undefined,
  };
}

export function ProjectAppearance({ project, onProjectUpdated }) {
  const [saving, setSaving] = useState(false);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  async function submit(event) {
    event.preventDefault();
    if (reading || saving) return;
    setSaving(true);
    setError("");
    try {
      const data = appearanceData(new FormData(event.currentTarget));
      onProjectUpdated(await api(`/projects/${project.id}/appearance`, { method: "PUT", data }));
      setSaved(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="surface" aria-label="Project appearance" onSubmit={submit} onChange={() => setSaved(false)}>
      <fieldset disabled={saving} className="grid min-w-0 gap-3">
        <legend className="text-xl font-semibold mb-2">Appearance</legend>
        <p className="muted">Boards use these defaults unless you override them in Board settings.</p>
        <AppearanceFields key={project.background_image_key ?? "default"} project={project} onReading={setReading} />
        {error && <p role="alert">{error}</p>}
        <div className="flex items-center gap-3">
          <button className="button" disabled={reading}>Save appearance</button>
          {saved && <span role="status">Appearance saved</span>}
        </div>
      </fieldset>
    </form>
  );
}
