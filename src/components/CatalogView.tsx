import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Edit3,
  Film,
  Layers,
  Play,
  Plus,
  Radio,
  Search,
  Sparkles,
  Trash2,
  Tv,
  Upload,
} from 'lucide-react';
import type { ContentItem, ContentType, ServerCatalogSummary } from '../types/catalog';

export interface ServerCatalogQuery {
  page: number;
  q: string;
  type: 'ALL' | ContentType;
  group: string;
}

export interface ServerCatalogProps {
  summary: ServerCatalogSummary;
  groups: string[];
  items: ContentItem[];
  page: number;
  totalPages: number;
  totalFiltered: number;
  loading: boolean;
  query: ServerCatalogQuery;
  onQueryChange: (query: ServerCatalogQuery) => void;
  onDeleteServerItem: (item: ContentItem) => Promise<void>;
}

interface CatalogViewProps {
  contents: ContentItem[];
  loading: boolean;
  serverCatalog?: ServerCatalogProps;
  onAddNew: () => void;
  onEdit: (item: ContentItem) => void;
  onDelete: (item: ContentItem) => void;
  onDeleteAll: () => Promise<void>;
  onPreview: (item: ContentItem) => void;
  onGoToImporter: () => void;
}

const LOCAL_PAGE_SIZE = 100;

const TYPE_META: Record<ContentType, { label: string; colorClass: string }> = {
  MOVIE: { label: 'Filme', colorClass: 'text-sky-400' },
  SERIES: { label: 'Série', colorClass: 'text-amber-400' },
  DORAMA: { label: 'Dorama', colorClass: 'text-rose-400' },
  CHANNEL: { label: 'Canal', colorClass: 'text-emerald-400' },
};

