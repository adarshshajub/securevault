import { useMemo, useState, type ReactNode } from "react";
import type { AnyItem, FieldDef, SectionDef } from "./sections";
import { generatePassword } from "../lib/utils";
import { platform } from "../platform";
import { copySecret } from "../platform/clipboard";

type Form = Record<string, string>;

interface Props {
  section: SectionDef;
  items: AnyItem[];
  busy: boolean;
  clipboardClearSeconds: number;
  onSave: (item: Form & { id: string }) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  notify: (message: string) => void;
  /** Shown above the list, e.g. totals. */
  summary?: ReactNode;
  /** Extra content inside each item, e.g. payment progress. */
  renderDetails?: (item: AnyItem) => ReactNode;
  /** List order (defaults to alphabetical). */
  compare?: (a: AnyItem, b: AnyItem) => number;
}

function emptyForm(section: SectionDef): Form {
  return Object.fromEntries(
    section.fields.map((f) => [f.key, f.kind === "select" ? f.options![0] : ""])
  );
}

const asRecord = (item: AnyItem) => item as unknown as Record<string, string>;

export function ItemSection({
  section,
  items,
  busy,
  clipboardClearSeconds,
  onSave,
  onDelete,
  notify,
  summary,
  renderDetails,
  compare,
}: Props) {
  const [form, setForm] = useState<Form | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formError, setFormError] = useState("");
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const byName = (a: AnyItem, b: AnyItem) =>
      section.primary(asRecord(a)).localeCompare(section.primary(asRecord(b)));
    const sorted = [...items].sort((a, b) => compare?.(a, b) || byName(a, b));
    if (!q) return sorted;
    return sorted.filter((item) => {
      const r = asRecord(item);
      return [section.primary(r), section.secondary(r), section.meta?.(r) ?? ""]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [items, query, section, compare]);

  function openNew() {
    setEditingId(null);
    setForm(emptyForm(section));
    setFormError("");
  }

  function openEdit(item: AnyItem) {
    const r = asRecord(item);
    setEditingId(item.id);
    setForm(
      Object.fromEntries(section.fields.map((f) => [f.key, r[f.key] ?? ""]))
    );
    setFormError("");
  }

  function close() {
    setForm(null);
    setEditingId(null);
    setFormError("");
  }

  async function submit() {
    if (!form) return;

    const cleaned: Form = Object.fromEntries(
      Object.entries(form).map(([k, v]) => [k, k === "content" || k === "notes" ? v : v.trim()])
    );
    const trimmed = section.prepare?.(cleaned) ?? cleaned;

    const missing = section.fields.find((f) => f.required && !trimmed[f.key]?.trim());
    if (missing) {
      setFormError(`${missing.label} is required.`);
      return;
    }

    const invalid = section.validate?.(trimmed);
    if (invalid) {
      setFormError(invalid);
      return;
    }

    try {
      await onSave({ ...trimmed, id: editingId ?? crypto.randomUUID() });
      close();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Unable to save.");
    }
  }

  async function remove(item: AnyItem) {
    const name = section.primary(asRecord(item));
    if (!window.confirm(`Delete "${name}" permanently? This cannot be undone.`)) return;
    await onDelete(item.id);
    if (editingId === item.id) close();
  }

  function toggleReveal(id: string) {
    setRevealed((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function copy(value: string, label: string) {
    try {
      await copySecret(value, clipboardClearSeconds);
      const keyboardNote = platform === "android" ? " Your keyboard may keep its own copy." : "";
      notify(`${label} copied — clipboard clears in ${clipboardClearSeconds}s.${keyboardNote}`);
    } catch {
      notify("Couldn't copy. Please try again.");
    }
  }

  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h2>{section.title}</h2>
          <p>{section.hint}</p>
        </div>
        <button className="primary-button" onClick={openNew}>
          + Add {section.singular}
        </button>
      </div>

      {form && (
        <div className="form-panel">
          <h3>{editingId ? `Edit ${section.singular}` : `Add ${section.singular}`}</h3>

          <div className="form-grid">
            {section.fields.map((field) => (
              <FieldInput
                key={field.key}
                field={field}
                value={form[field.key] ?? ""}
                onChange={(value) => setForm({ ...form, [field.key]: value })}
              />
            ))}
          </div>

          {formError && <div className="error">{formError}</div>}

          <div className="form-actions">
            <button onClick={close}>Cancel</button>
            <button className="primary-button" onClick={submit} disabled={busy}>
              {busy ? "Saving…" : editingId ? "Update" : "Save"}
            </button>
          </div>
        </div>
      )}

      {items.length > 0 && summary}

      {items.length > 0 && (
        <input
          className="search-input"
          type="search"
          placeholder={`Search ${section.title}…`}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoComplete="off"
        />
      )}

      <div className="items">
        {filtered.map((item) => {
          const r = asRecord(item);
          const isRevealed = revealed.has(item.id);
          const hasSecret = section.shownSecrets.some((key) => r[key]);

          return (
            <div className="vault-item" key={item.id}>
              <div className="item-icon">{section.icon}</div>

              <div className="item-main">
                <h3>{section.primary(r)}</h3>
                <span>{section.secondary(r)}</span>

                {section.shownSecrets
                  .filter((key) => r[key])
                  .map((key) => {
                    const field = section.fields.find((f) => f.key === key)!;
                    const label = field.shortLabel ?? field.label;
                    const shown = field.display
                      ? field.display(r[key], isRevealed)
                      : isRevealed
                        ? r[key]
                        : "•".repeat(Math.min(r[key].length, 12));

                    return (
                      <div className="sensitive-value" key={key}>
                        <span className="sensitive-label">{label}</span>
                        <span className={key === "content" ? "sensitive-text multiline" : "sensitive-text"}>
                          {shown}
                        </span>
                        <button
                          className="icon-button"
                          title="Copy"
                          aria-label={`Copy ${label}`}
                          onClick={() => copy(r[key], label)}
                        >
                          📋
                        </button>
                      </div>
                    );
                  })}

                {renderDetails?.(item)}

                {section.meta?.(r) && <small>{section.meta(r)}</small>}
                {isRevealed && r.notes && <p className="item-notes">{r.notes}</p>}
              </div>

              <div className="item-actions">
                {(hasSecret || r.notes) && (
                  <button onClick={() => toggleReveal(item.id)}>
                    {!hasSecret ? (isRevealed ? "Hide notes" : "Notes") : isRevealed ? "Hide" : "Show"}
                  </button>
                )}
                <button onClick={() => openEdit(item)}>Edit</button>
                <button className="danger-button" onClick={() => remove(item)} disabled={busy}>
                  Delete
                </button>
              </div>
            </div>
          );
        })}

        {items.length > 0 && filtered.length === 0 && (
          <div className="empty">No matches for “{query}”.</div>
        )}

        {items.length === 0 && !form && (
          <div className="empty-large">
            <div>{section.icon}</div>
            <h3>No {section.title} yet</h3>
            <p>Add your first {section.singular} to your encrypted vault.</p>
            <button className="primary-button" onClick={openNew}>
              + Add {section.singular}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

function FieldInput({
  field,
  value,
  onChange,
}: {
  field: FieldDef;
  value: string;
  onChange: (value: string) => void;
}) {
  const [visible, setVisible] = useState(false);
  const id = `field-${field.key}`;
  const label = (
    <label htmlFor={id}>
      {field.label}
      {field.required && " *"}
    </label>
  );
  const handle = (raw: string) => onChange(field.parse ? field.parse(raw) : raw);

  if (field.kind === "select") {
    return (
      <div className={field.full ? "full" : undefined}>
        {label}
        <select id={id} value={value} onChange={(e) => handle(e.target.value)}>
          {field.options!.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      </div>
    );
  }

  if (field.kind === "textarea") {
    return (
      <div className={field.full ? "full" : undefined}>
        {label}
        <textarea
          id={id}
          value={value}
          onChange={(e) => handle(e.target.value)}
          placeholder={field.placeholder}
          autoComplete="off"
          spellCheck={false}
        />
      </div>
    );
  }

  const masked = field.secret && !visible;

  return (
    <div className={field.full ? "full" : undefined}>
      {label}
      <div className="input-with-actions">
        <input
          id={id}
          type={masked ? "password" : field.kind === "date" ? "date" : "text"}
          value={field.format ? field.format(value) : value}
          onChange={(e) => handle(e.target.value)}
          placeholder={field.placeholder}
          inputMode={field.kind === "numeric" ? "numeric" : field.kind === "money" ? "decimal" : undefined}
          autoComplete={field.secret ? "new-password" : "off"}
          spellCheck={false}
        />
        {field.secret && (
          <button type="button" onClick={() => setVisible((v) => !v)}>
            {visible ? "Hide" : "Show"}
          </button>
        )}
        {field.generator && (
          <button
            type="button"
            onClick={() => {
              onChange(generatePassword());
              setVisible(true);
            }}
          >
            Generate
          </button>
        )}
      </div>
    </div>
  );
}
