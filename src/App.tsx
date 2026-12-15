import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Bot,
  Code2,
  Film,
  History,
  LogIn,
  LogOut,
  Menu,
  Plus,
  Tv,
  Upload,
  X,
} from 'lucide-react';
import { BotStudioView } from './components/BotStudioView';
import { CatalogView, type ServerCatalogQuery } from './components/CatalogView';
import { ContentModal } from './components/ContentModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { M3UImporterView } from './components/M3UImporterView';
import { ReferenceSqlView } from './components/ReferenceSqlView';
import { SearchHistoryView } from './components/SearchHistoryView';
import { StreamPreviewModal } from './components/StreamPreviewModal';
import { auth, authFetch, logOut, signInWithGoogle } from './lib/firebase';
import {
  INITIAL_DEMO_BOT_CONFIG,
  INITIAL_DEMO_CONTENTS,
} from './lib/seedData';
import {
  bulkUpsertContents,
  clearUserSearchHistory,
  deleteAllUserContents,
  deleteUserContent,
  ensureUserProfile,
  fetchUserBotConfig,
  fetchUserContentAccess,
  fetchUserContents,
  fetchUserSearchHistory,
  fetchUserTelegramUsers,
  loadDemoState,
  recordUserContentAccess,
  recordUserSearchHistory,
  saveDemoBotConfig,
  saveDemoContentAccess,
  saveDemoContents,
  saveDemoHistory,
  saveDemoTelegramUsers,
  saveUserBotConfig,
  toggleUserTelegramActive,
  upsertSingleContent,
  upsertUserTelegramUser,
} from './lib/storageService';
import type {
  BotConfig,
  ContentAccessRecord,
  ContentItem,
  ContentType,
  ParsedM3UEntry,
  SearchHistoryEntry,
  ServerCatalogSummary,
  ServerEnvStatus,
  TelegramUserRecord,
} from './types/catalog';

const EMPTY_SERVER_SUMMARY: ServerCatalogSummary = {
  total: 0,
  groupsCount: 0,
  countsByType: { MOVIE: 0, SERIES: 0, DORAMA: 0, CHANNEL: 0 },
  updatedAt: '',
};

type NavTab = 'catalog' | 'importer' | 'bot' | 'history' | 'reference';

const NAV_ITEMS: { id: NavTab; label: string; icon: typeof Film }[] = [
  { id: 'catalog', label: 'Catálogo', icon: Film },
  { id: 'importer', label: 'Importador M3U', icon: Upload },
  { id: 'bot', label: 'Bot Telegram', icon: Bot },
  { id: 'history', label: 'Histórico & Usuários', icon: History },
  { id: 'reference', label: 'API & SQL', icon: Code2 },
];

