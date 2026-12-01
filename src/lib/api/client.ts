import type {
  AddTorrentOptions, FilePriority, MainData, PeersResponse, RssRule, RssTree, SearchPlugin, SearchResults, SearchStatus, TorrentFile, TorrentProperties, Tracker,
} from './types';

const BASE: string = import.meta.env.VITE_API_BASE ?? 'api/v2';

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function request(path: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(`${BASE}/${path}`, { credentials: 'same-origin', ...init });
  if (res.status === 401 || res.status === 403) throw new ApiError(res.status, 'Not authenticated');
  if (!res.ok) throw new ApiError(res.status, (await res.text()) || res.statusText);
  return res;
}

function form(data: Record<string, string | number | boolean>): RequestInit {
  return { method: 'POST', body: new URLSearchParams(Object.entries(data).map(([k, v]) => [k, String(v)])) };
}

const hashes = (h: string[]) => h.join('|');

export interface AddResult { added: number; failed: number }

/** 5.x answers with JSON counts; older builds with "Ok." / "Fails.". */
export function parseAddResult(text: string): AddResult {
  const t = text.trim();
  if (t === 'Fails.') throw new ApiError(400, 'qBittorrent rejected the torrent');
  try {
    const j = JSON.parse(t) as { success_count?: number; failure_count?: number };
    const added = j.success_count ?? 0, failed = j.failure_count ?? 0;
    if (added === 0 && failed > 0) throw new ApiError(400, 'qBittorrent rejected the torrent');
    return { added, failed };
  } catch (e) {
    if (e instanceof ApiError) throw e;
    return { added: 1, failed: 0 }; // "Ok."
  }
}

