/**
 * A Bot's Memory tab (beside its threads, Roster, Files, Terminal and Browser): its personality (voice, role,
 * standing rules) and the memories it saved, kept by the bot-memory Paseo plugin on its host. The bot saves
 * memories and updates its personality with the plugin's tools; you can edit, add and delete them here.
 * Without the plugin, the personality is still the bot's (settings.json's instructions, its system prompt).
 */
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Brain, Check, Pencil, Plus, RefreshCw, Search, Trash2, X } from "lucide-react";
import { ago, errorMessage } from "./api";
import { openSettings } from "./settingsStore";
import {
  deleteBotMemory,
  MEMORY_CATEGORIES,
  saveBotMemory,
  saveBotPersonality,
  useBotMemory,
  type MemoryCategory,
  type MemoryEntry,
} from "./botMemoryStore";

const CATEGORY_LABEL: Record<MemoryCategory, string> = {
  preference: "Preference",
  decision: "Decision",
  project: "Project",
  fact: "Fact",
  note: "Note",
};
const PERSONALITY_MAX = 16000;

type Draft = { key?: string; title: string; category: MemoryCategory; content: string };

export function BotMemory({
  botId,
  host,
  localDaemon,
  botName,
  hostLabel,
  revision,
  online,
  onNotice,
}: {
  botId: string;
  host?: string;
  localDaemon?: boolean;
  botName: string;
  hostLabel: string;
  /** Changes as the bot's threads start and finish turns: what they saved shows when a turn ends. */
  revision: string;
  online: boolean;
  onNotice: (text: string) => void;
}) {
  const { data, loading, error, reload } = useBotMemory(botId, host);
  const available = data?.available ?? false;

  // Read again when a turn ends (the bot may have saved a memory) and as the window comes back.
  const firstRevision = useRef(revision);
  useEffect(() => {
    if (revision === firstRevision.current) return;
    firstRevision.current = revision;
    const t = setTimeout(() => void reload(), 400);
    return () => clearTimeout(t);
  }, [revision, reload]);
  useEffect(() => {
    const onFocus = () => void reload();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [reload]);

  return (
    <section className="hq-memory" aria-label="Bot memory">
      <header className="hq-roster-head">
        <div className="hq-roster-head-top">
          <div className="hq-roster-title">
            <h3>Memory</h3>
            <span className="hq-pill" data-tip={hostLabel}>
              {botName}
            </span>
            {available && (
              <span className="hq-pill">
                {data!.memories.length} memor{data!.memories.length === 1 ? "y" : "ies"}
              </span>
            )}
          </div>
          <div className="hq-roster-actions">
            <button
              type="button"
              className="icon-btn"
              aria-label="Refresh memory"
              data-tip="Read the bot’s memory again"
              disabled={loading}
              onClick={() => void reload()}
            >
              <RefreshCw size={14} className={loading ? "hq-memory-spin" : undefined} aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>
      <div className="hq-roster-body hq-memory-body">
        {!data && error ? (
          <div className="hq-memory-banner" role="alert">
            <p>Couldn’t read this bot’s memory: {error}</p>
            <button type="button" className="secondary" onClick={() => void reload()}>
              Try again
            </button>
          </div>
        ) : !data ? (
          <p className="hq-memory-muted">Reading the bot’s memory…</p>
        ) : (
          <>
            {!available && (
              <div className="hq-memory-banner" data-tone="info">
                <Brain size={15} aria-hidden="true" />
                <p>
                  The <code>bot-memory</code> plugin isn’t running on {hostLabel}, so this bot can’t save memories
                  yet. New threads still use the personality in the bot’s settings.{" "}
                  {localDaemon && !host ? (
                    <button type="button" className="secondary" onClick={() => openSettings("runtime")}>
                      Local daemon settings…
                    </button>
                  ) : "Install the plugin on that host to use memory."}
                </p>
              </div>
            )}
            <Personality
              key={botId}
              botId={botId}
              host={host}
              saved={data.personality}
              available={available}
              online={online}
              onNotice={onNotice}
            />
            {available && <Memories botId={botId} host={host} memories={data.memories} online={online} onNotice={onNotice} />}
          </>
        )}
      </div>
    </section>
  );
}

function Personality({
  botId,
  host,
  saved,
  available,
  online,
  onNotice,
}: {
  botId: string;
  host?: string;
  saved: string;
  available: boolean;
  online: boolean;
  onNotice: (text: string) => void;
}) {
  const [draft, setDraft] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dirty = draft.trim() !== saved.trim();
  // A clean editor follows what the bot (or another window) saved.
  const lastSaved = useRef(saved);
  useEffect(() => {
    const prev = lastSaved.current;
    if (prev === saved) return;
    lastSaved.current = saved;
    setDraft((d) => (d.trim() === prev.trim() ? saved : d));
  }, [saved]);

  const save = async () => {
    if (!dirty || busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await saveBotPersonality(botId, host, draft);
      lastSaved.current = res.personality;
      setDraft(res.personality);
      onNotice(res.available ? "Saved the bot’s personality" : "Saved the bot’s personality with its settings");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="hq-roster-section hq-memory-section" aria-labelledby="hq-personality-title">
      <div className="hq-memory-section-head">
        <h4 className="hq-roster-section-title" id="hq-personality-title">
          Personality
        </h4>
        {dirty && <span className="hq-memory-dirty">Unsaved</span>}
      </div>
      <textarea
        className="hq-memory-personality"
        aria-label="Personality"
        rows={7}
        maxLength={PERSONALITY_MAX}
        value={draft}
        disabled={busy}
        placeholder="Who this bot is: its role, voice and the standing rules it follows. For example: “You’re our release captain. Be brief, flag risk early, and never push without asking.”"
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
            e.preventDefault();
            e.stopPropagation();
            void save();
          }
        }}
      />
      <div className="hq-memory-row">
        <p className="hq-field-note">
          {available
            ? "New threads start with it. You can also ask the bot to change its own personality."
            : "New threads start with it."}
        </p>
        <button type="button" className="primary" disabled={!dirty || busy || !online} onClick={() => void save()} data-tip="⌘S">
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
      {error && (
        <p role="alert" className="archive-error">
          {error}
        </p>
      )}
    </section>
  );
}