export function CatalogView({
  contents,
  loading,
  serverCatalog,
  onAddNew,
  onEdit,
  onDelete,
  onDeleteAll,
  onPreview,
  onGoToImporter,
}: CatalogViewProps) {
  const [searchTerm, setSearchTerm] = useState(serverCatalog?.query.q ?? '');
  const [typeFilter, setTypeFilter] = useState<'ALL' | ContentType>(serverCatalog?.query.type ?? 'ALL');
  const [groupFilter, setGroupFilter] = useState<string>(serverCatalog?.query.group ?? 'ALL');
  const [localPage, setLocalPage] = useState(serverCatalog?.query.page ?? 1);
  const [groupSeriesMode, setGroupSeriesMode] = useState(false);
  const [expandedSeries, setExpandedSeries] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);

  const isHighScaleMode = Boolean(serverCatalog && serverCatalog.summary.total > 0);

  useEffect(() => {
    if (!isHighScaleMode && localPage > 1) {
      setLocalPage(1);
    }
  }, [searchTerm, typeFilter, groupFilter, isHighScaleMode]);

  useEffect(() => {
    if (isHighScaleMode && groupSeriesMode) {
      setGroupSeriesMode(false);
    }
  }, [isHighScaleMode, groupSeriesMode]);

  const updateFilters = (next: Partial<ServerCatalogQuery>) => {
    const nextQ = next.q !== undefined ? next.q : searchTerm;
    const nextType = next.type !== undefined ? next.type : typeFilter;
    const nextGroup = next.group !== undefined ? next.group : groupFilter;
    const nextPage = next.page !== undefined ? next.page : 1;

    if (next.q !== undefined) setSearchTerm(next.q);
    if (next.type !== undefined) setTypeFilter(next.type);
    if (next.group !== undefined) setGroupFilter(next.group);
    setLocalPage(nextPage);

    if (serverCatalog && serverCatalog.summary.total > 0) {
      serverCatalog.onQueryChange({
        page: nextPage,
        q: nextQ,
        type: nextType,
        group: nextGroup,
      });
    }
  };

  const extractSeriesName = (title: string): string => {
    const cleaned = title
      .replace(/\s+(?:S\d{1,2}\s*E\d{1,3}|T\d{1,2}\s*E\d{1,3}|\d{1,2}x\d{1,3}|Ep\.?\s*\d{1,3}).*$/i, '')
      .trim();
    return cleaned || title;
  };

  const stats = useMemo(() => {
    let movies = 0;
    let series = 0;
    let doramas = 0;
    let channels = 0;
    for (const c of contents) {
      if (c.type === 'MOVIE') movies++;
      else if (c.type === 'SERIES') series++;
      else if (c.type === 'DORAMA') doramas++;
      else if (c.type === 'CHANNEL') channels++;
    }
    const srv = serverCatalog?.summary;
    const srvTotal = srv?.total ?? 0;
    return {
      total: contents.length + srvTotal,
      movies: movies + (srv?.countsByType.MOVIE ?? 0),
      series: series + (srv?.countsByType.SERIES ?? 0),
      doramas: doramas + (srv?.countsByType.DORAMA ?? 0),
      channels: channels + (srv?.countsByType.CHANNEL ?? 0),
    };
  }, [contents, serverCatalog]);

  const groups = useMemo(() => {
    const set = new Set<string>();
    for (const item of contents) {
      if (item.group_id) set.add(item.group_id);
    }
    if (serverCatalog?.groups) {
      for (const grp of serverCatalog.groups) {
        if (grp) set.add(grp);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [contents, serverCatalog]);

  const filteredLocalItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return contents.filter((item) => {
      if (typeFilter !== 'ALL' && item.type !== typeFilter) return false;
      if (groupFilter !== 'ALL' && item.group_id !== groupFilter) return false;
      if (q) {
        const matchTitle = item.title.toLowerCase().includes(q);
        const matchGroup = item.group_id.toLowerCase().includes(q);
        if (!matchTitle && !matchGroup) return false;
      }
      return true;
    });
  }, [contents, typeFilter, groupFilter, searchTerm]);

  const totalPages = isHighScaleMode
    ? serverCatalog?.totalPages || 1
    : Math.max(1, Math.ceil(filteredLocalItems.length / LOCAL_PAGE_SIZE));
  const currentPage = isHighScaleMode
    ? serverCatalog?.page || 1
    : Math.min(localPage, totalPages);

  const visibleRows = useMemo(() => {
    if (isHighScaleMode && serverCatalog) {
      if (currentPage === 1 && filteredLocalItems.length > 0) {
        return [...filteredLocalItems.slice(0, 50), ...serverCatalog.items];
      }
      return serverCatalog.items;
    }
    const start = (currentPage - 1) * LOCAL_PAGE_SIZE;
    return filteredLocalItems.slice(start, start + LOCAL_PAGE_SIZE);
  }, [isHighScaleMode, serverCatalog, currentPage, filteredLocalItems]);

  const totalFilteredCount = isHighScaleMode
    ? (serverCatalog?.totalFiltered ?? 0) + (currentPage === 1 ? filteredLocalItems.length : 0)
    : filteredLocalItems.length;

  const groupedSeriesRows = useMemo(() => {
    if (!groupSeriesMode || isHighScaleMode) return null;
    const seriesBuckets = new Map<
      string,
      {
        key: string;
        seriesTitle: string;
        type: ContentType;
        group_id: string;
        seasons: Set<number>;
        episodes: ContentItem[];
      }
    >();
    const standaloneItems: ContentItem[] = [];

    for (const item of filteredLocalItems) {
      if (item.type === 'SERIES' || item.type === 'DORAMA' || (item.season && item.episode)) {
        const baseName = extractSeriesName(item.title);
        const bucketKey = `${item.type}:${baseName.toLowerCase()}`;
        let bucket = seriesBuckets.get(bucketKey);
        if (!bucket) {
          bucket = {
            key: bucketKey,
            seriesTitle: baseName,
            type: item.type,
            group_id: item.group_id,
            seasons: new Set<number>(),
            episodes: [],
          };
          seriesBuckets.set(bucketKey, bucket);
        }
        if (item.season) bucket.seasons.add(item.season);
        bucket.episodes.push(item);
      } else {
        standaloneItems.push(item);
      }
    }

    for (const bucket of seriesBuckets.values()) {
      bucket.episodes.sort((a, b) => {
        const sDiff = (a.season ?? 0) - (b.season ?? 0);
        if (sDiff !== 0) return sDiff;
        return (a.episode ?? 0) - (b.episode ?? 0);
      });
    }

    return {
      seriesGroups: Array.from(seriesBuckets.values()),
      standaloneItems,
    };
  }, [filteredLocalItems, groupSeriesMode, isHighScaleMode]);

  const handleCopyUrl = async (item: ContentItem) => {
    try {
      await navigator.clipboard.writeText(item.m3u_url);
      setCopiedId(item.id);
      setTimeout(() => setCopiedId((prev) => (prev === item.id ? null : prev)), 1800);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  };

  const handleDeleteSingle = (item: ContentItem) => {
    if (item.id.startsWith('srv-') && serverCatalog) {
      void serverCatalog.onDeleteServerItem(item);
      return;
    }
    onDelete(item);
  };

  const formatDate = (iso: string) => {
    try {
      return new Intl.DateTimeFormat('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      }).format(new Date(iso));
    } catch {
      return '—';
    }
  };

  const effectiveLoading = loading || Boolean(serverCatalog?.loading);

  return (
    <div className="space-y-6">
      {/* 4-column KPI strip */}
      <section aria-label="Resumo do catálogo" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#121826] border border-slate-800/90 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-400">
            <span>Total no Catálogo</span>
            <Film className="w-4 h-4 text-slate-500" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-semibold font-mono tabular-nums text-white" data-testid="kpi-total">
            {stats.total.toLocaleString('pt-BR')}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {groups.length.toLocaleString('pt-BR')} grupo{groups.length === 1 ? '' : 's'} ativos
          </p>
        </div>

        <div className="bg-[#121826] border border-slate-800/90 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-400">
            <span>Filmes & Séries</span>
            <Tv className="w-4 h-4 text-sky-400" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-semibold font-mono tabular-nums text-white">
            {(stats.movies + stats.series).toLocaleString('pt-BR')}
          </p>
          <p className="mt-1 text-xs text-slate-400 font-mono tabular-nums">
            {stats.movies.toLocaleString('pt-BR')} filmes · {stats.series.toLocaleString('pt-BR')} séries
          </p>
        </div>

        <div className="bg-[#121826] border border-slate-800/90 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-400">
            <span>Doramas</span>
            <Sparkles className="w-4 h-4 text-rose-400" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-semibold font-mono tabular-nums text-white">
            {stats.doramas.toLocaleString('pt-BR')}
          </p>
          <p className="mt-1 text-xs text-slate-400">K-Dramas & asiáticos</p>
        </div>

        <div className="bg-[#121826] border border-slate-800/90 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-400">
            <span>Canais ao Vivo</span>
            <Radio className="w-4 h-4 text-emerald-400" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-semibold font-mono tabular-nums text-white">
            {stats.channels.toLocaleString('pt-BR')}
          </p>
          <p className="mt-1 text-xs text-slate-400">Streams 24h indexados</p>
        </div>
      </section>

      {/* Toolbar: Search, Segmented Type Tabs, Group Selector */}
      <section className="bg-[#121826] border border-slate-800/90 rounded-xl p-4 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="relative flex-1 max-w-md">
            <label htmlFor="catalog-search" className="sr-only">
              Buscar no catálogo
            </label>
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="catalog-search"
              type="search"
              value={searchTerm}
              onChange={(e) => updateFilters({ q: e.target.value, page: 1 })}
              placeholder="Buscar título ou grupo..."
              className="w-full pl-9 pr-4 py-2 text-sm bg-[#0B0F17] border border-slate-800 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div
              role="group"
              aria-label="Filtrar por categoria"
              className="flex items-center gap-1 p-1 bg-[#0B0F17] border border-slate-800 rounded-lg overflow-x-auto"
            >
              {(
                [
                  { id: 'ALL', label: 'Todos' },
                  { id: 'MOVIE', label: 'Filmes' },
                  { id: 'SERIES', label: 'Séries' },
                  { id: 'DORAMA', label: 'Doramas' },
                  { id: 'CHANNEL', label: 'Canais' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => updateFilters({ type: tab.id, page: 1 })}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    typeFilter === tab.id
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div>
              <label htmlFor="group-filter" className="sr-only">
                Filtrar por grupo
              </label>
              <select
                id="group-filter"
                value={groupFilter}
                onChange={(e) => updateFilters({ group: e.target.value, page: 1 })}
                className="max-w-[210px] px-3 py-2 text-xs font-medium bg-[#0B0F17] border border-slate-800 rounded-lg text-slate-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
              >
                <option value="ALL">Todos os grupos ({groups.length.toLocaleString('pt-BR')})</option>
                {groups.slice(0, 500).map((grp) => (
                  <option key={grp} value={grp}>
                    {grp}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              disabled={isHighScaleMode}
              aria-pressed={groupSeriesMode}
              title={
                isHighScaleMode
                  ? 'Agrupamento automático desabilitado no modo alta escala; use a busca por título.'
                  : 'Agrupar episódios por série'
              }
              onClick={() => setGroupSeriesMode((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed ${
                groupSeriesMode
                  ? 'bg-sky-600/15 border-sky-500/40 text-sky-300'
                  : 'bg-[#0B0F17] border-slate-800 text-slate-300 hover:text-white'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              Agrupar Séries
            </button>

            {stats.total > 0 && (
              <button
                type="button"
                onClick={() => setConfirmClearOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-rose-900/70 bg-rose-950/30 text-rose-300 hover:bg-rose-950/70 hover:text-rose-200 transition-colors whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Remover Tudo
              </button>
            )}
          </div>
        </div>

        {/* Table / States */}
        {effectiveLoading && visibleRows.length === 0 ? (
          <div className="space-y-2 py-4" aria-busy="true" aria-label="Carregando catálogo">
            {[1, 2, 3, 4, 5].map((n) => (
              <div
                key={n}
                className="h-11 bg-slate-800/40 rounded-lg animate-pulse"
              />
            ))}
          </div>
        ) : stats.total === 0 ? (
          <div className="py-14 px-6 text-center border-t border-slate-800/80 space-y-4">
            <Film className="w-10 h-10 text-slate-600 mx-auto" />
            <div className="space-y-1 max-w-md mx-auto">
              <h3 className="text-base font-semibold text-white">Seu catálogo está vazio</h3>
              <p className="text-sm text-slate-400">
                Importe uma lista M3U completa automaticamente ou cadastre seu primeiro título manualmente.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={onGoToImporter}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-sky-600 hover:bg-sky-500 text-white rounded-lg transition-colors whitespace-nowrap"
              >
                <Upload className="w-4 h-4" />
                Importar Lista M3U
              </button>
              <button
                type="button"
                onClick={onAddNew}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium border border-slate-700 hover:border-slate-600 text-slate-200 rounded-lg transition-colors whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                Adicionar Manualmente
              </button>
            </div>
          </div>
        ) : visibleRows.length === 0 ? (
          <div className="py-12 px-6 text-center border-t border-slate-800/80 space-y-3">
            <p className="text-sm text-slate-300">
              Nenhum conteúdo corresponde aos filtros atuais.
            </p>
            <button
              type="button"
              onClick={() => updateFilters({ q: '', type: 'ALL', group: 'ALL', page: 1 })}
              className="px-3.5 py-1.5 text-xs font-medium text-sky-400 hover:text-sky-300 border border-slate-700 rounded-lg transition-colors"
            >
              Limpar filtros
            </button>
          </div>
        ) : groupSeriesMode && groupedSeriesRows ? (
          <div className="border-t border-slate-800/80 divide-y divide-slate-800/70">
            {groupedSeriesRows.seriesGroups.map((bucket) => {
              const isOpen = expandedSeries[bucket.key] ?? true;
              const meta = TYPE_META[bucket.type] || TYPE_META.SERIES;
              return (
                <div key={bucket.key} className="py-2">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedSeries((prev) => ({ ...prev, [bucket.key]: !isOpen }))
                    }
                    className="w-full flex items-center justify-between gap-3 px-2 py-2 rounded-lg hover:bg-slate-800/35 text-left transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {isOpen ? (
                        <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                      )}
                      <span className="text-sm font-semibold text-white truncate">
                        {bucket.seriesTitle}
                      </span>
                      <span className={`text-xs font-medium ${meta.colorClass}`}>
                        {meta.label}
                      </span>
                    </div>
                    <div className="text-xs font-mono tabular-nums text-slate-400 whitespace-nowrap">
                      {Math.max(1, bucket.seasons.size)} temp · {bucket.episodes.length} ep{bucket.episodes.length === 1 ? '' : 's'}
                    </div>
                  </button>

                  {isOpen && (
                    <div className="mt-1 ml-6 pl-4 border-l border-slate-800 space-y-1">
                      {bucket.episodes.map((ep) => (
                        <div
                          key={ep.id}
                          className="flex items-center justify-between gap-3 py-1.5 px-2 rounded-md hover:bg-slate-800/30 text-xs"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="font-mono tabular-nums text-sky-400 whitespace-nowrap">
                              {ep.season && ep.episode
                                ? `T${String(ep.season).padStart(2, '0')}·E${String(ep.episode).padStart(2, '0')}`
                                : 'EP'}
                            </span>
                            <span className="text-slate-200 truncate">{ep.title}</span>
                          </div>
                          <div className="inline-flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => onPreview(ep)}
                              aria-label={`Visualizar ${ep.title}`}
                              className="p-1 text-slate-400 hover:text-sky-400"
                            >
                              <Play className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onEdit(ep)}
                              aria-label={`Editar ${ep.title}`}
                              className="p-1 text-slate-400 hover:text-white"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteSingle(ep)}
                              aria-label={`Excluir ${ep.title}`}
                              className="p-1 text-slate-400 hover:text-rose-400"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}

            {groupedSeriesRows.standaloneItems.length > 0 && (
              <div className="pt-3 space-y-1">
                <div className="px-2 pb-1 text-xs font-medium text-slate-400">
                  Filmes & Canais ({groupedSeriesRows.standaloneItems.length})
                </div>
                {groupedSeriesRows.standaloneItems.map((item) => {
                  const meta = TYPE_META[item.type] || TYPE_META.MOVIE;
                  return (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-3 py-2 px-2 rounded-lg hover:bg-slate-800/35 text-sm"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className={`text-xs font-medium shrink-0 ${meta.colorClass}`}>
                          {meta.label}
                        </span>
                        <span className="text-slate-100 truncate">{item.title}</span>
                      </div>
                      <div className="inline-flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => onPreview(item)}
                          aria-label={`Visualizar ${item.title}`}
                          className="p-1.5 text-slate-400 hover:text-sky-400"
                        >
                          <Play className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onEdit(item)}
                          aria-label={`Editar ${item.title}`}
                          className="p-1.5 text-slate-400 hover:text-white"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteSingle(item)}
                          aria-label={`Excluir ${item.title}`}
                          className="p-1.5 text-slate-400 hover:text-rose-400"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="overflow-x-auto border-t border-slate-800/80">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800/80 text-xs font-medium text-slate-400">
                    <th className="py-3 pr-4">Título</th>
                    <th className="py-3 px-2 sm:px-3 whitespace-nowrap">Categoria</th>
                    <th className="hidden md:table-cell py-3 px-3 whitespace-nowrap">Grupo</th>
                    <th className="hidden sm:table-cell py-3 px-3 whitespace-nowrap text-right">Temp / Ep</th>
                    <th className="hidden lg:table-cell py-3 px-3 whitespace-nowrap text-right">Atualizado</th>
                    <th className="py-3 pl-2 sm:pl-3 text-right whitespace-nowrap">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 text-sm">
                  {visibleRows.map((item) => {
                    const meta = TYPE_META[item.type] || TYPE_META.MOVIE;
                    const hasEpisode =
                      item.season !== null &&
                      item.season !== undefined &&
                      item.episode !== null &&
                      item.episode !== undefined;
                    const isServerItem = item.id.startsWith('srv-');

                    return (
                      <tr
                        key={item.id}
                        className="hover:bg-slate-800/35 transition-colors group"
                      >
                        <td className="py-2.5 pr-4 max-w-[200px] sm:max-w-sm">
                          <div className="font-medium text-slate-100 truncate">
                            {item.title}
                          </div>
                          <div className="text-xs text-slate-500 font-mono truncate max-w-[180px] sm:max-w-xs">
                            {item.m3u_url}
                          </div>
                        </td>
                        <td className="py-2.5 px-2 sm:px-3 whitespace-nowrap">
                          <span className={`text-xs font-medium ${meta.colorClass}`}>
                            {meta.label}
                          </span>
                        </td>
                        <td className="hidden md:table-cell py-2.5 px-3 text-xs text-slate-300 whitespace-nowrap max-w-[180px] truncate">
                          {item.group_id}
                        </td>
                        <td className="hidden sm:table-cell py-2.5 px-3 text-right font-mono tabular-nums text-xs text-slate-300 whitespace-nowrap">
                          {hasEpisode
                            ? `T${String(item.season).padStart(2, '0')} · E${String(item.episode).padStart(2, '0')}`
                            : '—'}
                        </td>
                        <td className="hidden lg:table-cell py-2.5 px-3 text-right font-mono tabular-nums text-xs text-slate-400 whitespace-nowrap">
                          {formatDate(item.updated_at)}
                        </td>
                        <td className="py-2.5 pl-2 sm:pl-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-0.5 sm:gap-1">
                            <button
                              type="button"
                              onClick={() => onPreview(item)}
                              aria-label={`Visualizar ${item.title}`}
                              title="Visualizar stream e detalhes"
                              className="p-1.5 text-slate-400 hover:text-sky-400 hover:bg-slate-800 rounded-md transition-colors"
                            >
                              <Play className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCopyUrl(item)}
                              aria-label={`Copiar link de ${item.title}`}
                              title="Copiar URL M3U"
                              className="p-1.5 text-slate-400 hover:text-emerald-400 hover:bg-slate-800 rounded-md transition-colors"
                            >
                              {copiedId === item.id ? (
                                <Check className="w-4 h-4 text-emerald-400" />
                              ) : (
                                <Copy className="w-4 h-4" />
                              )}
                            </button>
                            {!isServerItem && (
                              <button
                                type="button"
                                onClick={() => onEdit(item)}
                                aria-label={`Editar ${item.title}`}
                                title="Editar conteúdo"
                                className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-md transition-colors"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleDeleteSingle(item)}
                              aria-label={`Excluir ${item.title}`}
                              title="Excluir conteúdo"
                              className="p-1.5 text-slate-400 hover:text-rose-400 hover:bg-slate-800 rounded-md transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-800/80 text-xs text-slate-400">
                <span className="font-mono tabular-nums">
                  Página {currentPage.toLocaleString('pt-BR')} de {totalPages.toLocaleString('pt-BR')} ({totalFilteredCount.toLocaleString('pt-BR')} resultados)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={currentPage <= 1}
                    onClick={() => updateFilters({ page: Math.max(1, currentPage - 1) })}
                    className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-700 rounded-md text-slate-200 disabled:opacity-40 hover:bg-slate-800/60 transition-colors"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    Anterior
                  </button>
                  <button
                    type="button"
                    disabled={currentPage >= totalPages}
                    onClick={() => updateFilters({ page: Math.min(totalPages, currentPage + 1) })}
                    className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-700 rounded-md text-slate-200 disabled:opacity-40 hover:bg-slate-800/60 transition-colors"
                  >
                    Próxima
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {confirmClearOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="clear-catalog-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs"
        >
          <div className="w-full max-w-md bg-[#121826] border border-slate-800 rounded-xl p-6 space-y-4">
            <div className="space-y-1.5">
              <h2 id="clear-catalog-title" className="text-base font-semibold text-white">
                Remover todo o catálogo?
              </h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                Esta ação removerá todos os <strong className="text-slate-200">{stats.total.toLocaleString('pt-BR')}</strong> títulos
                (filmes, séries, doramas e canais) do catálogo e do bot do Telegram de uma só vez.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={clearingAll}
                onClick={() => setConfirmClearOpen(false)}
                className="px-3.5 py-2 text-xs font-medium text-slate-300 hover:text-white border border-slate-700 rounded-lg transition-colors"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={clearingAll}
                onClick={async () => {
                  setClearingAll(true);
                  try {
                    await onDeleteAll();
                    setConfirmClearOpen(false);
                  } finally {
                    setClearingAll(false);
                  }
                }}
                className="px-3.5 py-2 text-xs font-medium bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white rounded-lg transition-colors"
              >
                {clearingAll ? 'Removendo...' : 'Sim, Remover Tudo'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

