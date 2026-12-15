import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Film, Globe, Loader2, Tv, Upload, X } from 'lucide-react';
import { validateContentInput } from '../lib/validation';
import type { ContentItem, ContentType } from '../types/catalog';

interface ContentModalProps {
  isOpen: boolean;
  editingItem: ContentItem | null;
  onClose: () => void;
  onSave: (payload: {
    id?: string;
    title: string;
    type: ContentType;
    group_id: string;
    m3u_url: string;
    cover_url?: string;
    description?: string;
    season?: number | null;
    episode?: number | null;
  }) => Promise<void>;
}

const GENRE_PRESETS: Record<ContentType, string[]> = {
  MOVIE: ['Ação', 'Comédia', 'Drama', 'Ficção Científica', 'Suspense', 'Terror', 'Romance', 'Animação'],
  SERIES: ['Drama', 'Suspense', 'Ação', 'Ficção', 'Comédia', 'Crime', 'Anime'],
  DORAMA: ['Doramas K-Drama', 'Romance', 'Drama Asiático', 'Fantasia'],
  CHANNEL: ['Canais TV Ao Vivo', 'Esportes', 'Notícias', 'Infantil', 'Variedades'],
};

function stripEpisodeTag(title: string): string {
  return title
    .replace(/\s+(?:S\d{1,2}\s*E\d{1,3}|T\d{1,2}\s*E\d{1,3}|\d{1,2}x\d{1,3})\s*$/i, '')
    .trim();
}

