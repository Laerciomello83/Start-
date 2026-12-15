import { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import { Check, Copy, ExternalLink, Film, Play, Send, X } from 'lucide-react';
import type { ContentItem } from '../types/catalog';

interface StreamPreviewModalProps {
  item: ContentItem | null;
  botUsername?: string | null;
  onClose: () => void;
}

export function StreamPreviewModal({ item, botUsername, onClose }: StreamPreviewModalProps) {
  const [copied, setCopied] = useState(false);
  const [playerError, setPlayerError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    setPlayerError(null);
    setCopied(false);

    if (!item) return;
    const video = videoRef.current;
    if (!video) return;

    const url = item.m3u_url;
    const isHls = /\.m3u8(\?|$)/i.test(url);

    if (isHls && Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
      });
      hls.loadSource(url);
      hls.attachMedia(video);
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) {
          setPlayerError(
            'Não foi possível reproduzir este stream HLS direto no navegador (bloqueio CORS, http:// em página HTTPS ou servidor offline). Use os botões abaixo para abrir no Telegram ou Leitor Externo.',
          );
          hls.destroy();
        }
      });
      return () => {
        hls.destroy();
      };
    }

    video.src = url;
    return () => {
      video.removeAttribute('src');
      video.load();
    };
  }, [item]);

  if (!item) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(item.m3u_url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const cleanBotUser = botUsername ? botUsername.replace(/^@/, '').trim() : '';
  const telegramBotUrl = cleanBotUser
    ? `https://t.me/${cleanBotUser}?start=item_${encodeURIComponent(item.id)}`
    : null;
  const telegramShareUrl = `https://t.me/share/url?url=${encodeURIComponent(item.m3u_url)}&text=${encodeURIComponent(item.title)}`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="preview-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-xs"
    >
      <div className="w-full max-w-3xl max-h-[92vh] flex flex-col bg-[#121826] border border-slate-800 rounded-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-slate-800 shrink-0">
          <div className="min-w-0 pr-4">
            <h2 id="preview-modal-title" className="text-base sm:text-lg font-semibold text-white truncate">
              {item.title}
            </h2>
            <p className="text-xs text-slate-400">
              {item.type} · {item.group_id}
              {item.season && item.episode
                ? ` · Temporada ${String(item.season).padStart(2, '0')} · Capítulo ${String(item.episode).padStart(2, '0')}`
                : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar visualização"
            className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-4 overflow-y-auto">
          <div className="aspect-video w-full bg-black border border-slate-800 rounded-lg overflow-hidden relative flex items-center justify-center">
            {playerError ? (
              <div className="flex flex-col items-center justify-center text-center p-6 space-y-2.5 bg-gradient-to-br from-slate-900 via-[#0B0F17] to-slate-900 w-full h-full">
                <Film className="w-9 h-9 text-amber-400/80" />
                <p className="text-sm font-medium text-slate-100">{item.title}</p>
                <p className="text-xs text-slate-400 max-w-md leading-relaxed">{playerError}</p>
              </div>
            ) : (
              <video
                ref={videoRef}
                controls
                playsInline
                preload="metadata"
                poster={item.cover_url}
                onError={() =>
                  setPlayerError(
                    'O navegador não conseguiu carregar este vídeo diretamente (formato MKV/TS, link offline ou http:// em página HTTPS). Abra no Leitor Externo ou no Telegram abaixo.',
                  )
                }
                className="w-full h-full bg-black"
              />
            )}
          </div>

          {item.description && (
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">{item.description}</p>
          )}

          {/* Open in Telegram & External Players */}
          <div className="flex flex-wrap items-center gap-2">
            {telegramBotUrl && (
              <a
                href={telegramBotUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white rounded-lg transition-colors"
              >
                <Send className="w-3.5 h-3.5" />
                Abrir no Bot (@{cleanBotUser})
              </a>
            )}
            <a
              href={telegramShareUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-sky-700/70 bg-sky-950/50 hover:bg-sky-900/60 text-sky-200 rounded-lg transition-colors"
            >
              <Send className="w-3.5 h-3.5" />
              Enviar no Telegram
            </a>
            <a
              href={item.m3u_url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-700 hover:border-slate-600 bg-[#0B0F17] text-slate-200 rounded-lg transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Leitor Externo / Nova Aba
            </a>
            <a
              href={`vlc://${item.m3u_url}`}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-amber-800/70 bg-amber-950/30 hover:bg-amber-900/50 text-amber-200 rounded-lg transition-colors"
            >
              <Play className="w-3.5 h-3.5" />
              Abrir no VLC
            </a>
          </div>

          <div className="bg-[#0B0F17] border border-slate-800 rounded-lg p-3 flex items-center justify-between gap-3">
            <code className="text-xs font-mono text-sky-300 truncate">{item.m3u_url}</code>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-white rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copiado' : 'Copiar URL'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
