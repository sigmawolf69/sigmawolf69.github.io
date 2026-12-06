import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { ArrowDown, ArrowUp, Clock, Film, FolderOpen, Heart, Image, LibraryBig, ListPlus, ThumbsDown, ThumbsUp, UserRound, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import {
  accessLibrary, activityLabel, listItems, logActivity, mediaKey, mergeBackup, parseBackup, readHistory,
  removeList, renameList, reorderListItem, transferListItems, updateItem, watchLaterList, WATCH_LATER_NAME,
  type HistoryPage, type ReactionPreference, type SavedMedia, type UserLibrary, type UserList,
} from "./user-library";
import "./user-library.css";

type LibraryContext = {
  library: UserLibrary | null;
  items: Map<string, UserLibrary["items"][number]>;
  error: string;
  save: (change: (library: UserLibrary) => UserLibrary, historyMode?: "append" | "replace" | "merge") => Promise<boolean>;
  refresh: () => Promise<void>;
};
const Context = createContext<LibraryContext | null>(null);

export function UserLibraryProvider({ children }: { children: ReactNode }) {
  const [library, setLibrary] = useState<UserLibrary | null>(null);
  const [error, setError] = useState("");
  const channel = useRef<BroadcastChannel | null>(null);
  const readSequence = useRef(0);
  const items = useMemo(() => new Map(library?.items.map((item) => [mediaKey(item.media), item])), [library]);

  const refresh = useCallback(async () => {
    const sequence = ++readSequence.current;
    try {
      const current = await accessLibrary();
      if (sequence === readSequence.current) {
        setLibrary(current);
        setError("");
      }
    } catch {
      if (sequence === readSequence.current) {
        setError("Browser storage is unavailable. Try loading your saved data again.");
      }
    }
  }, []);

  useEffect(() => {
    void refresh();
    window.addEventListener("focus", refresh);
    const listener = typeof BroadcastChannel === "function"
      ? new BroadcastChannel("titties-user-library")
      : null;
    channel.current = listener;
    listener?.addEventListener("message", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      listener?.close();
      channel.current = null;
    };
  }, [refresh]);

  const save = useCallback(async (
    change: (library: UserLibrary) => UserLibrary,
    historyMode: "append" | "replace" | "merge" = "append",
  ) => {
    try {
      await accessLibrary(change, historyMode);
      channel.current?.postMessage("updated");
      await refresh();
      return true;
    } catch (reason) {
      setError(reason instanceof Error && reason.name === "Error"
        ? reason.message
        : "Your changes could not be saved in this browser.");
      return false;
    }
  }, [refresh]);

  return <Context.Provider value={{ library, items, error, refresh, save }}>{children}</Context.Provider>;
}

function useUserLibrary() {
  const context = useContext(Context);
  if (!context) throw new Error("User library context is missing.");
  return context;
}

export function useSavedGallery(id: string) {
  return useUserLibrary().items.get(mediaKey({ kind: "gallery", id, title: "" }))?.media;
}

function makeList(library: UserLibrary, name: string) {
  if (library.lists.some((list) => list.name.toLowerCase() === name.toLowerCase())) {
    throw new Error("A list with that name already exists.");
  }
  const id = crypto.randomUUID();
  library.lists.push({ id, name });
  logActivity(library, "createdList", name);
  return id;
}

function CreateList({ create }: { create: (name: string) => Promise<boolean> }) {
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  return (
    <form className="user-list-form" onSubmit={async (event) => {
      event.preventDefault();
      if (!name.trim() || saving) return;
      setSaving(true);
      if (await create(name.trim())) setName("");
      setSaving(false);
    }}>
      <Input value={name} onChange={(event) => setName(event.currentTarget.value)}
        aria-label="New list name" placeholder="New list name" maxLength={80} required />
      <Button className="user-list-submit" type="submit" size="icon"
        aria-label="Create list" title="Create list" aria-busy={saving}
        disabled={saving || !name.trim()}>
        <ListPlus aria-hidden="true" />
      </Button>
    </form>
  );
}

export function SaveMediaActions({ media }: { media: SavedMedia }) {
  const { library, items, error, save, refresh } = useUserLibrary();
  const item = items.get(mediaKey(media));
  const { id, kind, title } = media;
  const iconOnly = kind === "video";
  const laterId = library && watchLaterList(library)?.id;
  const savedForLater = Boolean(laterId && item?.listIds.includes(laterId));
  const listCount = item?.listIds.length ?? 0;
  const listLabel = listCount ? `Add to list (${listCount})` : "Add to list";
  const [feedback, setFeedback] = useState<"like" | "dislike" | "favorite" | null>(null);
  const opened = useRef("");
  useEffect(() => {
    const key = mediaKey({ kind, id, title });
    if (opened.current === key) return;
    opened.current = key;
    void save((current) => {
      logActivity(current, kind === "video" ? "openedVideo" : "openedPhoto", title);
      return current;
    });
  }, [id, kind, title, save]);
  function change(update: Parameters<typeof updateItem>[2]) {
    return save((current) => {
      updateItem(current, media, update);
      return current;
    });
  }
  return (
    <section className="user-media" aria-label="Save media">
      <div className={iconOnly ? "user-media-controls user-media-icons" : "user-media-controls"}>
        {([
          { action: "like", label: "Like", icon: ThumbsUp },
          { action: "dislike", label: "Dislike", icon: ThumbsDown },
          { action: "favorite", label: "Favorite", icon: Heart },
        ] as const).map(({ action, label, icon: Icon }) => {
          const selected = action === "favorite" ? Boolean(item?.favorite) : item?.reaction === action;
          return (
            <Button key={action} type="button" size={iconOnly ? "icon" : "sm"} disabled={!library}
              className="user-reaction-button" data-reaction={action}
              data-feedback={feedback === action && selected ? "true" : undefined}
              aria-label={iconOnly ? label : undefined} title={iconOnly ? label : undefined} aria-pressed={selected}
              variant="outline"
              onAnimationEnd={(event) => {
                if (event.animationName === "user-reaction-pop") setFeedback((current) => current === action ? null : current);
              }}
              onClick={async () => {
                setFeedback(null);
                let added = false;
                const saved = await change((entry) => {
                  if (action === "favorite") {
                    entry.favorite = !entry.favorite;
                    added = entry.favorite;
                  } else {
                    entry.reaction = entry.reaction === action ? null : action;
                    added = entry.reaction === action;
                  }
                });
                if (saved && added) setFeedback(action);
              }}>
              <Icon aria-hidden="true" />
              {!iconOnly && label}
            </Button>
          );
        })}
        {iconOnly && (
          <Button type="button" size="icon" variant="outline" disabled={!laterId}
            className="user-reaction-button" data-reaction="watch-later"
            aria-label={WATCH_LATER_NAME} title={savedForLater ? "Remove from Watch Later" : "Save to Watch Later"}
            aria-pressed={savedForLater} onClick={() => void save((current) => {
              const list = watchLaterList(current);
              if (list) updateItem(current, media, (entry) => {
                if (entry.listIds.includes(list.id)) entry.listIds = entry.listIds.filter((id) => id !== list.id);
                else entry.listIds.push(list.id);
              });
              return current;
            })}>
            <Clock aria-hidden="true" />
          </Button>
        )}
        <details className="user-list-picker">
          <summary aria-label={iconOnly ? listLabel : undefined} title={iconOnly ? listLabel : undefined}>
            {iconOnly ? <>
              <ListPlus aria-hidden="true" />
              {listCount > 0 && <span className="user-list-count" aria-hidden="true">{listCount}</span>}
            </> : listLabel}
          </summary>
          <div className="user-list-options">
            {library?.lists.map((list) => (
              <label key={list.id}>
                <input type="checkbox" checked={item?.listIds.includes(list.id) ?? false}
                  onChange={(event) => {
                    const checked = event.currentTarget.checked;
                    void save((current) => {
                      if (current.lists.some(({ id }) => id === list.id)) updateItem(current, media, (entry) => {
                        entry.listIds = entry.listIds.filter((id) => id !== list.id);
                        if (checked) entry.listIds.push(list.id);
                      });
                      return current;
                    });
                  }} />
                {list.name}
              </label>
            ))}
            {library && <CreateList create={(name) => save((current) => {
              const id = makeList(current, name);
              updateItem(current, media, (entry) => entry.listIds.push(id));
              return current;
            })} />}
          </div>
        </details>
      </div>
      {error && <p role="alert">{error} {!library && <Button type="button" size="sm" onClick={refresh}>Retry</Button>}</p>}
    </section>
  );
}

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "full" });
const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });

