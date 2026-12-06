export type SavedMedia = {
  kind: "video" | "gallery";
  id: string;
  title: string;
  gallery?: { src: string; type: "image" | "video" };
};

export type Reaction = "like" | "dislike";
export type SavedItem = {
  media: SavedMedia;
  reaction: Reaction | null;
  favorite: boolean;
  listIds: string[];
};
export type UserList = { id: string; name: string; order?: string[] };
const WATCH_LATER_ID = "builtin:watch-later";
export const WATCH_LATER_NAME = "Watch Later";
const listNameKey = (name: string) => name.trim().toLowerCase();

export function watchLaterList(library: UserLibrary): UserList | undefined {
  return library.lists.find(({ id }) => id === WATCH_LATER_ID)
    ?? library.lists.find(({ name }) => listNameKey(name) === listNameKey(WATCH_LATER_NAME));
}

function withWatchLater(library: UserLibrary): UserLibrary {
  const existing = watchLaterList(library);
  if (existing) return library;
  return { ...library, lists: [{ id: WATCH_LATER_ID, name: WATCH_LATER_NAME }, ...library.lists] };
}
const activityLabels = {
  openedVideo: "Opened video",
  openedPhoto: "Opened gallery item",
  liked: "Liked",
  disliked: "Disliked",
  removedLike: "Removed like",
  removedDislike: "Removed dislike",
  favorited: "Added to favorites",
  unfavorited: "Removed from favorites",
  createdList: "Created list",
  deletedList: "Deleted list",
  renamedList: "Renamed list",
  reorderedList: "Reordered item in list",
  addedToList: "Added to list",
  removedFromList: "Removed from list",
} as const;

type Activity = {
  at: string;
  action: keyof typeof activityLabels;
  title: string;
  list?: string;
};

export type UserLibrary = {
  version: 1;
  items: SavedItem[];
  lists: UserList[];
  history: Activity[];
};

export function logActivity(library: UserLibrary, action: Activity["action"], title: string, list?: string) {
  library.history.push({ at: new Date().toISOString(), action, title, ...(list ? { list } : {}) });
}

export const activityLabel = (action: Activity["action"]) => activityLabels[action];

export const emptyLibrary: UserLibrary = { version: 1, items: [], lists: [], history: [] };
export const mediaKey = ({ kind, id }: SavedMedia) => JSON.stringify([kind, id]);

export function updateItem(
  library: UserLibrary,
  media: SavedMedia,
  change: (item: SavedItem) => void,
) {
  const key = mediaKey(media);
  const index = library.items.findIndex((item) => mediaKey(item.media) === key);
  const item = index < 0
    ? { media, reaction: null, favorite: false, listIds: [] }
    : library.items[index];
  const { reaction, favorite } = item;
  const listIds = [...item.listIds];
  item.media = media;
  change(item);
  if (reaction !== item.reaction) {
    const action = item.reaction === "like" ? "liked"
      : item.reaction === "dislike" ? "disliked"
      : reaction === "like" ? "removedLike" : "removedDislike";
    logActivity(library, action, media.title);
  }
  if (favorite !== item.favorite) {
    logActivity(library, item.favorite ? "favorited" : "unfavorited", media.title);
  }
  for (const list of library.lists) {
    const wasAdded = listIds.includes(list.id);
    const isAdded = item.listIds.includes(list.id);
    if (wasAdded !== isAdded) {
      if (wasAdded && list.order) list.order = list.order.filter((value) => value !== key);
      if (isAdded && list.order) list.order.push(key);
      logActivity(library, isAdded ? "addedToList" : "removedFromList", media.title, list.name);
    }
  }
  const keep = item.reaction || item.favorite || item.listIds.length;
  if (index < 0 && keep) library.items.push(item);
  if (index >= 0 && !keep) library.items.splice(index, 1);
}

export function removeList(library: UserLibrary, id: string) {
  const list = library.lists.find((entry) => entry.id === id);
  if (!list || list === watchLaterList(library)) return;
  logActivity(library, "deletedList", list.name);
  library.lists = library.lists.filter((list) => list.id !== id);
  for (const item of library.items) item.listIds = item.listIds.filter((value) => value !== id);
  library.items = library.items.filter((item) => item.reaction || item.favorite || item.listIds.length);
}