function Memories({
  botId,
  host,
  memories,
  online,
  onNotice,
}: {
  botId: string;
  host?: string;
  memories: MemoryEntry[];
  online: boolean;
  onNotice: (text: string) => void;
}) {
  const [filter, setFilter] = useState<MemoryCategory | "all">("all");
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return memories.filter(
      (m) =>
        (filter === "all" || m.category === filter) &&
        (!q || m.title.toLowerCase().includes(q) || m.content.toLowerCase().includes(q)),
    );
  }, [memories, filter, query]);
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: memories.length };
    for (const m of memories) c[m.category] = (c[m.category] ?? 0) + 1;
    return c;
  }, [memories]);

  return (
    <section className="hq-roster-section hq-memory-section" aria-labelledby="hq-memories-title">
      <div className="hq-memory-section-head">
        <h4 className="hq-roster-section-title" id="hq-memories-title">
          Memories <small>{memories.length}</small>
        </h4>
        <button
          type="button"
          className="ghost-btn"
          disabled={!online || adding}
          onClick={() => {
            setAdding(true);
            setEditing(null);
          }}
        >
          <Plus size={13} aria-hidden="true" />
          Add memory
        </button>
      </div>
      {memories.length > 0 && (
        <div className="hq-memory-tools">
          <div className="hq-memory-pills" role="group" aria-label="Filter by category">
            {(["all", ...MEMORY_CATEGORIES] as const).map((c) => (
              <button
                key={c}
                type="button"
                className="hq-memory-filter"
                aria-pressed={filter === c}
                onClick={() => setFilter(c)}
              >
                {c === "all" ? "All" : CATEGORY_LABEL[c]}
                {counts[c] ? <small>{counts[c]}</small> : null}
              </button>
            ))}
          </div>
          <label className="hq-memory-search">
            <Search size={12} aria-hidden="true" />
            <input
              type="search"
              aria-label="Search memories"
              placeholder="Search memories"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
        </div>
      )}
      {adding && (
        <MemoryForm
          initial={{ title: "", category: filter === "all" ? "note" : filter, content: "" }}
          submitLabel="Add memory"
          onCancel={() => setAdding(false)}
          onSave={async (d) => {
            await saveBotMemory(botId, host, d);
            setAdding(false);
            onNotice("Added a memory");
          }}
        />
      )}
      {memories.length === 0 && !adding ? (
        <div className="hq-memory-empty">
          <Brain size={20} aria-hidden="true" />
          <p>
            Nothing saved yet. As you work, the bot saves lasting preferences, decisions and context here by itself,
            or you can add one now.
          </p>
        </div>
      ) : shown.length === 0 && memories.length > 0 ? (
        <p className="hq-memory-muted">No memories match.</p>
      ) : (
        <ul className="hq-memory-list">
          {shown.map((m) =>
            editing === m.key ? (
              <li key={m.key}>
                <MemoryForm
                  initial={{ key: m.key, title: m.title, category: m.category, content: m.content }}
                  submitLabel="Save memory"
                  onCancel={() => setEditing(null)}
                  onSave={async (d) => {
                    await saveBotMemory(botId, host, d);
                    setEditing(null);
                    onNotice("Saved the memory");
                  }}
                />
              </li>
            ) : (
              <MemoryCard
                key={m.key}
                memory={m}
                online={online}
                onEdit={() => {
                  setEditing(m.key);
                  setAdding(false);
                }}
                onDelete={async () => {
                  await deleteBotMemory(botId, host, m.key);
                  onNotice(`Deleted “${m.title}”`);
                }}
              />
            ),
          )}
        </ul>
      )}
    </section>
  );
}