function ActivityHistory({ library, clear }: { library: UserLibrary; clear: () => void }) {
  const [page, setPage] = useState<HistoryPage>({ entries: [] });
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const generation = useRef(0);

  const load = useCallback(async (before?: HistoryPage["next"]) => {
    const request = ++generation.current;
    setLoading(true);
    setFailed(false);
    try {
      const result = await readHistory(before);
      if (request !== generation.current) return;
      setPage((current) => before ? {
        entries: [...current.entries, ...result.entries],
        next: result.next,
      } : result);
    } catch {
      if (request === generation.current) setFailed(true);
    } finally {
      if (request === generation.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    return () => { generation.current++; };
  }, [library, load]);

  const days = new Map<string, HistoryPage["entries"]>();
  for (const activity of page.entries) {
    const day = dateFormat.format(new Date(activity.at));
    const entries = days.get(day) ?? [];
    entries.push(activity);
    days.set(day, entries);
  }

  return (
    <section className="user-panel" aria-labelledby="user-activity-heading">
      <div className="user-activity-header">
        <h2 id="user-activity-heading">Activity history</h2>
        {page.entries.length > 0 && <Button type="button" variant="outline" size="sm" onClick={() => {
          if (window.confirm("Clear the activity history saved in this browser?")) clear();
        }}>Clear history</Button>}
      </div>
      {failed && <p role="alert">Could not load activity. <Button type="button" size="sm" onClick={() => void load()}>Retry</Button></p>}
      {page.entries.length === 0 && !failed && <p role="status">{loading ? "Loading activity." : "No activity recorded yet."}</p>}
      {page.entries.length > 0 && (
        <div className="user-activity-scroll" role="region" aria-label="Activity entries" tabIndex={0}>
          {[...days].map(([day, entries]) => (
            <div key={day} className="user-activity-day">
              <h3>{day}</h3>
              <ul className="user-activity-entries">
                {entries.map((entry) => (
                  <li key={entry.id}>
                    <time dateTime={entry.at}>{timeFormat.format(new Date(entry.at))}</time>
                    <span>{activityLabel(entry.action)} <strong>{entry.title}</strong>
                      {entry.list && <> ({entry.list})</>}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {page.next && <Button type="button" variant="outline" disabled={loading}
              onClick={() => void load(page.next)}>{loading ? "Loading..." : "Show older activity"}</Button>}
        </div>
      )}
    </section>
  );
}

type UserCardProps = {
  previewFor: (media: SavedMedia) => { kind: "video" | "image"; image?: string };
  renderLink: (media: SavedMedia, children: ReactNode) => ReactNode;
};

function MediaCard({ media, group, remove, previewFor, renderLink, controls }: UserCardProps & {
  media: SavedMedia;
  group: string;
  remove: () => void;
  controls?: ReactNode;
}) {
  const { kind, image } = previewFor(media);
  const Icon = kind === "video" ? Film : Image;
  return (
    <li className="user-media-card">
      {renderLink(media, <>
        <div className="user-card-art">
          <Icon size={30} aria-hidden="true" />
          {image && <img key={image} src={image} alt="" loading="lazy" decoding="async"
            referrerPolicy="no-referrer" onError={(event) => { event.currentTarget.hidden = true; }} />}
        </div>
        <div className="user-card-copy">
          <span>{kind === "video" ? "Video" : "Photo"}</span>
          <strong>{media.title}</strong>
        </div>
      </>)}
      <Button className="user-card-remove" type="button" size="icon-sm" variant="outline"
        aria-label={`Remove ${media.title} from ${group}`} title={`Remove from ${group}`} onClick={remove}>
        <X aria-hidden="true" />
      </Button>
      {controls && <div className="user-card-list-controls">{controls}</div>}
    </li>
  );
}

function ManagedList({ library, list, cardProps }: {
  library: UserLibrary;
  list: UserList;
  cardProps: UserCardProps;
}) {
  const { save } = useUserLibrary();
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [targetId, setTargetId] = useState("");
  const [newName, setNewName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const entries = listItems(library, list);
  const selectedKeys = new Set(entries.map(({ media }) => mediaKey(media)).filter((key) => selected.has(key)));
  const builtIn = watchLaterList(library)?.id === list.id;
  const targets = library.lists.filter(({ id }) => id !== list.id);
  const canTransfer = selectedKeys.size > 0 && targets.some(({ id }) => id === targetId) && !busy;

  async function transfer(move: boolean) {
    setBusy(true);
    const saved = await save((current) => {
      transferListItems(current, list.id, targetId, selectedKeys, move);
      return current;
    });
    if (saved) setSelected(new Set());
    setBusy(false);
  }

  return (
    <details className="user-saved-list">
      <summary>
        {builtIn ? <Clock aria-hidden="true" /> : <FolderOpen aria-hidden="true" />}{" "}
        <span>{builtIn ? WATCH_LATER_NAME : list.name}</span>{" "}
        <small>{entries.length} {entries.length === 1 ? "item" : "items"}</small>
      </summary>
      {!builtIn && (
        <div className="user-list-toolbar">
          {newName === null ? (
            <Button type="button" variant="outline" size="sm" onClick={() => setNewName(list.name)}>Rename list</Button>
          ) : (
            <form className="user-list-form" onSubmit={async (event) => {
              event.preventDefault();
              setBusy(true);
              const saved = await save((current) => {
                renameList(current, list.id, newName);
                return current;
              });
              if (saved) setNewName(null);
              setBusy(false);
            }}>
              <Input value={newName} maxLength={80} required aria-label="List name"
                onChange={(event) => setNewName(event.currentTarget.value)} />
              <Button type="submit" size="sm" disabled={busy || !newName.trim()}>Save name</Button>
              <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setNewName(null)}>Cancel</Button>
            </form>
          )}
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => {
            if (window.confirm(`Delete the list "${list.name}"?`)) void save((current) => {
              removeList(current, list.id);
              return current;
            });
          }}>Delete list</Button>
        </div>
      )}
      {entries.length === 0 ? <p>This list is empty.</p> : (
        <>
          {targets.length > 0 && (
            <div className="user-list-toolbar" role="group" aria-label="Bulk list actions">
              <Button type="button" variant="outline" size="sm" onClick={() => {
                setSelected(selectedKeys.size === entries.length
                  ? new Set() : new Set(entries.map(({ media }) => mediaKey(media))));
              }}>{selectedKeys.size === entries.length ? "Deselect all" : "Select all"}</Button>
              <span aria-live="polite">{selectedKeys.size} selected</span>
              <select aria-label="Destination list" value={targetId} onChange={(event) => setTargetId(event.currentTarget.value)}>
                <option value="">Choose a list</option>
                {targets.map((target) => <option key={target.id} value={target.id}>{target.name}</option>)}
              </select>
              <Button type="button" variant="outline" size="sm" disabled={!canTransfer} onClick={() => void transfer(false)}>Copy</Button>
              <Button type="button" size="sm" disabled={!canTransfer} onClick={() => void transfer(true)}>Move</Button>
            </div>
          )}
          <ul className="user-card-grid">
            {entries.map(({ media }, index) => {
              const key = mediaKey(media);
              return (
                <MediaCard {...cardProps} key={key} media={media} group={list.name}
                  remove={() => void save((current) => {
                    updateItem(current, media, (item) => {
                      item.listIds = item.listIds.filter((id) => id !== list.id);
                    });
                    return current;
                  })}
                  controls={<>
                    {targets.length > 0 && (
                      <input type="checkbox" aria-label={`Select ${media.title}`} checked={selectedKeys.has(key)}
                        onChange={(event) => {
                          const checked = event.currentTarget.checked;
                          setSelected((previous) => {
                            const next = new Set(previous);
                            if (checked) next.add(key);
                            else next.delete(key);
                            return next;
                          });
                        }} />
                    )}
                    {([-1, 1] as const).map((offset) => {
                      const Icon = offset === -1 ? ArrowUp : ArrowDown;
                      const direction = offset === -1 ? "up" : "down";
                      return (
                        <Button key={offset} type="button" size="icon-sm" variant="ghost"
                          aria-label={`Move ${media.title} ${direction}`}
                          disabled={index + offset < 0 || index + offset >= entries.length}
                          onClick={() => void save((current) => {
                            reorderListItem(current, list.id, key, offset);
                            return current;
                          })}><Icon aria-hidden="true" /></Button>
                      );
                    })}
                  </>}
                />
              );
            })}
          </ul>
        </>
      )}
    </details>
  );
}

const reactions = [
  { label: "Favorites", field: "favorite", icon: Heart },
  { label: "Likes", field: "like", icon: ThumbsUp },
  { label: "Dislikes", field: "dislike", icon: ThumbsDown },
] as const;

export function UserPage(cardProps: UserCardProps) {
  const { library, error, save, refresh } = useUserLibrary();
  const [activeReaction, setActiveReaction] = useState<(typeof reactions)[number]["field"]>("favorite");
  const [pendingBackup, setPendingBackup] = useState<UserLibrary | null>(null);
  const [importError, setImportError] = useState("");
  const [status, setStatus] = useState("");
  const [restoring, setRestoring] = useState(false);
  const [reactionPreference, setReactionPreference] = useState<ReactionPreference>("local");
  const [replaceBackup, setReplaceBackup] = useState(false);
  const mergePreview = useMemo(() => library && pendingBackup
    ? mergeBackup(library, pendingBackup, "local") : null, [library, pendingBackup]);
  const fileSequence = useRef(0);

  async function downloadBackup() {
    try {
      const current = await accessLibrary(undefined, "export");
      const url = URL.createObjectURL(new Blob([JSON.stringify(current, null, 2)], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "user-library-backup.json";
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setImportError("");
      setStatus("Backup downloaded.");
    } catch {
      setImportError("The backup could not be downloaded. Try again.");
    }
  }

  async function chooseBackup(file: File) {
    const sequence = ++fileSequence.current;
    setPendingBackup(null);
    setReactionPreference("local");
    setReplaceBackup(false);
    setImportError("");
    setStatus("");
    try {
      const backup = parseBackup(await file.text());
      if (sequence === fileSequence.current) setPendingBackup(backup);
    } catch (reason) {
      if (sequence === fileSequence.current) {
        setImportError(reason instanceof Error ? reason.message : "The backup could not be read.");
      }
    }
  }

  const groups = reactions.map(({ label, field, icon }) => ({
    label, field, icon,
    entries: library?.items.filter((item) => field === "favorite" ? item.favorite : item.reaction === field) ?? [],
  }));
  const selected = groups.find(({ field }) => field === activeReaction) ?? groups[0];

  return (
    <main className="content user-page">
      <header className="user-hero">
        <div className="user-avatar"><UserRound aria-hidden="true" /></div>
        <div>
          <h1>Your library</h1>
          <p>Saved in this browser</p>
        </div>
        <a className="user-backup-link" href="#user-backup-heading">Backup and restore</a>
      </header>
      {error && <p role="alert">{error} {!library && <Button type="button" size="sm" onClick={refresh}>Retry</Button>}</p>}
      {!library && !error && <p role="status">Loading your saved data.</p>}
      {library && (
        <>
          <div className="user-reaction-grid" role="group" aria-label="Saved media categories">
            {groups.map(({ label, icon: Icon, field, entries }) => (
              <button key={field} type="button" className="user-category-card"
                aria-pressed={activeReaction === field} aria-controls="user-reaction-content"
                onClick={() => setActiveReaction(field)}>
                <span className="user-category-icon"><Icon aria-hidden="true" /></span>
                <span className="user-category-label">{label}</span>
                <strong>{entries.length}</strong>
              </button>
            ))}
          </div>
          <section className="user-panel" id="user-reaction-content" aria-labelledby="user-reaction-heading">
            <h2 id="user-reaction-heading">{selected.label}</h2>
            {selected.entries.length === 0 ? (
              <div className="user-empty"><LibraryBig aria-hidden="true" /><p>No {selected.label.toLowerCase()} yet.</p></div>
            ) : (
              <ul className="user-card-grid">
                {selected.entries.map(({ media }) => (
                  <MediaCard {...cardProps} key={mediaKey(media)} media={media}
                    group={selected.label.toLowerCase()} remove={() => void save((current) => {
                      updateItem(current, media, (item) => {
                        if (selected.field === "favorite") item.favorite = false;
                        else if (item.reaction === selected.field) item.reaction = null;
                      });
                      return current;
                    })} />
                ))}
              </ul>
            )}
          </section>
          <section className="user-panel" aria-labelledby="user-lists-heading">
            <h2 id="user-lists-heading">Your lists ({library.lists.length})</h2>
            <CreateList create={(name) => save((current) => {
              makeList(current, name);
              return current;
            })} />
            {library.lists.map((list) => (
              <ManagedList key={list.id} library={library} list={list} cardProps={cardProps} />
            ))}
          </section>
          <ActivityHistory library={library} clear={() => void save((current) => current, "replace")} />
        </>
      )}
      <section className="user-panel" aria-labelledby="user-backup-heading">
        <h2 id="user-backup-heading">Backup and restore</h2>
        <div className="user-backup-controls">
          <Button type="button" variant="outline" disabled={!library} onClick={downloadBackup}>Download JSON backup</Button>
          <label className="user-backup-input">
            Choose a backup to import
            <Input type="file" accept=".json,application/json" disabled={restoring} onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) void chooseBackup(file);
            }} />
          </label>
        </div>
        {pendingBackup && mergePreview && (
          <div className="user-merge-preview">
            <h3>Import preview</h3>
            <p>Merging adds {mergePreview.addedItems.length} saved items, {mergePreview.addedLists.length} lists,{" "}
              {mergePreview.addedFavorites} favorites, {mergePreview.addedReactions} reactions, and{" "}
              {mergePreview.addedMemberships} list memberships. Up to {pendingBackup.history.length} history entries can be imported.
              Duplicate activity entries are skipped.</p>
            {(mergePreview.addedLists.length > 0 || mergePreview.addedItems.length > 0) && (
              <details>
                <summary>View new lists and items</summary>
                <ul className="user-import-items">
                  {mergePreview.addedLists.map((name, index) => <li key={`list-${index}`}>List · {name}</li>)}
                  {mergePreview.addedItems.map((title, index) => <li key={`media-${index}`}>{title}</li>)}
                </ul>
              </details>
            )}
            {mergePreview.conflicts.length > 0 && (
              <fieldset className="user-merge-conflicts">
                <legend>Resolve {mergePreview.conflicts.length} reaction {mergePreview.conflicts.length === 1 ? "conflict" : "conflicts"}</legend>
                <label><input type="radio" name="reaction-preference" checked={reactionPreference === "local"}
                  onChange={() => setReactionPreference("local")} /> Keep this browser’s reactions</label>
                <label><input type="radio" name="reaction-preference" checked={reactionPreference === "backup"}
                  onChange={() => setReactionPreference("backup")} /> Use reactions from the backup</label>
                <ul className="user-import-items">
                  {mergePreview.conflicts.map((conflict) => (
                    <li key={conflict.key}><strong>{conflict.title}</strong> · This browser: {conflict.local} · Backup: {conflict.backup}</li>
                  ))}
                </ul>
              </fieldset>
            )}
            {replaceBackup && <p role="alert">Replacing removes the current library and activity history before restoring the backup.</p>}
            <div className="user-list-toolbar">
              <Button type="button" disabled={restoring} onClick={async () => {
                setRestoring(true);
                const saved = replaceBackup
                  ? await save(() => pendingBackup, "replace")
                  : await save((current) => mergeBackup(current, pendingBackup, reactionPreference).result, "merge");
                if (saved) {
                  setPendingBackup(null);
                  setStatus(replaceBackup ? "Backup restored." : "Backup merged.");
                }
                setRestoring(false);
              }}>{replaceBackup ? "Confirm replacement" : "Merge backup"}</Button>
              <Button type="button" variant="outline" disabled={restoring}
                onClick={() => setReplaceBackup((previous) => !previous)}>
                {replaceBackup ? "Back to merge" : "Replace instead"}
              </Button>
              <Button type="button" variant="ghost" disabled={restoring} onClick={() => setPendingBackup(null)}>Cancel</Button>
            </div>
          </div>
        )}
        {importError && <p role="alert">{importError}</p>}
        {status && <p role="status">{status}</p>}
      </section>
    </main>
  );
}
