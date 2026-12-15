import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileCode2,
  Globe,
  Loader2,
  PlayCircle,
  Search,
  Square,
  Upload,
} from 'lucide-react';
import { isLikelyM3UUrl, normalizeM3uUrl, parseM3U } from '../lib/m3uParser';
import { SAMPLE_M3U_PLAYLIST } from '../lib/seedData';
import type {
  ContentType,
  ExtractionJobStatus,
  ExtractionSection,
  ParsedM3UEntry,
  ServerEnvStatus,
} from '../types/catalog';

interface M3UImporterViewProps {
  initialSourceUrl?: string;
  initialUsername?: string;
  lastM3uUpdate: string | null;
  envStatus?: ServerEnvStatus | null;
  onImportItems: (
    items: ParsedM3UEntry[],
    sourceMeta?: { url?: string; username?: string },
  ) => Promise<void>;
  onImportServerJob?: (
    jobId: string,
    sourceMeta?: { url?: string; username?: string },
  ) => Promise<number>;
}

interface SelectableParsedEntry extends ParsedM3UEntry {
  key: string;
  selected: boolean;
}

const PREVIEW_PAGE_SIZE = 100;

export function M3UImporterView({
  initialSourceUrl = '',
  initialUsername = '',
  lastM3uUpdate,
  envStatus,
  onImportItems,
  onImportServerJob,
}: M3UImporterViewProps) {
  const [mode, setMode] = useState<'paste' | 'url'>('paste');
  const [m3uUrl, setM3uUrl] = useState(initialSourceUrl);
  const [m3uUser, setM3uUser] = useState(initialUsername);
  const [m3uPass, setM3uPass] = useState('');
  const [rawContent, setRawContent] = useState('');
  const [includeSections, setIncludeSections] = useState<ExtractionSection[]>([
    'live',
    'movies',
    'series',
  ]);

  const [parsedRows, setParsedRows] = useState<SelectableParsedEntry[]>([]);
  const [previewFilter, setPreviewFilter] = useState('');
  const [previewTypeFilter, setPreviewTypeFilter] = useState<'ALL' | ContentType>('ALL');
  const [previewPage, setPreviewPage] = useState(1);

  // Server extraction job state (for nested SSIPTV & large M3U playlists)
  const [activeJob, setActiveJob] = useState<ExtractionJobStatus | null>(null);
  const [jobPageRows, setJobPageRows] = useState<ParsedM3UEntry[]>([]);
  const [jobTotalFiltered, setJobTotalFiltered] = useState(0);
  const [jobTotalPages, setJobTotalPages] = useState(1);
  const [copiedRowKey, setCopiedRowKey] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failedRemoteUrl, setFailedRemoteUrl] = useState<string | null>(null);
  const [copiedFallback, setCopiedFallback] = useState(false);
  const [copyFallbackHint, setCopyFallbackHint] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const fallbackUrlInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (initialSourceUrl && !m3uUrl) setM3uUrl(initialSourceUrl);
    if (initialUsername && !m3uUser) setM3uUser(initialUsername);
  }, [initialSourceUrl, initialUsername, m3uUrl, m3uUser]);

  const fetchJobItemsPage = useCallback(
    async (jobId: string, page: number, q: string, type: 'ALL' | ContentType) => {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: String(PREVIEW_PAGE_SIZE),
        q,
        type,
      });
      const res = await fetch(`/api/m3u/extract/items/${encodeURIComponent(jobId)}?${qs.toString()}`);
      if (!res.ok) return;
      const data = (await res.json()) as {
        items: ParsedM3UEntry[];
        total: number;
        page: number;
        totalPages: number;
      };
      setJobPageRows(data.items || []);
      setJobTotalFiltered(data.total || 0);
      setJobTotalPages(data.totalPages || 1);
    },
    [],
  );

  // Poll running extraction job every 700ms until completion
  useEffect(() => {
    if (!activeJob || activeJob.status !== 'running') return;
    let cancelled = false;

    const poll = async () => {
      try {
        const res = await fetch(`/api/m3u/extract/status/${encodeURIComponent(activeJob.jobId)}`);
        if (!res.ok || cancelled) return;
        const status = (await res.json()) as ExtractionJobStatus;
        if (cancelled) return;
        setActiveJob(status);

        if (status.status !== 'running') {
          setLoading(false);
          await fetchJobItemsPage(status.jobId, 1, '', 'ALL');
          if (status.status === 'error' && status.error) {
            setError(status.error);
          } else if (status.extractedCount > 0) {
            setSuccessMsg(
              `${status.extractedCount.toLocaleString('pt-BR')} links #EXTINF extraídos! Você pode baixar o arquivo .m3u completo ou importar para o Catálogo e Bot.`,
            );
          } else {
            setError('Nenhum link #EXTINF válido foi encontrado.');
          }
        }
      } catch {
        // Retry next tick
      }
    };

    const timer = setInterval(poll, 700);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [activeJob, fetchJobItemsPage]);

  // Refresh server-paginated preview when filter or page changes
  useEffect(() => {
    if (!activeJob || activeJob.status === 'running' || activeJob.extractedCount === 0) return;
    void fetchJobItemsPage(activeJob.jobId, previewPage, previewFilter, previewTypeFilter);
  }, [activeJob, previewPage, previewFilter, previewTypeFilter, fetchJobItemsPage]);

  const selectedItems = useMemo(
    () => parsedRows.filter((row) => row.selected),
    [parsedRows],
  );

  const filteredPreviewRows = useMemo(() => {
    const q = previewFilter.trim().toLowerCase();
    return parsedRows.filter((r) => {
      if (previewTypeFilter !== 'ALL' && r.type !== previewTypeFilter) return false;
      if (!q) return true;
      return (
        r.title.toLowerCase().includes(q) ||
        r.group_id.toLowerCase().includes(q) ||
        r.type.toLowerCase().includes(q) ||
        r.m3u_url.toLowerCase().includes(q)
      );
    });
  }, [parsedRows, previewFilter, previewTypeFilter]);

  const isJobPreview = Boolean(
    activeJob && activeJob.status !== 'running' && activeJob.extractedCount > 0,
  );
  const totalPages = isJobPreview
    ? jobTotalPages
    : Math.max(1, Math.ceil(filteredPreviewRows.length / PREVIEW_PAGE_SIZE));
  const safePage = Math.min(previewPage, totalPages);

  const paginatedLocalRows = useMemo(() => {
    const start = (safePage - 1) * PREVIEW_PAGE_SIZE;
    return filteredPreviewRows.slice(start, start + PREVIEW_PAGE_SIZE);
  }, [filteredPreviewRows, safePage]);

  const applyLocalParsedResults = (entries: ParsedM3UEntry[]) => {
    setActiveJob(null);
    setJobPageRows([]);
    setPreviewFilter('');
    setPreviewTypeFilter('ALL');
    setPreviewPage(1);
    setFailedRemoteUrl(null);
    setParsedRows(
      entries.map((entry, idx) => ({
        ...entry,
        key: `${idx}-${entry.title}`,
        selected: true,
      })),
    );
  };

  const toggleSection = (sec: ExtractionSection) => {
    setIncludeSections((prev) => {
      if (prev.includes(sec)) {
        if (prev.length === 1) return prev; // Keep at least one section enabled
        return prev.filter((s) => s !== sec);
      }
      return [...prev, sec];
    });
  };

  const fetchRemotePlaylist = async (
    targetUrl: string,
    userOverride?: string,
    passOverride?: string,
  ) => {
    const cleanedUrl = normalizeM3uUrl(targetUrl);
    if (!cleanedUrl) {
      setError('Informe a URL da lista M3U.');
      return;
    }

    setFailedRemoteUrl(null);
    setCopiedFallback(false);
    setCopyFallbackHint(null);
    setParsedRows([]);
    setJobPageRows([]);
    setPreviewFilter('');
    setPreviewTypeFilter('ALL');
    setPreviewPage(1);
    setActiveJob(null);
    setLoading(true);

    try {
      const res = await fetch('/api/m3u/extract/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: cleanedUrl,
          username: (userOverride ?? m3uUser).trim() || undefined,
          password: passOverride ?? m3uPass ?? undefined,
          includeSections,
        }),
      });
      const data = (await res.json()) as ExtractionJobStatus & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Falha ao extrair lista M3U.');
      }

      setActiveJob(data);
      if (data.status !== 'running') {
        setLoading(false);
        await fetchJobItemsPage(data.jobId, 1, '', 'ALL');
        if (data.extractedCount === 0) {
          setError('Nenhum link #EXTINF válido foi encontrado nesta URL.');
        } else {
          setSuccessMsg(
            `${data.extractedCount.toLocaleString('pt-BR')} links #EXTINF extraídos com sucesso!`,
          );
        }
      }
    } catch (err: unknown) {
      if (cleanedUrl.startsWith('https://')) {
        try {
          const directRes = await fetch(cleanedUrl);
          if (directRes.ok) {
            const directText = await directRes.text();
            const directItems = parseM3U(directText);
            if (directItems.length > 0) {
              applyLocalParsedResults(directItems);
              setLoading(false);
              return;
            }
          }
        } catch {
          // Ignore CORS/network errors and show helpful recovery options below
        }
      }

      setFailedRemoteUrl(cleanedUrl);
      setError(err instanceof Error ? err.message : 'Erro ao buscar URL M3U.');
      setLoading(false);
    }
  };

  const handleStopExtraction = async () => {
    if (!activeJob) return;
    try {
      const res = await fetch(`/api/m3u/extract/stop/${encodeURIComponent(activeJob.jobId)}`, {
        method: 'POST',
      });
      if (res.ok) {
        const updated = (await res.json()) as ExtractionJobStatus;
        setActiveJob(updated);
        setLoading(false);
        await fetchJobItemsPage(updated.jobId, 1, previewFilter, previewTypeFilter);
        if (updated.extractedCount > 0) {
          setSuccessMsg(
            `Extração interrompida com ${updated.extractedCount.toLocaleString('pt-BR')} links #EXTINF prontos para download ou importação.`,
          );
        }
      }
    } catch {
      // Ignore stop error
    }
  };

  const handleFetchFromUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    await fetchRemotePlaylist(m3uUrl);
  };

  const handleSyncFromEnv = async () => {
    setError(null);
    setFailedRemoteUrl(null);
    setSuccessMsg(null);
    setLoading(true);
    try {
      const res = await fetch('/api/m3u/sync-from-env', { method: 'POST' });
      const data = (await res.json()) as { error?: string; items?: ParsedM3UEntry[] };
      if (!res.ok) {
        throw new Error(data.error || 'Falha ao sincronizar lista M3U do servidor.');
      }
      const items = data.items || [];
      applyLocalParsedResults(items);
      if (items.length === 0) {
        setError('Nenhum item #EXTINF válido encontrado na variável M3U_URL do servidor.');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao sincronizar M3U do servidor.');
    } finally {
      setLoading(false);
    }
  };

  const handleParseRawText = async () => {
    setError(null);
    setFailedRemoteUrl(null);
    setSuccessMsg(null);
    if (!rawContent.trim()) {
      setError('Cole o conteúdo da lista M3U, uma URL http:// ou carregue um arquivo.');
      return;
    }

    const detectedUrl = isLikelyM3UUrl(rawContent);
    if (detectedUrl) {
      setM3uUrl(detectedUrl);
      await fetchRemotePlaylist(detectedUrl, '', '');
      return;
    }

    const items = parseM3U(rawContent);
    applyLocalParsedResults(items);
    if (items.length === 0) {
      setError('Nenhuma entrada #EXTINF válida encontrada no texto informado.');
    }
  };

  const handleLoadSample = () => {
    setError(null);
    setFailedRemoteUrl(null);
    setSuccessMsg(null);
    setRawContent(SAMPLE_M3U_PLAYLIST);
    const items = parseM3U(SAMPLE_M3U_PLAYLIST);
    applyLocalParsedResults(items);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setFailedRemoteUrl(null);
    setSuccessMsg(null);
    try {
      const text = await file.text();
      const trimmed = text.trim();
      setRawContent(text.slice(0, 50000));

      if (trimmed.startsWith('{') && /"auth"\s*:\s*0/.test(trimmed)) {
        setError('O arquivo enviado indica login expirado ou inválido no servidor IPTV ("auth": 0).');
        return;
      }
      if (/^<!doctype\s+html|^<html\b/i.test(trimmed) && !/#extinf\b/i.test(trimmed)) {
        setError('O arquivo enviado é uma página HTML (erro 404/bloqueio do provedor), não uma lista M3U.');
        return;
      }

      const items = parseM3U(text);
      applyLocalParsedResults(items);
      if (items.length === 0) {
        setError('O arquivo selecionado não contém entradas #EXTINF válidas.');
      } else {
        setSuccessMsg(
          `${items.length.toLocaleString('pt-BR')} título${items.length === 1 ? '' : 's'} lido${items.length === 1 ? '' : 's'} do arquivo. Confira a prévia abaixo e toque em Importar.`,
        );
      }
    } catch {
      setError('Não foi possível ler o arquivo selecionado.');
    }
  };

  const handleCopyFallbackUrl = async () => {
    if (!failedRemoteUrl) return;
    setCopyFallbackHint(null);
    try {
      await navigator.clipboard.writeText(failedRemoteUrl);
      setCopiedFallback(true);
      setTimeout(() => setCopiedFallback(false), 3000);
      return;
    } catch {
      // Fallback for iframe contexts with restricted Clipboard API
    }

    const input = fallbackUrlInputRef.current;
    if (input) {
      input.focus();
      input.select();
      input.setSelectionRange(0, failedRemoteUrl.length);
      try {
        if (document.execCommand('copy')) {
          setCopiedFallback(true);
          setTimeout(() => setCopiedFallback(false), 3000);
          return;
        }
      } catch {
        // Ignore execCommand failure
      }
    }

    setCopyFallbackHint('Toque e segure no campo acima para copiar o link manualmente.');
  };

  const handleCopyItemUrl = async (rowKey: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedRowKey(rowKey);
      setTimeout(() => setCopiedRowKey((prev) => (prev === rowKey ? null : prev)), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const toggleAll = (checked: boolean) => {
    setParsedRows((prev) => prev.map((row) => ({ ...row, selected: checked })));
  };

  const toggleRow = (key: string) => {
    setParsedRows((prev) =>
      prev.map((row) => (row.key === key ? { ...row, selected: !row.selected } : row)),
    );
  };

  const updateRowType = (key: string, nextType: ContentType) => {
    setParsedRows((prev) =>
      prev.map((row) => (row.key === key ? { ...row, type: nextType } : row)),
    );
  };

  const handleConfirmImport = async () => {
    setError(null);
    setSuccessMsg(null);
    setImporting(true);
    try {
      const sourceMeta =
        mode === 'url' || activeJob?.sourceUrl
          ? { url: (activeJob?.sourceUrl || m3uUrl).trim(), username: m3uUser.trim() }
          : undefined;

      if (isJobPreview && activeJob) {
        if (activeJob.extractedCount <= 1000) {
          const res = await fetch(
            `/api/m3u/extract/items/${encodeURIComponent(activeJob.jobId)}?page=1&pageSize=1000`,
          );
          const data = (await res.json()) as { items?: ParsedM3UEntry[] };
          const items = data.items || [];
          await onImportItems(items, sourceMeta);
          setSuccessMsg(
            `${items.length.toLocaleString('pt-BR')} título${items.length === 1 ? '' : 's'} importado${items.length === 1 ? '' : 's'} com sucesso no catálogo.`,
          );
        } else if (onImportServerJob) {
          const importedCount = await onImportServerJob(activeJob.jobId, sourceMeta);
          setSuccessMsg(
            `${importedCount.toLocaleString('pt-BR')} links #EXTINF importados no Catálogo de Alta Escala e sincronizados com o Bot Telegram!`,
          );
        }
        return;
      }

      if (selectedItems.length === 0) return;
      const payload: ParsedM3UEntry[] = selectedItems.map(
        ({ title, type, group_id, m3u_url, cover_url, season, episode }) => ({
          title,
          type,
          group_id,
          m3u_url,
          ...(cover_url ? { cover_url } : {}),
          ...(season !== undefined ? { season } : {}),
          ...(episode !== undefined ? { episode } : {}),
        }),
      );
      await onImportItems(payload, sourceMeta);
      setSuccessMsg(
        `${payload.length.toLocaleString('pt-BR')} título${payload.length === 1 ? '' : 's'} importado${payload.length === 1 ? '' : 's'} com sucesso no catálogo.`,
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar itens importados.');
    } finally {
      setImporting(false);
    }
  };

  const formattedLastUpdate = useMemo(() => {
    if (!lastM3uUpdate) return 'Nunca sincronizado';
    try {
      return new Intl.DateTimeFormat('pt-BR', {
        dateStyle: 'short',
        timeStyle: 'short',
      }).format(new Date(lastM3uUpdate));
    } catch {
      return lastM3uUpdate;
    }
  }, [lastM3uUpdate]);

  const progressPct =
    activeJob && activeJob.discoveredPlaylists > 0
      ? Math.min(100, Math.round((activeJob.processedPlaylists / activeJob.discoveredPlaylists) * 100))
      : 0;

  const showPreviewSection = isJobPreview || parsedRows.length > 0;

  return (
    <div className="space-y-6">
      <section className="bg-[#121826] border border-slate-800/90 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
          <div>
            <h2 className="text-lg font-semibold text-white">Importador & Extrator M3U / SSIPTV</h2>
            <p className="text-xs text-slate-400 mt-1">
              Extrai automaticamente <code className="font-mono text-sky-300">#EXTINF</code>, links aninhados{' '}
              <code className="font-mono text-sky-300">type=&quot;playlist&quot;</code>,{' '}
              <code className="font-mono text-sky-300">group-title</code>, capa e temporada/episódio.
            </p>
          </div>
          <div className="text-xs text-slate-400 font-mono tabular-nums whitespace-nowrap">
            Última atualização: {formattedLastUpdate}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3">
          <div
            role="group"
            aria-label="Modo de importação M3U"
            className="grid grid-cols-2 sm:inline-flex items-center gap-1 p-1 bg-[#0B0F17] border border-slate-800 rounded-lg w-full sm:w-auto"
          >
            <button
              type="button"
              onClick={() => setMode('paste')}
              className={`inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'paste' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              <FileCode2 className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Colar / Arquivo</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('url')}
              className={`inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'url' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              <Globe className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">URL Remota</span>
            </button>
          </div>

          {envStatus?.hasM3uConfig && (
            <button
              type="button"
              disabled={loading}
              onClick={handleSyncFromEnv}
              className="inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-medium bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-lg transition-colors whitespace-nowrap w-full sm:w-auto"
            >
              {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Globe className="w-3.5 h-3.5" />}
              Importar via M3U_URL do Servidor
            </button>
          )}
        </div>

        {/* Section selector for multi-playlist SSIPTV links */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-400">Seções a extrair (links SSIPTV):</span>
          {(
            [
              { id: 'live', label: 'Ao Vivo (Canais)' },
              { id: 'movies', label: 'Filmes' },
              { id: 'series', label: 'Séries & Episódios' },
            ] as const
          ).map((sec) => {
            const active = includeSections.includes(sec.id);
            return (
              <button
                key={sec.id}
                type="button"
                aria-pressed={active}
                disabled={loading}
                onClick={() => toggleSection(sec.id)}
                className={`px-2.5 py-1 rounded-md border text-xs font-medium transition-colors ${
                  active
                    ? 'bg-sky-600/20 border-sky-500/50 text-sky-300'
                    : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {active ? '✓ ' : ''}
                {sec.label}
              </button>
            );
          })}
        </div>

        {mode === 'url' ? (
          <form onSubmit={handleFetchFromUrl} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div className="md:col-span-2">
                <label htmlFor="m3u-remote-url" className="block text-xs font-medium text-slate-300 mb-1.5">
                  M3U_URL ou Link SSIPTV (.m3u / .m3u8 / /ssiptv/...) *
                </label>
                <input
                  id="m3u-remote-url"
                  type="text"
                  required
                  value={m3uUrl}
                  onChange={(e) => setM3uUrl(e.target.value)}
                  placeholder="http://provedor.exemplo/ssiptv/usuario/senha ou get.php?..."
                  className="w-full px-3 py-2 text-sm font-mono bg-[#0B0F17] border border-slate-800 rounded-lg text-white placeholder:text-slate-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                />
              </div>
              <div>
                <label htmlFor="m3u-user" className="block text-xs font-medium text-slate-300 mb-1.5">
                  M3U_USER (opcional)
                </label>
                <input
                  id="m3u-user"
                  type="text"
                  value={m3uUser}
                  onChange={(e) => setM3uUser(e.target.value)}
                  placeholder="Usuário (se não estiver na URL)"
                  className="w-full px-3 py-2 text-sm bg-[#0B0F17] border border-slate-800 rounded-lg text-white placeholder:text-slate-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                />
              </div>
              <div>
                <label htmlFor="m3u-pass" className="block text-xs font-medium text-slate-300 mb-1.5">
                  M3U_PASS (opcional)
                </label>
                <input
                  id="m3u-pass"
                  type="password"
                  value={m3uPass}
                  onChange={(e) => setM3uPass(e.target.value)}
                  placeholder="Senha (se não estiver na URL)"
                  className="w-full px-3 py-2 text-sm bg-[#0B0F17] border border-slate-800 rounded-lg text-white placeholder:text-slate-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                />
              </div>
            </div>

            <div className="flex items-center justify-end">
              <button
                type="submit"
                disabled={loading}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white rounded-lg transition-colors whitespace-nowrap"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Globe className="w-4 h-4" />}
                {loading ? 'Extraindo links #EXTINF...' : 'Extrair Todos os #EXTINF'}
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-4">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <label htmlFor="m3u-raw-textarea" className="text-xs font-medium text-slate-300">
                  Conteúdo M3U (#EXTM3U / #EXTINF) ou Link http:// (M3U / SSIPTV)
                </label>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={handleLoadSample}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-400 hover:text-sky-300 transition-colors"
                  >
                    <PlayCircle className="w-3.5 h-3.5" />
                    Carregar Exemplo M3U
                  </button>
                  <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-white cursor-pointer transition-colors">
                    <Upload className="w-3.5 h-3.5" />
                    Enviar arquivo .m3u
                    <input
                      type="file"
                      accept=".m3u,.m3u8,.txt,.php,audio/x-mpegurl,application/vnd.apple.mpegurl,*/*"
                      onChange={handleFileUpload}
                      className="sr-only"
                    />
                  </label>
                </div>
              </div>
              <textarea
                id="m3u-raw-textarea"
                rows={7}
                value={rawContent}
                onChange={(e) => setRawContent(e.target.value)}
                placeholder={'Cole aqui o texto #EXTM3U/#EXTINF ou uma URL http://...\nExemplo:\nhttp://servidor.top/ssiptv/usuario/senha\nou\n#EXTM3U\n#EXTINF:-1 group-title="Doramas Legendados",Pousando no Amor S01E01\nhttps://servidor.com/dorama.mp4'}
                className="w-full px-3.5 py-2.5 text-xs font-mono bg-[#0B0F17] border border-slate-800 rounded-lg text-slate-100 placeholder:text-slate-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
              />
            </div>

            <div className="flex items-center justify-end">
              <button
                type="button"
                disabled={loading}
                onClick={handleParseRawText}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white rounded-lg transition-colors whitespace-nowrap"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileCode2 className="w-4 h-4" />}
                {loading ? 'Extraindo links #EXTINF...' : 'Extrair e Analisar Lista'}
              </button>
            </div>
          </div>
        )}

        {/* Live extraction progress banner */}
        {activeJob && activeJob.status === 'running' && (
          <div
            role="status"
            aria-live="polite"
            className="p-4 bg-[#0B0F17] border border-sky-800/70 rounded-lg space-y-3"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-medium text-sky-300">
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                <span>{activeJob.stage}</span>
              </div>
              <button
                type="button"
                onClick={handleStopExtraction}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-amber-600/20 hover:bg-amber-600/35 text-amber-200 border border-amber-500/40 rounded-md transition-colors self-start sm:self-auto"
              >
                <Square className="w-3 h-3" />
                Parar e Usar Extraídos
              </button>
            </div>

            <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-sky-500 transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono tabular-nums text-slate-300">
              <div>
                Total #EXTINF:{' '}
                <strong className="text-white">
                  {activeJob.extractedCount.toLocaleString('pt-BR')}
                </strong>
              </div>
              <div>Canais: {activeJob.countsByType.CHANNEL.toLocaleString('pt-BR')}</div>
              <div>Filmes: {activeJob.countsByType.MOVIE.toLocaleString('pt-BR')}</div>
              <div>Séries: {activeJob.countsByType.SERIES.toLocaleString('pt-BR')}</div>
            </div>
          </div>
        )}

        {error && (
          <div role="alert" className="p-3.5 text-xs text-rose-200 bg-rose-950/60 border border-rose-800/80 rounded-lg space-y-3">
            <p>{error}</p>
            {failedRemoteUrl && (
              <div className="pt-2.5 border-t border-rose-800/60 space-y-2.5">
                <p className="text-rose-100/90 leading-relaxed">
                  Servidores IPTV costumam bloquear a nuvem, e o Chrome bloqueia downloads{' '}
                  <code className="font-mono text-rose-200">http://</code> dentro desta prévia. Copie o link, cole em uma{' '}
                  <strong className="text-white">nova aba do Chrome</strong> no seu aparelho para baixar (se der 404 lá também, o link/login está expirado) e envie o arquivo:
                </p>
                <input
                  ref={fallbackUrlInputRef}
                  type="text"
                  readOnly
                  aria-label="Link M3U para copiar"
                  value={failedRemoteUrl}
                  onClick={(e) => e.currentTarget.select()}
                  className="w-full px-2.5 py-1.5 text-[11px] font-mono bg-[#0B0F17] border border-rose-800/70 rounded-md text-slate-200 select-all focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                />
                {copyFallbackHint && (
                  <p className="text-[11px] text-amber-200">{copyFallbackHint}</p>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyFallbackUrl}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-rose-900/80 hover:bg-rose-800 text-white border border-rose-700 rounded-md transition-colors"
                  >
                    {copiedFallback ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedFallback ? 'Copiado! Cole no Chrome' : '1. Copiar Link M3U'}
                  </button>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white rounded-md cursor-pointer transition-colors">
                    <Upload className="w-3.5 h-3.5" />
                    2. Enviar Arquivo Baixado
                    <input
                      type="file"
                      accept=".m3u,.m3u8,.txt,.php,audio/x-mpegurl,application/vnd.apple.mpegurl,*/*"
                      onChange={handleFileUpload}
                      className="sr-only"
                    />
                  </label>
                </div>
              </div>
            )}
          </div>
        )}

        {successMsg && (
          <div role="status" className="p-3 text-xs text-emerald-200 bg-emerald-950/60 border border-emerald-800/80 rounded-lg flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}
      </section>

      {showPreviewSection && (
        <section className="bg-[#121826] border border-slate-800/90 rounded-xl p-6 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-semibold text-white">
                {isJobPreview && activeJob
                  ? `Links #EXTINF Extraídos (${activeJob.extractedCount.toLocaleString('pt-BR')})`
                  : `Prévia da Importação (${parsedRows.length.toLocaleString('pt-BR')} detectado${parsedRows.length === 1 ? '' : 's'})`}
              </h3>
              <p className="text-xs text-slate-400 mt-0.5 font-mono tabular-nums">
                {isJobPreview && activeJob
                  ? `Canais: ${activeJob.countsByType.CHANNEL.toLocaleString('pt-BR')} · Filmes: ${activeJob.countsByType.MOVIE.toLocaleString('pt-BR')} · Séries: ${activeJob.countsByType.SERIES.toLocaleString('pt-BR')}`
                  : `${selectedItems.length.toLocaleString('pt-BR')} selecionado${selectedItems.length === 1 ? '' : 's'} para upsert no catálogo`}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  aria-label="Filtrar prévia"
                  value={previewFilter}
                  onChange={(e) => {
                    setPreviewFilter(e.target.value);
                    setPreviewPage(1);
                  }}
                  placeholder="Filtrar título, grupo ou URL..."
                  className="w-full sm:w-56 pl-8 pr-3 py-1.5 text-xs bg-[#0B0F17] border border-slate-800 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                />
              </div>

              <select
                aria-label="Filtrar categoria extraída"
                value={previewTypeFilter}
                onChange={(e) => {
                  setPreviewTypeFilter(e.target.value as 'ALL' | ContentType);
                  setPreviewPage(1);
                }}
                className="px-2.5 py-1.5 text-xs bg-[#0B0F17] border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
              >
                <option value="ALL">Todas categorias</option>
                <option value="CHANNEL">Canais</option>
                <option value="MOVIE">Filmes</option>
                <option value="SERIES">Séries</option>
                <option value="DORAMA">Doramas</option>
              </select>

              {isJobPreview && activeJob && (
                <a
                  href={`/api/m3u/extract/download/${encodeURIComponent(activeJob.jobId)}`}
                  download={`lista-extraida-${activeJob.extractedCount}.m3u`}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium bg-sky-600 hover:bg-sky-500 text-white rounded-lg transition-colors whitespace-nowrap"
                >
                  <Download className="w-4 h-4" />
                  Baixar .m3u Completo
                </a>
              )}

              <button
                type="button"
                disabled={importing || (!isJobPreview && selectedItems.length === 0)}
                onClick={handleConfirmImport}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-lg transition-colors whitespace-nowrap"
              >
                {importing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                {importing
                  ? 'Importando...'
                  : isJobPreview && activeJob
                    ? `Importar ${activeJob.extractedCount.toLocaleString('pt-BR')} para Catálogo & Bot`
                    : `Importar ${selectedItems.length.toLocaleString('pt-BR')} Títulos`}
              </button>
            </div>
          </div>

          <div className="overflow-x-auto border-t border-slate-800/80">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800/80 text-xs font-medium text-slate-400">
                  {!isJobPreview && (
                    <th className="py-3 pr-3 w-8">
                      <input
                        type="checkbox"
                        aria-label="Selecionar todos os itens analisados"
                        checked={selectedItems.length === parsedRows.length}
                        onChange={(e) => toggleAll(e.target.checked)}
                        className="rounded border-slate-700 bg-[#0B0F17] text-sky-500"
                      />
                    </th>
                  )}
                  <th className="py-3 pr-4">Título & Link Extraído</th>
                  <th className="py-3 px-3">Categoria</th>
                  <th className="hidden md:table-cell py-3 px-3">Grupo</th>
                  <th className="hidden sm:table-cell py-3 px-3 text-right">Temp / Ep</th>
                  <th className="py-3 pl-3 text-right">Copiar</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-sm">
                {isJobPreview
                  ? jobPageRows.map((row, idx) => {
                      const rowKey = `${safePage}-${idx}-${row.m3u_url}`;
                      return (
                        <tr key={rowKey} className="hover:bg-slate-800/35 transition-colors">
                          <td className="py-2.5 pr-4 max-w-[220px] sm:max-w-md">
                            <div className="font-medium text-slate-100 truncate">{row.title}</div>
                            <div className="text-xs font-mono text-slate-500 truncate max-w-[200px] sm:max-w-sm">
                              {row.m3u_url}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-xs font-medium text-sky-300 whitespace-nowrap">
                            {row.type}
                          </td>
                          <td className="hidden md:table-cell py-2.5 px-3 text-xs text-slate-300 max-w-[200px] truncate">
                            {row.group_id}
                          </td>
                          <td className="hidden sm:table-cell py-2.5 px-3 text-right font-mono tabular-nums text-xs text-slate-300 whitespace-nowrap">
                            {row.season && row.episode
                              ? `T${String(row.season).padStart(2, '0')} · E${String(row.episode).padStart(2, '0')}`
                              : '—'}
                          </td>
                          <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => handleCopyItemUrl(rowKey, row.m3u_url)}
                              aria-label={`Copiar link de ${row.title}`}
                              className="p-1.5 text-slate-400 hover:text-emerald-400 hover:bg-slate-800 rounded-md transition-colors"
                            >
                              {copiedRowKey === rowKey ? (
                                <Check className="w-4 h-4 text-emerald-400" />
                              ) : (
                                <Copy className="w-4 h-4" />
                              )}
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  : paginatedLocalRows.map((row) => (
                      <tr key={row.key} className="hover:bg-slate-800/35 transition-colors">
                        <td className="py-2.5 pr-3">
                          <input
                            type="checkbox"
                            aria-label={`Selecionar ${row.title}`}
                            checked={row.selected}
                            onChange={() => toggleRow(row.key)}
                            className="rounded border-slate-700 bg-[#0B0F17] text-sky-500"
                          />
                        </td>
                        <td className="py-2.5 pr-4 max-w-[200px] sm:max-w-sm">
                          <div className="font-medium text-slate-100 truncate">{row.title}</div>
                          <div className="text-xs font-mono text-slate-500 truncate max-w-[180px] sm:max-w-xs">
                            {row.m3u_url}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <select
                            aria-label={`Categoria de ${row.title}`}
                            value={row.type}
                            onChange={(e) => updateRowType(row.key, e.target.value as ContentType)}
                            className="px-2.5 py-1 text-xs bg-[#0B0F17] border border-slate-700 rounded-md text-slate-100"
                          >
                            <option value="MOVIE">MOVIE</option>
                            <option value="SERIES">SERIES</option>
                            <option value="DORAMA">DORAMA</option>
                            <option value="CHANNEL">CHANNEL</option>
                          </select>
                        </td>
                        <td className="hidden md:table-cell py-2.5 px-3 text-xs text-slate-300 max-w-[180px] truncate">
                          {row.group_id}
                        </td>
                        <td className="hidden sm:table-cell py-2.5 px-3 text-right font-mono tabular-nums text-xs text-slate-300 whitespace-nowrap">
                          {row.season && row.episode
                            ? `T${String(row.season).padStart(2, '0')} · E${String(row.episode).padStart(2, '0')}`
                            : '—'}
                        </td>
                        <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleCopyItemUrl(row.key, row.m3u_url)}
                            aria-label={`Copiar link de ${row.title}`}
                            className="p-1.5 text-slate-400 hover:text-emerald-400 hover:bg-slate-800 rounded-md transition-colors"
                          >
                            {copiedRowKey === row.key ? (
                              <Check className="w-4 h-4 text-emerald-400" />
                            ) : (
                              <Copy className="w-4 h-4" />
                            )}
                          </button>
                        </td>
                      </tr>
                    ))}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between pt-2 border-t border-slate-800/80 text-xs text-slate-400">
              <span className="font-mono tabular-nums">
                Página {safePage} de {totalPages.toLocaleString('pt-BR')} (
                {(isJobPreview ? jobTotalFiltered : filteredPreviewRows.length).toLocaleString('pt-BR')} itens)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPreviewPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-700 rounded-md text-slate-200 disabled:opacity-40"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  Anterior
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPreviewPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-700 rounded-md text-slate-200 disabled:opacity-40"
                >
                  Próxima
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