export const api = {
  /** Resolves true on success; qBittorrent answers 200 "Fails." on bad credentials. */
  async login(username: string, password: string): Promise<boolean> {
    try {
      const res = await request('auth/login', form({ username, password }));
      return (await res.text()).trim() !== 'Fails.';
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return false;
      throw e;
    }
  },
  logout: () => request('auth/logout', { method: 'POST' }),
  version: async () => (await request('app/version')).text(),

  async maindata(rid: number): Promise<MainData> {
    return (await request(`sync/maindata?rid=${rid}`)).json();
  },

  // v5 renamed pause/resume to stop/start
  stop: (h: string[]) => request('torrents/stop', form({ hashes: hashes(h) })),
  start: (h: string[]) => request('torrents/start', form({ hashes: hashes(h) })),
  forceStart: (h: string[], value = true) =>
    request('torrents/setForceStart', form({ hashes: hashes(h), value })),
  recheck: (h: string[]) => request('torrents/recheck', form({ hashes: hashes(h) })),
  reannounce: (h: string[]) => request('torrents/reannounce', form({ hashes: hashes(h) })),
  remove: (h: string[], deleteFiles: boolean) =>
    request('torrents/delete', form({ hashes: hashes(h), deleteFiles })),
  setCategory: (h: string[], category: string) =>
    request('torrents/setCategory', form({ hashes: hashes(h), category })),
  addTags: (h: string[], tags: string[]) =>
    request('torrents/addTags', form({ hashes: hashes(h), tags: tags.join(',') })),
  removeTags: (h: string[], tags: string[]) =>
    request('torrents/removeTags', form({ hashes: hashes(h), tags: tags.join(',') })),
  setAutoManagement: (h: string[], enable: boolean) =>
    request('torrents/setAutoManagement', form({ hashes: hashes(h), enable })),
  setLocation: (h: string[], location: string) =>
    request('torrents/setLocation', form({ hashes: hashes(h), location })),
  createCategory: (category: string, savePath = '') =>
    request('torrents/createCategory', form({ category, savePath })),
  editCategory: (category: string, savePath: string) =>
    request('torrents/editCategory', form({ category, savePath })),
  removeCategories: (names: string[]) =>
    request('torrents/removeCategories', form({ categories: names.join('\n') })),
  createTags: (tags: string[]) => request('torrents/createTags', form({ tags: tags.join(',') })),
  deleteTags: (tags: string[]) => request('torrents/deleteTags', form({ tags: tags.join(',') })),
  priority: (h: string[], op: 'topPrio' | 'bottomPrio' | 'increasePrio' | 'decreasePrio') =>
    request(`torrents/${op}`, form({ hashes: hashes(h) })),

  async properties(hash: string): Promise<TorrentProperties> {
    return (await request(`torrents/properties?hash=${hash}`)).json();
  },
  async trackers(hash: string): Promise<Tracker[]> {
    return (await request(`torrents/trackers?hash=${hash}`)).json();
  },
  async files(hash: string): Promise<TorrentFile[]> {
    return (await request(`torrents/files?hash=${hash}`)).json();
  },
  async peers(hash: string): Promise<PeersResponse> {
    return (await request(`sync/torrentPeers?hash=${hash}&rid=0`)).json();
  },
  setFilePriority: (hash: string, ids: number[], priority: FilePriority) =>
    request('torrents/filePrio', form({ hash, id: ids.join('|'), priority })),
  rename: (hash: string, name: string) => request('torrents/rename', form({ hash, name })),

  preferences: async (): Promise<Record<string, unknown>> => (await request('app/preferences')).json(),
  setPreferences: (prefs: object) => request('app/setPreferences', form({ json: JSON.stringify(prefs) })),
  rssItems: async (): Promise<RssTree> => (await request('rss/items?withData=true')).json(),
  rssAddFeed: (url: string, path: string) => request('rss/addFeed', form({ url, path })),
  rssSetFeedUrl: (path: string, url: string) => request('rss/setFeedURL', form({ path, url })),
  rssRemoveItem: (path: string) => request('rss/removeItem', form({ path })),
  rssMoveItem: (itemPath: string, destPath: string) => request('rss/moveItem', form({ itemPath, destPath })),
  rssRefresh: (itemPath: string) => request('rss/refreshItem', form({ itemPath })),
  /** without an articleId the whole feed is marked read */
  rssMarkRead: (itemPath: string, articleId?: string) =>
    request('rss/markAsRead', form(articleId ? { itemPath, articleId } : { itemPath })),
  rssRules: async (): Promise<Record<string, RssRule>> => (await request('rss/rules')).json(),
  rssSetRule: (ruleName: string, ruleDef: RssRule) =>
    request('rss/setRule', form({ ruleName, ruleDef: JSON.stringify(ruleDef) })),
  rssRenameRule: (ruleName: string, newRuleName: string) =>
    request('rss/renameRule', form({ ruleName, newRuleName })),
  rssRemoveRule: (ruleName: string) => request('rss/removeRule', form({ ruleName })),
  rssMatching: async (ruleName: string): Promise<Record<string, string[]>> =>
    (await request('rss/matchingArticles', form({ ruleName }))).json(),
  defaultSavePath: async () => (await request('app/defaultSavePath')).text(),

  toggleAltSpeed: () => request('transfer/toggleSpeedLimitsMode', { method: 'POST' }),

  async add(opts: AddTorrentOptions): Promise<AddResult> {
    const body = new FormData();
    if (opts.urls) body.set('urls', opts.urls);
    for (const f of opts.files ?? []) body.append('torrents', f, f.name);
    if (opts.savepath) body.set('savepath', opts.savepath);
    if (opts.category) body.set('category', opts.category);
    if (opts.tags) body.set('tags', opts.tags);
    if (opts.stopped) body.set('stopped', 'true');
    if (opts.sequentialDownload) body.set('sequentialDownload', 'true');
    if (opts.firstLastPiecePrio) body.set('firstLastPiecePrio', 'true');
    const text = (await request('torrents/add', { method: 'POST', body })).text();
    return parseAddResult(await text);
  },

  // search (plugins run on the qBittorrent host)
  searchPlugins: async (): Promise<SearchPlugin[]> => (await request('search/plugins')).json(),
  searchStart: async (pattern: string, category: string, plugins: string): Promise<number> =>
    ((await (await request('search/start', form({ pattern, category, plugins }))).json()) as { id: number }).id,
  /** with no id: every search the server still holds */
  searchStatus: async (id?: number): Promise<SearchStatus[]> =>
    (await request(`search/status${id === undefined ? '' : `?id=${id}`}`)).json(),
  searchResults: async (id: number, offset: number, limit = 500): Promise<SearchResults> =>
    (await request(`search/results?id=${id}&limit=${limit}&offset=${offset}`)).json(),
  searchStop: (id: number) => request('search/stop', form({ id })),
  searchDelete: (id: number) => request('search/delete', form({ id })),
  searchEnablePlugin: (names: string[], enable: boolean) =>
    request('search/enablePlugin', form({ names: names.join('|'), enable })),
  searchInstallPlugin: (sources: string[]) => request('search/installPlugin', form({ sources: sources.join('|') })),
  searchUninstallPlugin: (names: string[]) => request('search/uninstallPlugin', form({ names: names.join('|') })),
  searchUpdatePlugins: () => request('search/updatePlugins', { method: 'POST' }),
  /** lets the plugin fetch the .torrent itself, for sites whose links only the plugin can resolve */
  searchDownload: (torrentUrl: string, pluginName: string) =>
    request('search/downloadTorrent', form({ torrentUrl, pluginName })),
};