function AppShell() {
  const [activeTab, setActiveTab] = useState<NavTab>('catalog');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [envStatus, setEnvStatus] = useState<ServerEnvStatus | null>(null);

  const [contents, setContents] = useState<ContentItem[]>(() => loadDemoState().contents);
  const [botConfig, setBotConfig] = useState<BotConfig>(() => loadDemoState().botConfig);
  const [searchHistory, setSearchHistory] = useState<SearchHistoryEntry[]>(
    () => loadDemoState().searchHistory,
  );
  const [telegramUsers, setTelegramUsers] = useState<TelegramUserRecord[]>(
    () => loadDemoState().telegramUsers,
  );
  const [contentAccess, setContentAccess] = useState<ContentAccessRecord[]>(
    () => loadDemoState().contentAccess,
  );
  const [loadingCloud, setLoadingCloud] = useState(false);

  const [serverSummary, setServerSummary] = useState<ServerCatalogSummary>(EMPTY_SERVER_SUMMARY);
  const [serverGroups, setServerGroups] = useState<string[]>([]);
  const [serverItems, setServerItems] = useState<ContentItem[]>([]);
  const [serverPage, setServerPage] = useState(1);
  const [serverTotalPages, setServerTotalPages] = useState(1);
  const [serverTotalFiltered, setServerTotalFiltered] = useState(0);
  const [serverLoading, setServerLoading] = useState(false);
  const [serverQuery, setServerQuery] = useState<ServerCatalogQuery>({
    page: 1,
    q: '',
    type: 'ALL',
    group: 'ALL',
  });

  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<ContentItem | null>(null);
  const [previewItem, setPreviewItem] = useState<ContentItem | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [botUsername, setBotUsername] = useState<string | null>(null);
  const botConfigRef = useRef(botConfig);
  const contentsRef = useRef(contents);
  const userRef = useRef(user);
  const serverQueryRef = useRef(serverQuery);
  botConfigRef.current = botConfig;
  contentsRef.current = contents;
  userRef.current = user;
  serverQueryRef.current = serverQuery;

  useEffect(() => {
    fetch('/api/env/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: ServerEnvStatus | null) => {
        if (data) setEnvStatus(data);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  const loadCloudWorkspace = useCallback(async (uid: string, email: string, name: string) => {
    setLoadingCloud(true);
    setBannerError(null);
    try {
      await ensureUserProfile(uid, email, name);
      const [cloudContents, cloudConfig, cloudHistory, cloudTgUsers, cloudAccess] = await Promise.all([
        fetchUserContents(uid),
        fetchUserBotConfig(uid),
        fetchUserSearchHistory(uid),
        fetchUserTelegramUsers(uid),
        fetchUserContentAccess(uid),
      ]);
      setContents(cloudContents);
      setBotConfig(cloudConfig);
      setSearchHistory(cloudHistory);
      setTelegramUsers(cloudTgUsers);
      setContentAccess(cloudAccess);

      // Sync active config + catalog to server runtime for Telegram Bot
      const syncRes = await authFetch('/api/bot/sync', {
        method: 'POST',
        body: JSON.stringify({ config: cloudConfig, catalog: cloudContents }),
      }).catch(() => null);
      if (syncRes && syncRes.ok) {
        const syncData = (await syncRes.json()) as { botUsername?: string | null };
        if (syncData.botUsername) setBotUsername(syncData.botUsername);
      }
    } catch (err: unknown) {
      setBannerError(
        err instanceof Error
          ? err.message
          : 'Erro ao carregar dados da nuvem.',
      );
    } finally {
      setLoadingCloud(false);
    }
  }, []);

  const fetchServerCatalog = useCallback(
    async (queryOverride?: Partial<ServerCatalogQuery>, activeUser?: User | null) => {
      const nextQuery: ServerCatalogQuery = {
        ...serverQueryRef.current,
        ...queryOverride,
      };
      setServerQuery(nextQuery);
      setServerLoading(true);
      try {
        const qs = new URLSearchParams({
          page: String(nextQuery.page),
          pageSize: '100',
          q: nextQuery.q,
          type: nextQuery.type,
          group: nextQuery.group,
        });
        const signedUser = activeUser !== undefined ? activeUser : userRef.current;
        const fetcher = signedUser ? authFetch : fetch;
        const res = await fetcher(`/api/catalog/server/items?${qs.toString()}`);
        if (!res.ok) return;
        const data = (await res.json()) as {
          summary: ServerCatalogSummary;
          groups: string[];
          items: ContentItem[];
          total: number;
          page: number;
          totalPages: number;
        };
        setServerSummary(data.summary || EMPTY_SERVER_SUMMARY);
        setServerGroups(data.groups || []);
        setServerItems(data.items || []);
        setServerTotalFiltered(data.total || 0);
        setServerPage(data.page || 1);
        setServerTotalPages(data.totalPages || 1);
      } catch {
        // Silent fallback if server catalog unavailable
      } finally {
        setServerLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!authReady) return;
    if (user) {
      void loadCloudWorkspace(user.uid, user.email || '', user.displayName || 'Operador');
    } else {
      const demo = loadDemoState();
      setContents(demo.contents);
      setBotConfig(demo.botConfig);
      setSearchHistory(demo.searchHistory);
      setTelegramUsers(demo.telegramUsers);
      setContentAccess(demo.contentAccess);
    }
    void fetchServerCatalog({ page: 1 }, user);
  }, [authReady, user, loadCloudWorkspace, fetchServerCatalog]);

  // Periodically drain real Telegram search, user, and access events into Firestore when signed in
  useEffect(() => {
    if (!user) return;
    const timer = setInterval(async () => {
      try {
        const res = await authFetch('/api/bot/pending-history');
        if (!res.ok) return;
        const data = (await res.json()) as {
          events?: Array<{
            user_id: string;
            username: string;
            query: string;
            results_count: number;
            source: 'telegram';
          }>;
          telegramUsers?: Array<{
            telegram_id: string;
            username?: string;
            first_name?: string;
          }>;
          contentAccess?: Array<{
            telegram_id: string;
            username?: string;
            content_id: string;
            content_title: string;
          }>;
          needsSync?: boolean;
          botUsername?: string | null;
        };
        if (data.botUsername) {
          setBotUsername(data.botUsername);
        }
        if (data.needsSync && botConfigRef.current.is_active) {
          await authFetch('/api/bot/sync', {
            method: 'POST',
            body: JSON.stringify({
              config: botConfigRef.current,
              catalog: contentsRef.current,
            }),
          }).catch(() => {});
        }
        if (data.events && data.events.length > 0) {
          const savedEntries: SearchHistoryEntry[] = [];
          for (const ev of data.events) {
            const entry = await recordUserSearchHistory(user.uid, ev);
            savedEntries.push(entry);
          }
          setSearchHistory((prev) => [...savedEntries, ...prev]);
        }
        if (data.telegramUsers && data.telegramUsers.length > 0) {
          for (const tgUser of data.telegramUsers) {
            const upserted = await upsertUserTelegramUser(user.uid, tgUser);
            setTelegramUsers((prev) => {
              const without = prev.filter((u) => u.id !== upserted.id);
              return [upserted, ...without];
            });
          }
        }
        if (data.contentAccess && data.contentAccess.length > 0) {
          const savedAccess: ContentAccessRecord[] = [];
          for (const acc of data.contentAccess) {
            const created = await recordUserContentAccess(user.uid, acc);
            savedAccess.push(created);
          }
          setContentAccess((prev) => [...savedAccess, ...prev]);
        }
      } catch {
        // Silent background drain
      }
    }, 8000);
    return () => clearInterval(timer);
  }, [user]);

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Falha ao autenticar com Google.');
    }
  };

  const handleSignOut = async () => {
    setAuthError(null);
    await logOut();
  };

  const syncToBotServerIfSignedIn = async (nextConfig: BotConfig, nextCatalog: ContentItem[]) => {
    if (!user) return;
    await authFetch('/api/bot/sync', {
      method: 'POST',
      body: JSON.stringify({ config: nextConfig, catalog: nextCatalog }),
    }).catch(() => {});
  };

  const handleSaveContent = async (payload: {
    id?: string;
    title: string;
    type: ContentType;
    group_id: string;
    m3u_url: string;
    cover_url?: string;
    description?: string;
    season?: number | null;
    episode?: number | null;
  }) => {
    const nowIso = new Date().toISOString();
    if (user) {
      const saved = await upsertSingleContent(user.uid, payload);
      const nextContents = payload.id
        ? contents.map((c) => (c.id === saved.id ? saved : c))
        : [saved, ...contents];
      setContents(nextContents);
      await syncToBotServerIfSignedIn(botConfig, nextContents);
    } else {
      const id =
        payload.id ||
        `demo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const item: ContentItem = {
        id,
        ownerId: 'demo',
        title: payload.title,
        type: payload.type,
        group_id: payload.group_id,
        m3u_url: payload.m3u_url,
        cover_url: payload.cover_url,
        description: payload.description,
        season: payload.season ?? null,
        episode: payload.episode ?? null,
        created_at: payload.id
          ? contents.find((c) => c.id === payload.id)?.created_at || nowIso
          : nowIso,
        updated_at: nowIso,
      };
      const nextContents = payload.id
        ? contents.map((c) => (c.id === item.id ? item : c))
        : [item, ...contents];
      setContents(nextContents);
      saveDemoContents(nextContents);
    }
  };

  const handleDeleteContent = async (item: ContentItem) => {
    if (user) {
      await deleteUserContent(user.uid, item.id);
      const nextContents = contents.filter((c) => c.id !== item.id);
      setContents(nextContents);
      await syncToBotServerIfSignedIn(botConfig, nextContents);
    } else {
      const nextContents = contents.filter((c) => c.id !== item.id);
      setContents(nextContents);
      saveDemoContents(nextContents);
    }
  };

  const handleDeleteServerItem = async (item: ContentItem) => {
    const fetcher = user ? authFetch : fetch;
    const res = await fetcher(`/api/catalog/server/${encodeURIComponent(item.id)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      await fetchServerCatalog();
    }
  };

  const handleDeleteAllContents = async () => {
    if (contents.length === 0 && serverSummary.total === 0) return;
    if (serverSummary.total > 0) {
      const fetcher = user ? authFetch : fetch;
      await fetcher('/api/catalog/server', { method: 'DELETE' }).catch(() => {});
      setServerSummary(EMPTY_SERVER_SUMMARY);
      setServerGroups([]);
      setServerItems([]);
      setServerPage(1);
      setServerTotalPages(1);
      setServerTotalFiltered(0);
      setServerQuery({ page: 1, q: '', type: 'ALL', group: 'ALL' });
    }
    if (user) {
      if (contents.length > 0) {
        await deleteAllUserContents(
          user.uid,
          contents.map((c) => c.id),
        );
      }
      setContents([]);
      await syncToBotServerIfSignedIn(botConfig, []);
    } else {
      setContents([]);
      saveDemoContents([]);
    }
  };

  const handleImportServerJob = async (
    jobId: string,
    sourceMeta?: { url?: string; username?: string },
  ): Promise<number> => {
    const fetcher = user ? authFetch : fetch;
    const res = await fetcher('/api/catalog/server/import-job', {
      method: 'POST',
      headers: user ? undefined : { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobId, mode: 'merge' }),
    });
    const data = (await res.json()) as {
      error?: string;
      imported?: number;
      summary?: ServerCatalogSummary;
    };
    if (!res.ok) {
      throw new Error(data.error || 'Falha ao importar links extraídos para o catálogo.');
    }

    const nowIso = new Date().toISOString();
    if (user) {
      const updatedConfig = await saveUserBotConfig(
        user.uid,
        {
          ...botConfig,
          ...(sourceMeta?.url ? { m3u_source_url: sourceMeta.url } : {}),
          ...(sourceMeta?.username ? { m3u_username: sourceMeta.username } : {}),
        },
        true,
      );
      setBotConfig(updatedConfig);
      await syncToBotServerIfSignedIn(updatedConfig, contents);
    } else {
      const nextConfig: BotConfig = {
        ...botConfig,
        ...(sourceMeta?.url ? { m3u_source_url: sourceMeta.url } : {}),
        ...(sourceMeta?.username ? { m3u_username: sourceMeta.username } : {}),
        last_m3u_update: nowIso,
        updated_at: nowIso,
      };
      setBotConfig(nextConfig);
      saveDemoBotConfig(nextConfig);
    }

    await fetchServerCatalog({ page: 1, q: '', type: 'ALL', group: 'ALL' });
    return data.imported ?? data.summary?.total ?? 0;
  };

  const handleImportM3U = async (
    items: ParsedM3UEntry[],
    sourceMeta?: { url?: string; username?: string },
  ) => {
    const nowIso = new Date().toISOString();
    if (user) {
      const nextContents = await bulkUpsertContents(user.uid, items, contents);
      setContents(nextContents);
      const updatedConfig = await saveUserBotConfig(
        user.uid,
        {
          ...botConfig,
          ...(sourceMeta?.url ? { m3u_source_url: sourceMeta.url } : {}),
          ...(sourceMeta?.username ? { m3u_username: sourceMeta.username } : {}),
        },
        true,
      );
      setBotConfig(updatedConfig);
      await syncToBotServerIfSignedIn(updatedConfig, nextContents);
    } else {
      const byTitle = new Map<string, ContentItem>();
      for (const existing of contents) {
        byTitle.set(existing.title.trim().toLowerCase(), existing);
      }
      for (let i = 0; i < items.length; i++) {
        const entry = items[i];
        const key = entry.title.trim().toLowerCase();
        const existing = byTitle.get(key);
        if (existing) {
          byTitle.set(key, {
            ...existing,
            ...entry,
            updated_at: nowIso,
          });
        } else {
          byTitle.set(key, {
            id: `m3u-${Date.now().toString(36)}-${i}`,
            ownerId: 'demo',
            ...entry,
            created_at: nowIso,
            updated_at: nowIso,
          });
        }
      }
      const nextContents = Array.from(byTitle.values());
      setContents(nextContents);
      saveDemoContents(nextContents);

      const nextConfig: BotConfig = {
        ...botConfig,
        ...(sourceMeta?.url ? { m3u_source_url: sourceMeta.url } : {}),
        ...(sourceMeta?.username ? { m3u_username: sourceMeta.username } : {}),
        last_m3u_update: nowIso,
        updated_at: nowIso,
      };
      setBotConfig(nextConfig);
      saveDemoBotConfig(nextConfig);
    }
  };

  const handleSaveBotConfig = async (next: BotConfig) => {
    if (user) {
      const saved = await saveUserBotConfig(user.uid, next, false);
      setBotConfig(saved);
      await syncToBotServerIfSignedIn(saved, contents);
    } else {
      const saved = { ...next, updated_at: new Date().toISOString() };
      setBotConfig(saved);
      saveDemoBotConfig(saved);
    }
  };

  const handleRecordSimulatedSearch = async (queryText: string, resultsCount: number) => {
    if (user) {
      const created = await recordUserSearchHistory(user.uid, {
        user_id: 'simulador',
        username: user.displayName || 'Operador',
        query: queryText,
        results_count: resultsCount,
        source: 'simulator',
      });
      setSearchHistory((prev) => [created, ...prev]);
    } else {
      const created: SearchHistoryEntry = {
        id: `sim-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        ownerId: 'demo',
        user_id: 'simulador',
        username: 'Operador',
        query: queryText,
        results_count: resultsCount,
        source: 'simulator',
        timestamp: new Date().toISOString(),
      };
      const next = [created, ...searchHistory];
      setSearchHistory(next);
      saveDemoHistory(next);
    }
  };

  const handleClearHistory = async () => {
    if (user) {
      await clearUserSearchHistory(
        user.uid,
        searchHistory.map((h) => h.id),
      );
      setSearchHistory([]);
    } else {
      setSearchHistory([]);
      saveDemoHistory([]);
    }
  };

  const handleRecordSimulatedAccess = async (item: ContentItem) => {
    if (user) {
      const created = await recordUserContentAccess(user.uid, {
        telegram_id: 'simulador',
        username: user.displayName || 'Operador',
        content_id: item.id,
        content_title: item.title,
      });
      setContentAccess((prev) => [created, ...prev]);
    } else {
      const created: ContentAccessRecord = {
        id: `acc-sim-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        ownerId: 'demo',
        telegram_id: 'simulador',
        username: 'Operador',
        content_id: item.id,
        content_title: item.title,
        accessed_at: new Date().toISOString(),
      };
      const next = [created, ...contentAccess];
      setContentAccess(next);
      saveDemoContentAccess(next);
    }
  };

  const handleToggleTelegramUserActive = async (tgUser: TelegramUserRecord) => {
    const nextActive = !tgUser.is_active;
    if (user) {
      await toggleUserTelegramActive(user.uid, tgUser.id, nextActive);
      setTelegramUsers((prev) =>
        prev.map((u) =>
          u.id === tgUser.id
            ? { ...u, is_active: nextActive, last_active: new Date().toISOString() }
            : u,
        ),
      );
    } else {
      const next = telegramUsers.map((u) =>
        u.id === tgUser.id
          ? { ...u, is_active: nextActive, last_active: new Date().toISOString() }
          : u,
      );
      setTelegramUsers(next);
      saveDemoTelegramUsers(next);
    }
  };

  const handleSeedCloudStarter = async () => {
    if (!user) return;
    await handleImportM3U(
      INITIAL_DEMO_CONTENTS.map(({ title, type, group_id, m3u_url, season, episode }) => ({
        title,
        type,
        group_id,
        m3u_url,
        season,
        episode,
      })),
    );
    if (!botConfig.welcome_message) {
      await handleSaveBotConfig({
        ...INITIAL_DEMO_BOT_CONFIG,
        ownerId: user.uid,
        is_active: true,
      });
    }
  };

  const currentTabTitle = NAV_ITEMS.find((t) => t.id === activeTab)?.label || 'Catálogo';

  return (
    <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-64 md:flex-col md:fixed md:inset-y-0 bg-[#0E1420] border-r border-slate-800/90">
        <div className="h-16 px-5 flex items-center gap-2.5 border-b border-slate-800/80">
          <Tv className="w-5 h-5 text-sky-400 shrink-0" aria-hidden="true" />
          <span className="font-display text-base font-bold tracking-tight text-white whitespace-nowrap">
            StreamBot Studio
          </span>
        </div>

        <nav aria-label="Navegação principal" className="flex-1 px-3 py-4 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-sky-600/15 text-sky-400 border border-sky-500/25'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/50 border border-transparent'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800/80 text-xs text-slate-400 space-y-2">
          <div>
            {user ? (
              <span className="text-emerald-400 font-medium">Sincronizado na Nuvem</span>
            ) : (
              <span className="text-slate-300 font-medium">Modo Demonstração Local</span>
            )}
          </div>
          <p className="text-slate-500 leading-relaxed">
            {user
              ? `Conta: ${user.email}`
              : 'Entre com Google para salvar na nuvem e conectar seu Bot Telegram ao vivo.'}
          </p>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] bg-[#0E1420] border-r border-slate-800 flex flex-col z-10">
            <div className="h-16 px-4 flex items-center justify-between border-b border-slate-800">
              <div className="flex items-center gap-2">
                <Tv className="w-5 h-5 text-sky-400" />
                <span className="font-display font-bold text-white">StreamBot Studio</span>
              </div>
              <button
                type="button"
                aria-label="Fechar menu"
                onClick={() => setMobileNavOpen(false)}
                className="p-1.5 text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav aria-label="Navegação móvel" className="p-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors ${
                      active
                        ? 'bg-sky-600/15 text-sky-400'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 md:pl-64 flex flex-col min-w-0">
        {/* Top Bar Contract */}
        <header className="h-16 px-4 sm:px-6 lg:px-8 border-b border-slate-800/90 bg-[#0B0F17]/95 backdrop-blur-xs sticky top-0 z-30 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Abrir menu"
              className="md:hidden p-2 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="font-display text-base sm:text-lg font-semibold text-white truncate">
              {currentTabTitle}
            </h1>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {authReady && (
              user ? (
                <div className="flex items-center gap-2">
                  <span className="hidden lg:inline text-xs text-slate-400 max-w-[180px] truncate">
                    {user.email}
                  </span>
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white border border-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sair
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white border border-slate-700 hover:border-slate-600 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Entrar com Google</span>
                  <span className="sm:hidden">Entrar</span>
                </button>
              )
            )}

            <button
              type="button"
              onClick={() => {
                setEditingItem(null);
                setModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-xs sm:text-sm font-medium bg-sky-600 hover:bg-sky-500 text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span className="hidden sm:inline">Novo Conteúdo</span>
              <span className="sm:hidden">Novo</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto space-y-6">
          {(authError || bannerError) && (
            <div role="alert" className="p-3 text-xs text-rose-200 bg-rose-950/60 border border-rose-800/80 rounded-lg">
              {authError || bannerError}
            </div>
          )}

          {user && contents.length === 0 && serverSummary.total === 0 && !loadingCloud && activeTab === 'catalog' && (
            <div className="p-4 bg-[#121826] border border-slate-800 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-slate-300">
                Sua conta na nuvem ainda não possui títulos. Deseja carregar os 8 itens iniciais de exemplo?
              </p>
              <button
                type="button"
                onClick={handleSeedCloudStarter}
                className="px-3.5 py-1.5 text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Carregar Exemplos na Nuvem
              </button>
            </div>
          )}

          {activeTab === 'catalog' && (
            <CatalogView
              contents={contents}
              loading={loadingCloud}
              serverCatalog={
                serverSummary.total > 0
                  ? {
                      summary: serverSummary,
                      groups: serverGroups,
                      items: serverItems,
                      page: serverPage,
                      totalPages: serverTotalPages,
                      totalFiltered: serverTotalFiltered,
                      loading: serverLoading,
                      query: serverQuery,
                      onQueryChange: (nextQuery) => {
                        void fetchServerCatalog(nextQuery);
                      },
                      onDeleteServerItem: handleDeleteServerItem,
                    }
                  : undefined
              }
              onAddNew={() => {
                setEditingItem(null);
                setModalOpen(true);
              }}
              onEdit={(item) => {
                setEditingItem(item);
                setModalOpen(true);
              }}
              onDelete={handleDeleteContent}
              onDeleteAll={handleDeleteAllContents}
              onPreview={(item) => setPreviewItem(item)}
              onGoToImporter={() => setActiveTab('importer')}
            />
          )}

          {activeTab === 'importer' && (
            <M3UImporterView
              initialSourceUrl={botConfig.m3u_source_url || ''}
              initialUsername={botConfig.m3u_username || ''}
              lastM3uUpdate={botConfig.last_m3u_update}
              envStatus={envStatus}
              onImportItems={handleImportM3U}
              onImportServerJob={handleImportServerJob}
            />
          )}

          {activeTab === 'bot' && (
            <BotStudioView
              isAuthenticated={Boolean(user)}
              config={botConfig}
              catalog={contents}
              serverCatalogTotal={serverSummary.total}
              envStatus={envStatus}
              onSaveConfig={handleSaveBotConfig}
              onRecordSimulatedSearch={handleRecordSimulatedSearch}
              onRecordContentAccess={handleRecordSimulatedAccess}
            />
          )}

          {activeTab === 'history' && (
            <SearchHistoryView
              history={searchHistory}
              telegramUsers={telegramUsers}
              contentAccess={contentAccess}
              onClearHistory={handleClearHistory}
              onToggleTelegramUserActive={handleToggleTelegramUserActive}
            />
          )}

          {activeTab === 'reference' && <ReferenceSqlView uid={user?.uid} />}
        </main>
      </div>

      <ContentModal
        isOpen={modalOpen}
        editingItem={editingItem}
        onClose={() => {
          setModalOpen(false);
          setEditingItem(null);
        }}
        onSave={handleSaveContent}
      />

      <StreamPreviewModal
        item={previewItem}
        botUsername={botUsername}
        onClose={() => setPreviewItem(null)}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppShell />
    </ErrorBoundary>
  );
}