export function listItems(library: UserLibrary, list: UserList): SavedItem[] {
  const members = new Map(library.items.filter(({ listIds }) => listIds.includes(list.id))
    .map((item) => [mediaKey(item.media), item]));
  const entries: SavedItem[] = [];
  for (const key of list.order ?? []) {
    const item = members.get(key);
    if (item) entries.push(item);
    members.delete(key);
  }
  return entries.concat([...members.values()]);
}

export function renameList(library: UserLibrary, id: string, input: string) {
  const list = library.lists.find((entry) => entry.id === id);
  if (!list || list === watchLaterList(library)) return;
  const name = input.trim();
  if (name === list.name) return;
  if (!name || name.length > 80) throw new Error("Enter a list name of up to 80 characters.");
  if (library.lists.some((entry) => entry.id !== id && listNameKey(entry.name) === listNameKey(name))) {
    throw new Error("A list with that name already exists.");
  }
  logActivity(library, "renamedList", list.name, name);
  list.name = name;
}

export function reorderListItem(library: UserLibrary, id: string, key: string, offset: -1 | 1) {
  const list = library.lists.find((entry) => entry.id === id);
  if (!list) return;
  const entries = listItems(library, list);
  const index = entries.findIndex(({ media }) => mediaKey(media) === key);
  const to = index + offset;
  if (index < 0 || to < 0 || to >= entries.length) return;
  const [item] = entries.splice(index, 1);
  entries.splice(to, 0, item);
  list.order = entries.map(({ media }) => mediaKey(media));
  logActivity(library, "reorderedList", item.media.title, list.name);
}

export function transferListItems(
  library: UserLibrary, sourceId: string, targetId: string, keys: Set<string>, move: boolean,
) {
  const source = library.lists.find(({ id }) => id === sourceId);
  const target = library.lists.find(({ id }) => id === targetId);
  if (!source || !target || sourceId === targetId) throw new Error("Choose another available list.");
  target.order = listItems(library, target).map(({ media }) => mediaKey(media));
  for (const { media } of listItems(library, source)) {
    if (!keys.has(mediaKey(media))) continue;
    updateItem(library, media, (item) => {
      if (move) item.listIds = item.listIds.filter((id) => id !== sourceId);
      if (!item.listIds.includes(targetId)) item.listIds.push(targetId);
    });
  }
}

export type ReactionPreference = "local" | "backup";