function formatSeriesEpisodeTitle(
  baseName: string,
  seasonNum: number | null,
  episodeNum: number | null,
): string {
  const clean = baseName.trim();
  if (!clean) return '';
  if (
    /\bS\d{1,2}\s*E\d{1,3}\b/i.test(clean) ||
    /\bT\d{1,2}\s*E\d{1,3}\b/i.test(clean) ||
    /\b\d{1,2}x\d{1,3}\b/i.test(clean)
  ) {
    return clean;
  }
  if (seasonNum !== null && episodeNum !== null) {
    return `${clean} S${String(seasonNum).padStart(2, '0')}E${String(episodeNum).padStart(2, '0')}`;
  }
  return clean;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function ContentModal({ isOpen, editingItem, onClose, onSave }: ContentModalProps) {
  const [title, setTitle] = useState('');
  const [type, setType] = useState<ContentType>('MOVIE');
  const [groupId, setGroupId] = useState('Ação');
  const [videoMode, setVideoMode] = useState<'url' | 'upload'>('url');
  const [m3uUrl, setM3uUrl] = useState('');
  const [coverUrl, setCoverUrl] = useState('');
  const [description, setDescription] = useState('');
  const [season, setSeason] = useState('1');
  const [episode, setEpisode] = useState('1');

  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadLabel, setUploadLabel] = useState<string | null>(null);
  const xhrRef = useRef<XMLHttpRequest | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      if (editingItem) {
        const isEpisodic = editingItem.type === 'SERIES' || editingItem.type === 'DORAMA';
        setType(editingItem.type);
        setTitle(isEpisodic ? stripEpisodeTag(editingItem.title) : editingItem.title);
        setGroupId(editingItem.group_id);
        setM3uUrl(editingItem.m3u_url);
        setVideoMode(editingItem.m3u_url.includes('/api/media/stream/') ? 'upload' : 'url');
        setCoverUrl(editingItem.cover_url || '');
        setDescription(editingItem.description || '');
        setSeason(
          editingItem.season !== null && editingItem.season !== undefined
            ? String(editingItem.season)
            : '1',
        );
        setEpisode(
          editingItem.episode !== null && editingItem.episode !== undefined
            ? String(editingItem.episode)
            : '1',
        );
      } else {
        setTitle('');
        setType('MOVIE');
        setGroupId('Ação');
        setVideoMode('url');
        setM3uUrl('');
        setCoverUrl('');
        setDescription('');
        setSeason('1');
        setEpisode('1');
      }
      setUploading(false);
      setUploadProgress(0);
      setUploadLabel(null);
      setError(null);
      setNotice(null);
      setSaving(false);
    }
    return () => {
      xhrRef.current?.abort();
    };
  }, [isOpen, editingItem]);

  if (!isOpen) return null;

  const isEpisodic = type === 'SERIES' || type === 'DORAMA';

  const handleTypeSelect = (nextType: ContentType) => {
    setType(nextType);
    if (!editingItem) {
      const defaults = GENRE_PRESETS[nextType];
      if (defaults.length > 0 && Object.values(GENRE_PRESETS).flat().includes(groupId)) {
        setGroupId(defaults[0]);
      }
    }
  };

  const handleVideoFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setError(null);
    setNotice(null);
    setUploading(true);
    setUploadProgress(0);
    setUploadLabel(`Enviando ${file.name} (${formatBytes(file.size)})...`);

    const xhr = new XMLHttpRequest();
    xhrRef.current = xhr;
    xhr.open('POST', '/api/media/upload', true);
    xhr.setRequestHeader('X-File-Name', file.name);
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        const pct = Math.min(100, Math.round((ev.loaded / ev.total) * 100));
        setUploadProgress(pct);
        setUploadLabel(`${file.name} · ${formatBytes(ev.loaded)} / ${formatBytes(ev.total)} (${pct}%)`);
      }
    };

    xhr.onload = () => {
      setUploading(false);
      xhrRef.current = null;
      try {
        const data = JSON.parse(xhr.responseText) as {
          error?: string;
          path?: string;
          url?: string;
        };
        if (xhr.status >= 200 && xhr.status < 300 && data.path) {
          const resolvedUrl = new URL(data.path, window.location.origin).toString();
          setM3uUrl(resolvedUrl);
          if (!title.trim()) {
            setTitle(file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim());
          }
          setUploadProgress(100);
          setUploadLabel(`Vídeo pronto: ${file.name} (${formatBytes(file.size)})`);
        } else {
          setError(data.error || 'Falha ao enviar arquivo de vídeo.');
          setUploadLabel(null);
        }
      } catch {
        setError('Resposta inválida do servidor ao enviar o vídeo.');
        setUploadLabel(null);
      }
    };

    xhr.onerror = () => {
      setUploading(false);
      xhrRef.current = null;
      setUploadLabel(null);
      setError('Erro de conexão ao enviar o arquivo de vídeo.');
    };

    xhr.onabort = () => {
      setUploading(false);
      xhrRef.current = null;
      setUploadLabel(null);
    };

    xhr.send(file);
  };

  const submitPayload = async (keepOpenForNextChapter: boolean) => {
    if (uploading) {
      setError('Aguarde o envio do vídeo terminar antes de salvar.');
      return;
    }

    const parsedSeason = isEpisodic && season.trim() ? Number.parseInt(season.trim(), 10) : null;
    const parsedEpisode = isEpisodic && episode.trim() ? Number.parseInt(episode.trim(), 10) : null;

    if (isEpisodic) {
      if (parsedSeason === null || Number.isNaN(parsedSeason) || parsedSeason < 0) {
        setError('Informe o número da Temporada.');
        return;
      }
      if (parsedEpisode === null || Number.isNaN(parsedEpisode) || parsedEpisode < 0) {
        setError('Informe o número do Capítulo.');
        return;
      }
    }

    const finalTitle = isEpisodic
      ? formatSeriesEpisodeTitle(title, parsedSeason, parsedEpisode)
      : title.trim();

    const payload = {
      ...(editingItem ? { id: editingItem.id } : {}),
      title: finalTitle,
      type,
      group_id: groupId.trim() || 'Geral',
      m3u_url: m3uUrl.trim(),
      ...(coverUrl.trim() ? { cover_url: coverUrl.trim() } : {}),
      ...(description.trim() ? { description: description.trim() } : {}),
      season: parsedSeason,
      episode: parsedEpisode,
    };

    const validationError = validateContentInput(payload);
    if (validationError) {
      setError(validationError);
      return;
    }

    setError(null);
    setNotice(null);
    setSaving(true);
    try {
      await onSave(payload);
      if (keepOpenForNextChapter && isEpisodic && !editingItem) {
        const nextEp = (parsedEpisode ?? 0) + 1;
        setEpisode(String(nextEp));
        setM3uUrl('');
        setUploadProgress(0);
        setUploadLabel(null);
        setNotice(`Capítulo ${parsedEpisode} salvo! Pronto para cadastrar o Capítulo ${nextEp}.`);
      } else {
        onClose();
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar conteúdo.');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitPayload(false);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="content-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-xs"
    >
      <div className="w-full max-w-xl max-h-[92vh] flex flex-col bg-[#121826] border border-slate-800 rounded-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-slate-800 shrink-0">
          <h2 id="content-modal-title" className="text-base sm:text-lg font-semibold text-white">
            {editingItem ? 'Editar Conteúdo' : 'Adicionar Filme ou Série'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela"
            className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-4 overflow-y-auto">
          {error && (
            <div role="alert" className="p-3 text-xs text-rose-200 bg-rose-950/60 border border-rose-800/80 rounded-lg">
              {error}
            </div>
          )}

          {notice && (
            <div role="status" className="p-3 text-xs text-emerald-200 bg-emerald-950/60 border border-emerald-800/80 rounded-lg flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          {/* Type Tabs */}
          <div>
            <span className="block text-xs font-medium text-slate-300 mb-1.5">Tipo de Conteúdo *</span>
            <div role="group" aria-label="Tipo de Conteúdo" className="grid grid-cols-4 gap-1 p-1 bg-[#0B0F17] border border-slate-800 rounded-lg">
              {(
                [
                  { id: 'MOVIE', label: 'Filme', icon: Film },
                  { id: 'SERIES', label: 'Série', icon: Tv },
                  { id: 'DORAMA', label: 'Dorama', icon: Tv },
                  { id: 'CHANNEL', label: 'Canal', icon: Tv },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleTypeSelect(tab.id)}
                  className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors ${
                    type === tab.id ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="field-title" className="block text-xs font-medium text-slate-300 mb-1.5">
                {type === 'MOVIE'
                  ? 'Nome do Filme *'
                  : type === 'SERIES'
                    ? 'Nome da Série *'
                    : type === 'DORAMA'
                      ? 'Nome do Dorama *'
                      : 'Nome do Canal *'}
              </label>
              <input
                id="field-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={
                  type === 'MOVIE'
                    ? 'Ex: Interestelar (2014) 4K'
                    : isEpisodic
                      ? 'Ex: Ruptura'
                      : 'Ex: SporTV HD'
                }
                className="w-full px-3 py-2 text-sm bg-[#0B0F17] border border-slate-800 rounded-lg text-white placeholder:text-slate-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
              />
            </div>

            {isEpisodic && (
              <>
                <div>
                  <label htmlFor="field-season" className="block text-xs font-medium text-slate-300 mb-1.5">
                    Temporada *
                  </label>
                  <input
                    id="field-season"
                    type="number"
                    required
                    min={0}
                    max={999}
                    value={season}
                    onChange={(e) => setSeason(e.target.value)}
                    placeholder="1"
                    className="w-full px-3 py-2 text-sm font-mono bg-[#0B0F17] border border-slate-800 rounded-lg text-white placeholder:text-slate-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                  />
                </div>

                <div>
                  <label htmlFor="field-episode" className="block text-xs font-medium text-slate-300 mb-1.5">
                    Capítulo (Episódio) *
                  </label>
                  <input
                    id="field-episode"
                    type="number"
                    required
                    min={0}
                    max={9999}
                    value={episode}
                    onChange={(e) => setEpisode(e.target.value)}
                    placeholder="1"
                    className="w-full px-3 py-2 text-sm font-mono bg-[#0B0F17] border border-slate-800 rounded-lg text-white placeholder:text-slate-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                  />
                </div>
              </>
            )}

            <div className="sm:col-span-2 space-y-2">
              <label htmlFor="field-group" className="block text-xs font-medium text-slate-300">
                {type === 'CHANNEL' ? 'Grupo / Categoria *' : 'Gênero *'}
              </label>
              <input
                id="field-group"
                type="text"
                required
                value={groupId}
                onChange={(e) => setGroupId(e.target.value)}
                placeholder={type === 'CHANNEL' ? 'Ex: Canais Esportes' : 'Ex: Ação, Ficção Científica, Drama'}
                className="w-full px-3 py-2 text-sm bg-[#0B0F17] border border-slate-800 rounded-lg text-white placeholder:text-slate-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
              />
              <div className="flex flex-wrap gap-1.5">
                {GENRE_PRESETS[type].map((genre) => (
                  <button
                    key={genre}
                    type="button"
                    onClick={() => setGroupId(genre)}
                    className={`px-2 py-0.5 text-[11px] rounded-md border transition-colors ${
                      groupId === genre
                        ? 'bg-sky-600/20 border-sky-500/50 text-sky-300'
                        : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {genre}
                  </button>
                ))}
              </div>
            </div>

            {/* Video source: URL or Direct Large File Upload */}
            <div className="sm:col-span-2 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="field-m3u-url" className="text-xs font-medium text-slate-300">
                  {type === 'MOVIE'
                    ? 'Vídeo do Filme (Link ou Arquivo HD/4K) *'
                    : isEpisodic
                      ? 'Vídeo do Capítulo (Link ou Arquivo HD/4K) *'
                      : 'URL do Stream (M3U / HLS) *'}
                </label>
                <div className="inline-flex p-0.5 bg-[#0B0F17] border border-slate-800 rounded-md text-[11px]">
                  <button
                    type="button"
                    onClick={() => setVideoMode('url')}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded ${
                      videoMode === 'url' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Globe className="w-3 h-3" />
                    Link / URL
                  </button>
                  <button
                    type="button"
                    onClick={() => setVideoMode('upload')}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded ${
                      videoMode === 'upload' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Upload className="w-3 h-3" />
                    Enviar Vídeo
                  </button>
                </div>
              </div>

              {videoMode === 'upload' && (
                <div className="p-3 bg-[#0B0F17] border border-dashed border-slate-700 rounded-lg space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white rounded-md cursor-pointer transition-colors">
                      {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                      {uploading ? 'Enviando...' : 'Escolher Vídeo do Aparelho'}
                      <input
                        type="file"
                        accept="video/*,.mp4,.mkv,.webm,.mov,.m4v,.ts,.m3u8"
                        disabled={uploading}
                        onChange={handleVideoFileUpload}
                        className="sr-only"
                      />
                    </label>
                    {uploading && (
                      <button
                        type="button"
                        onClick={() => xhrRef.current?.abort()}
                        className="text-xs text-rose-400 hover:text-rose-300"
                      >
                        Cancelar envio
                      </button>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Suporta filmes longos em Alta Qualidade (MP4, MKV, WebM, MOV até 10 GB) com streaming instantâneo.
                  </p>
                  {uploadLabel && (
                    <div className="space-y-1">
                      <p className="text-[11px] font-mono text-sky-300 truncate">{uploadLabel}</p>
                      <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-sky-500 transition-all"
                          style={{ width: `${uploadProgress}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              <input
                id="field-m3u-url"
                type="url"
                required
                value={m3uUrl}
                onChange={(e) => setM3uUrl(e.target.value)}
                placeholder="https://servidor.com/filme-1080p.mp4"
                className="w-full px-3 py-2 text-sm font-mono bg-[#0B0F17] border border-slate-800 rounded-lg text-white placeholder:text-slate-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="field-cover" className="block text-xs font-medium text-slate-300 mb-1.5">
                URL da Capa / Pôster (opcional)
              </label>
              <input
                id="field-cover"
                type="url"
                value={coverUrl}
                onChange={(e) => setCoverUrl(e.target.value)}
                placeholder="https://..."
                className="w-full px-3 py-2 text-sm font-mono bg-[#0B0F17] border border-slate-800 rounded-lg text-white placeholder:text-slate-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="field-desc" className="block text-xs font-medium text-slate-300 mb-1.5">
                Sinopse / Observações (opcional)
              </label>
              <textarea
                id="field-desc"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Descrição curta exibida no catálogo e no bot do Telegram..."
                className="w-full px-3 py-2 text-sm bg-[#0B0F17] border border-slate-800 rounded-lg text-white placeholder:text-slate-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs sm:text-sm font-medium text-slate-300 hover:text-white border border-slate-700 rounded-lg transition-colors"
            >
              Cancelar
            </button>
            {isEpisodic && !editingItem && (
              <button
                type="button"
                disabled={saving || uploading}
                onClick={() => submitPayload(true)}
                className="px-4 py-2 text-xs sm:text-sm font-medium border border-sky-500/50 text-sky-300 hover:bg-sky-600/15 disabled:opacity-50 rounded-lg transition-colors"
              >
                Salvar e Próximo Capítulo
              </button>
            )}
            <button
              type="submit"
              disabled={saving || uploading}
              className="px-4 py-2 text-xs sm:text-sm font-medium bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white rounded-lg transition-colors"
            >
              {saving ? 'Salvando...' : editingItem ? 'Salvar Alterações' : 'Cadastrar Conteúdo'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