function MemoryCard({
  memory,
  online,
  onEdit,
  onDelete,
}: {
  memory: MemoryEntry;
  online: boolean;
  onEdit: () => void;
  onDelete: () => Promise<void>;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <li className="hq-memory-card" data-category={memory.category}>
      <div className="hq-memory-card-head">
        <span className="hq-memory-category" data-category={memory.category}>
          {CATEGORY_LABEL[memory.category]}
        </span>
        <h5 className="hq-memory-title">{memory.title}</h5>
        <span className="hq-memory-when" data-tip={memory.updatedAt ? new Date(memory.updatedAt).toLocaleString() : undefined}>
          {ago(memory.updatedAt)}
        </span>
        <div className="hq-memory-card-actions">
          {confirming ? (
            <>
              <button
                type="button"
                className="danger hq-memory-confirm"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setError("");
                  try {
                    await onDelete();
                  } catch (e) {
                    setError(errorMessage(e));
                    setBusy(false);
                    setConfirming(false);
                  }
                }}
              >
                {busy ? "Deleting…" : "Delete"}
              </button>
              <button type="button" className="icon-btn" aria-label="Keep memory" disabled={busy} onClick={() => setConfirming(false)}>
                <X size={13} />
              </button>
            </>
          ) : (
            <>
              <button type="button" className="icon-btn" aria-label={`Edit “${memory.title}”`} disabled={!online} onClick={onEdit}>
                <Pencil size={13} />
              </button>
              <button
                type="button"
                className="icon-btn"
                aria-label={`Delete “${memory.title}”`}
                disabled={!online}
                onClick={() => setConfirming(true)}
              >
                <Trash2 size={13} />
              </button>
            </>
          )}
        </div>
      </div>
      <p className="hq-memory-content">{memory.content}</p>
      {error && (
        <p role="alert" className="archive-error">
          {error}
        </p>
      )}
    </li>
  );
}

function MemoryForm({
  initial,
  submitLabel,
  onSave,
  onCancel,
}: {
  initial: Draft;
  submitLabel: string;
  onSave: (d: Draft) => Promise<void>;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ready = draft.title.trim() && draft.content.trim();
  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError("");
    try {
      await onSave({ ...draft, title: draft.title.trim(), content: draft.content.trim() });
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };
  return (
    <form
      className="hq-memory-form"
      aria-label={submitLabel}
      onSubmit={submit}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          onCancel();
        } else if ((e.metaKey || e.ctrlKey) && (e.key === "Enter" || e.key.toLowerCase() === "s")) {
          e.preventDefault();
          e.stopPropagation();
          void submit();
        }
      }}
    >
      <div className="hq-memory-form-row">
        <input
          aria-label="Title"
          placeholder="Title"
          maxLength={160}
          autoFocus
          value={draft.title}
          disabled={busy}
          onChange={(e) => setDraft({ ...draft, title: e.target.value })}
        />
        <select
          aria-label="Category"
          value={draft.category}
          disabled={busy}
          onChange={(e) => setDraft({ ...draft, category: e.target.value as MemoryCategory })}
        >
          {MEMORY_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {CATEGORY_LABEL[c]}
            </option>
          ))}
        </select>
      </div>
      <textarea
        aria-label="Content"
        placeholder="What the bot should remember"
        rows={4}
        maxLength={8000}
        value={draft.content}
        disabled={busy}
        onChange={(e) => setDraft({ ...draft, content: e.target.value })}
      />
      {error && (
        <p role="alert" className="archive-error">
          {error}
        </p>
      )}
      <div className="hq-memory-row hq-memory-form-actions">
        <button type="button" className="secondary" disabled={busy} onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="primary" disabled={!ready || busy}>
          <Check size={13} aria-hidden="true" />
          {busy ? "Saving…" : submitLabel}
        </button>
      </div>
    </form>
  );
}