export function mergeBackup(
  local: UserLibrary, backup: UserLibrary, preference: ReactionPreference,
) {
  const result = withWatchLater(structuredClone(local));
  const localWatch = watchLaterList(result)!;
  const backupWatch = watchLaterList(backup);
  const listMap = new Map<string, UserList>();
  const addedLists: string[] = [];
  const orderedLists = new Set<string>();
  for (const imported of backup.lists) {
    let list = imported === backupWatch ? localWatch
      : result.lists.find(({ id }) => id === imported.id && id !== localWatch.id)
        ?? result.lists.find(({ name }) => listNameKey(name) === listNameKey(imported.name));

    if (!list) {
      const id = result.lists.some((entry) => entry.id === imported.id) ? crypto.randomUUID() : imported.id;
      list = { id, name: imported.name };
      result.lists.push(list);
      addedLists.push(list.name);
    }
    if (!orderedLists.has(list.id)) {
      list.order = listItems(result, list).map(({ media }) => mediaKey(media));
      orderedLists.add(list.id);
    }
    listMap.set(imported.id, list);
  }

  const conflicts: { key: string; title: string; local: Reaction; backup: Reaction }[] = [];
  const items = new Map(result.items.map((item) => [mediaKey(item.media), item]));
  const addedItems: string[] = [];
  let addedFavorites = 0;
  let addedReactions = 0;
  let addedMemberships = 0;
  for (const imported of backup.items) {
    const key = mediaKey(imported.media);
    let item = items.get(key);
    if (!item) {
      item = { media: imported.media, favorite: false, reaction: null, listIds: [] };
      items.set(key, item);
      result.items.push(item);
      addedItems.push(imported.media.title);
    } else if (!item.media.gallery && imported.media.gallery) {
      item.media = { ...item.media, gallery: imported.media.gallery };
    }
    if (!item.favorite && imported.favorite) {
      item.favorite = true;
      addedFavorites++;
    }
    if (imported.reaction && !item.reaction) {
      item.reaction = imported.reaction;
      addedReactions++;
    } else if (item.reaction && imported.reaction && item.reaction !== imported.reaction) {
      conflicts.push({ key, title: item.media.title, local: item.reaction, backup: imported.reaction });
      if (preference === "backup") item.reaction = imported.reaction;
    }
    for (const id of imported.listIds) {
      const destination = listMap.get(id);
      if (destination && !item.listIds.includes(destination.id)) {
        item.listIds.push(destination.id);
        addedMemberships++;
      }
    }
  }

  for (const imported of backup.lists) {
    const destination = listMap.get(imported.id)!;
    const importedKeys = listItems(backup, imported).map(({ media }) => mediaKey(media));
    destination.order = [...new Set([...(destination.order ?? []), ...importedKeys])];
  }
  result.history = backup.history;
  return { result, addedLists, addedItems, addedFavorites, addedReactions, addedMemberships, conflicts };
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonempty(value: unknown): value is string {
  return typeof value === "string" && Boolean(value.trim());
}

export function gallerySource(value: unknown): string | undefined {
  if (!nonempty(value)) return;
  try {
    const url = new URL(value, window.location.origin);
    if ((url.protocol === "http:" || url.protocol === "https:") && !url.username && !url.password) {
      return url.href;
    }
  } catch {
    return;
  }
}

export function parseBackup(contents: string): UserLibrary {
  const invalid = () => new Error("Choose a valid version 1 User backup.");
  let data: unknown;
  try {
    data = JSON.parse(contents);
  } catch {
    throw invalid();
  }
  if (!record(data) || data.version !== 1 || !Array.isArray(data.items) || !Array.isArray(data.lists)) {
    throw invalid();
  }
  const listIds = new Set<string>();
  const lists = data.lists.map((list: unknown): UserList => {
    if (!record(list) || !nonempty(list.id) || listIds.has(list.id) ||
      !nonempty(list.name) || list.name.trim().length > 80) throw invalid();
    listIds.add(list.id);
    const { order } = list;
    if (order !== undefined && (!Array.isArray(order) || !order.every(nonempty) ||
      new Set(order).size !== order.length)) throw invalid();
    return { id: list.id, name: list.name.trim(), ...(order ? { order } : {}) };
  });
  const keys = new Set<string>();
  const items = data.items.map((item: unknown): SavedItem => {
    if (!record(item) || !record(item.media) || typeof item.favorite !== "boolean" ||
      (item.reaction !== null && item.reaction !== "like" && item.reaction !== "dislike") ||
      !Array.isArray(item.listIds)) throw invalid();
    const { kind, id, title, gallery } = item.media;
    if ((kind !== "video" && kind !== "gallery") || !nonempty(id) || !nonempty(title)) throw invalid();
    try {
      encodeURIComponent(id);
    } catch {
      throw invalid();
    }
    const media: SavedMedia = { kind, id, title };
    if (kind === "gallery" && gallery !== undefined) {
      if (!record(gallery) || (gallery.type !== "image" && gallery.type !== "video")) throw invalid();
      const src = gallerySource(gallery.src);
      if (!src) throw invalid();
      media.gallery = { type: gallery.type, src };
    }
    const key = mediaKey(media);
    if (keys.has(key)) throw invalid();
    keys.add(key);
    const memberships = new Set<string>();
    for (const listId of item.listIds) {
      if (typeof listId !== "string" || !listIds.has(listId) || memberships.has(listId)) throw invalid();
      memberships.add(listId);
    }
    if (!item.reaction && !item.favorite && !memberships.size) throw invalid();
    return { media, reaction: item.reaction, favorite: item.favorite, listIds: [...memberships] };
  });
  const rawHistory = data.history === undefined ? [] : data.history;
  if (!Array.isArray(rawHistory)) throw invalid();
  const history = rawHistory.map((entry: unknown): Activity => {
    if (!record(entry) || !nonempty(entry.at) || !Number.isFinite(Date.parse(entry.at)) ||
      typeof entry.action !== "string" || !Object.hasOwn(activityLabels, entry.action) ||
      !nonempty(entry.title) || (entry.list !== undefined && !nonempty(entry.list))) throw invalid();
    return {
      at: new Date(entry.at).toISOString(),
      action: entry.action as Activity["action"],
      title: entry.title,
      ...(entry.list ? { list: entry.list } : {}),
    };
  });
  const memberKeys = new Map(lists.map(({ id }) => [id, new Set<string>()]));
  for (const item of items) {
    for (const id of item.listIds) memberKeys.get(id)?.add(mediaKey(item.media));
  }
  for (const list of lists) {
    if (list.order) {
      const members = memberKeys.get(list.id)!;
      list.order = [...new Set([...list.order.filter((key) => members.has(key)), ...members])];
    }
  }
  return { version: 1, items, lists, history };
}

const STORE = "library";
const HISTORY = "history";
const HISTORY_ORDER = "by-time";
const PAGE_SIZE = 50;

type StoredActivity = Activity & { id: number };
type HistoryCursor = [string, number];
export type HistoryPage = { entries: StoredActivity[]; next?: HistoryCursor };

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("titties-user-library", 2);
    request.onupgradeneeded = (event) => {
      const db = request.result;
      const transaction = request.transaction!;
      const library = event.oldVersion === 0 ? db.createObjectStore(STORE) : transaction.objectStore(STORE);
      const history = db.createObjectStore(HISTORY, { keyPath: "id", autoIncrement: true });
      history.createIndex(HISTORY_ORDER, ["at", "id"]);
      if (event.oldVersion === 0) return;

      const read = library.get("active");
      read.onsuccess = () => {
        const saved = read.result as Partial<UserLibrary> | undefined;
        if (!saved) return;
        const { history: entries = [], ...data } = saved;
        for (const entry of entries) history.add(entry);
        library.put(data, "active");
      };
    };
    request.onerror = () => reject(request.error);
    let blocked = false;
    request.onblocked = () => {
      blocked = true;
      reject(new Error("Close other tabs of this site and try again."));
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      if (blocked) db.close();
      else resolve(db);
    };
  });
}

export async function accessLibrary(
  change?: (library: UserLibrary) => UserLibrary,
  historyMode: "append" | "replace" | "merge" | "export" = "append",
): Promise<UserLibrary> {
  const db = await openDatabase();
  try {
    return await new Promise<UserLibrary>((resolve, reject) => {
      const stores = change || historyMode === "export" ? [STORE, HISTORY] : [STORE];
      const transaction = db.transaction(stores, change ? "readwrite" : "readonly");
      const store = transaction.objectStore(STORE);
      const request = store.get("active");
      let result: UserLibrary;
      let failure: unknown;
      request.onsuccess = () => {
        try {
          const current = request.result as Omit<UserLibrary, "history"> | undefined;
          result = withWatchLater(current ? { ...current, history: [] } : structuredClone(emptyLibrary));
          if (change) {
            const { history: entries, ...data } = withWatchLater(change(result));
            const history = transaction.objectStore(HISTORY);
            if (historyMode === "replace") history.clear();
            if (historyMode === "merge" && entries.length) {
              const existing = history.getAll();
              existing.onsuccess = () => {
                const key = ({ at, action, title, list }: Activity) => JSON.stringify([at, action, title, list]);
                const seen = new Set((existing.result as StoredActivity[]).map(key));
                for (const entry of entries) {
                  const signature = key(entry);
                  if (seen.has(signature)) continue;
                  history.add(entry);
                  seen.add(signature);
                }
              };
            } else {
              for (const entry of entries) history.add(entry);
            }
            store.put(data, "active");
            result = { ...data, history: [] };
          } else if (historyMode === "export") {
            const history = transaction.objectStore(HISTORY).getAll();
            history.onsuccess = () => {
              result.history = (history.result as StoredActivity[]).map(({ id, ...entry }) => entry);
            };
          }
        } catch (error) {
          failure = error;
          transaction.abort();
        }
      };
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => reject(failure ?? transaction.error ?? new Error("Browser storage operation failed."));
    });
  } finally {
    db.close();
  }
}

export async function readHistory(before?: HistoryCursor): Promise<HistoryPage> {
  const db = await openDatabase();
  try {
    return await new Promise<HistoryPage>((resolve, reject) => {
      const transaction = db.transaction(HISTORY, "readonly");
      const index = transaction.objectStore(HISTORY).index(HISTORY_ORDER);
      const request = index.openCursor(before ? IDBKeyRange.upperBound(before, true) : undefined, "prev");
      const page: HistoryPage = { entries: [] };
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        if (page.entries.length === PAGE_SIZE) {
          const last = page.entries[PAGE_SIZE - 1];
          page.next = [last.at, last.id];
          return;
        }
        page.entries.push(cursor.value as StoredActivity);
        cursor.continue();
      };
      transaction.oncomplete = () => resolve(page);
      transaction.onabort = () => reject(transaction.error ?? new Error("Activity history could not be loaded."));
    });
  } finally {
    db.close();
  }
}
