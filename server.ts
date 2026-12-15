import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { createServer as createViteServer } from 'vite';
import { processTelegramUpdate } from './src/lib/botEngine.ts';
import { adminAuth } from './src/lib/firebase-admin.ts';
import { parseM3U, parseM3UDetailed } from './src/lib/m3uParser.ts';
import {
  getExtractionJob,
  queryExtractionItems,
  startExtractionJob,
  stopExtractionJob,
} from './src/server/m3uExtractor.ts';
import { fetchExternalM3UWithRedirects, fetchSingleCandidate } from './src/server/m3uFetcher.ts';
import {
  clearServerCatalog,
  deleteServerCatalogItem,
  getServerCatalogItems,
  queryServerCatalog,
  setServerCatalogFromEntries,
} from './src/server/serverCatalog.ts';
import type {
  BotConfig,
  ContentItem,
  ContentType,
  ExtractionSection,
  ParsedM3UEntry,
  TelegramInlineButton,
} from './src/types/catalog.ts';

dotenv.config();

interface AuthRequest extends Request {
  user?: DecodedIdToken;
}

interface TelegramUpdate {
  update_id: number;
  message?: {
    message_id: number;
    from?: { id: number; username?: string; first_name?: string };
    chat?: { id: number };
    text?: string;
  };
  callback_query?: {
    id: string;
    from?: { id: number; username?: string; first_name?: string };
    message?: { chat?: { id: number } };
    data?: string;
  };
}

interface PendingHistoryEvent {
  user_id: string;
  username: string;
  query: string;
  results_count: number;
  source: 'telegram';
  timestamp: string;
}

interface PendingTelegramUserEvent {
  telegram_id: string;
  username?: string;
  first_name?: string;
}

interface PendingContentAccessEvent {
  telegram_id: string;
  username?: string;
  content_id: string;
  content_title: string;
}

interface BotRuntimeState {
  ownerId: string;
  config: BotConfig;
  catalog: ContentItem[];
  isPolling: boolean;
  pollGeneration: number;
  pollOffset: number;
  pollAbortController: AbortController | null;
  webhookSecret: string;
  botUsername: string | null;
  lastError: string | null;
  lastActivityAt: string | null;
  pendingHistory: PendingHistoryEvent[];
  pendingTelegramUsers: PendingTelegramUserEvent[];
  pendingContentAccess: PendingContentAccessEvent[];
}

const botRuntimes = new Map<string, BotRuntimeState>();

function resolveEffectiveBotToken(config: BotConfig): string {
  return config.bot_token?.trim() || process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
}

function resolveEffectiveBotConfig(config: BotConfig): BotConfig {
  return {
    ...config,
    bot_name: config.bot_name?.trim() || process.env.BOT_NAME?.trim() || '',
    welcome_message:
      config.welcome_message?.trim() ||
      process.env.WELCOME_MESSAGE?.trim() ||
      'Bem-vindo ao catálogo! Digite o nome de um filme, série, dorama ou canal.',
    dns_primary: config.dns_primary?.trim() || process.env.DNS_PRIMARY?.trim() || '',
    dns_secondary: config.dns_secondary?.trim() || process.env.DNS_SECONDARY?.trim() || '',
    epg_url: config.epg_url?.trim() || process.env.EPG_URL?.trim() || '',
    api_source: config.api_source?.trim() || process.env.API_SOURCE?.trim() || '',
  };
}

function getOrCreateRuntime(ownerId: string): BotRuntimeState {
  let state = botRuntimes.get(ownerId);
  if (!state) {
    state = {
      ownerId,
      config: {
        id: 'main',
        ownerId,
        bot_name: process.env.BOT_NAME?.trim() || '',
        bot_token: '',
        welcome_message:
          process.env.WELCOME_MESSAGE?.trim() ||
          'Bem-vindo ao catálogo! Digite o nome de um filme, série, dorama ou canal.',
        support_link: '',
        dns_primary: process.env.DNS_PRIMARY?.trim() || '',
        dns_secondary: process.env.DNS_SECONDARY?.trim() || '',
        epg_url: process.env.EPG_URL?.trim() || '',
        api_source: process.env.API_SOURCE?.trim() || '',
        last_m3u_update: null,
        is_active: false,
        updated_at: new Date().toISOString(),
      },
      catalog: [],
      isPolling: false,
      pollGeneration: 0,
      pollOffset: 0,
      pollAbortController: null,
      webhookSecret: crypto.randomBytes(24).toString('hex'),
      botUsername: null,
      lastError: null,
      lastActivityAt: null,
      pendingHistory: [],
      pendingTelegramUsers: [],
      pendingContentAccess: [],
    };
    botRuntimes.set(ownerId, state);
  }
  return state;
}

const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Autenticação necessária.' });
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Token inválido.' });
    return;
  }
  try {
    req.user = await adminAuth.verifyIdToken(token);
    next();
  } catch {
    res.status(401).json({ error: 'Sessão expirada ou inválida.' });
  }
};

async function resolveOptionalScope(req: Request): Promise<string> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return 'demo';
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return 'demo';
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    return decoded.uid;
  } catch {
    return 'demo';
  }
}

async function telegramApiCall<T = unknown>(
  botToken: string,
  method: string,
  payload?: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<{ ok: boolean; result?: T; description?: string }> {
  const res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(botToken)}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: payload ? JSON.stringify(payload) : undefined,
    signal: signal ?? AbortSignal.timeout(35000),
  });
  const json = (await res.json()) as { ok: boolean; result?: T; description?: string };
  return json;
}

function formatTelegramKeyboard(buttons?: TelegramInlineButton[][]) {
  if (!buttons || buttons.length === 0) return undefined;
  return {
    inline_keyboard: buttons.map((row) =>
      row.map((btn) =>
        btn.url
          ? { text: btn.text, url: btn.url }
          : { text: btn.text, callback_data: btn.callback_data || 'cmd:help' },
      ),
    ),
  };
}

async function handleIncomingTelegramUpdate(state: BotRuntimeState, update: TelegramUpdate): Promise<void> {
  const msg = update.message;
  const cb = update.callback_query;
  const chatId = msg?.chat?.id ?? cb?.message?.chat?.id;
  if (!chatId) return;

  const from = msg?.from ?? cb?.from;
  const userId = String(from?.id ?? chatId);
  const username = from?.username ? `@${from.username}` : from?.first_name || `ID ${userId}`;

  state.pendingTelegramUsers.unshift({
    telegram_id: userId,
    username: from?.username ? `@${from.username}` : undefined,
    first_name: from?.first_name,
  });
  if (state.pendingTelegramUsers.length > 200) {
    state.pendingTelegramUsers.length = 200;
  }

  const reply = processTelegramUpdate({
    text: msg?.text,
    callbackData: cb?.data,
    config: resolveEffectiveBotConfig(state.config),
    catalog: state.catalog,
    enforceActiveFlag: true,
  });

  if (reply.searchLog) {
    state.pendingHistory.unshift({
      user_id: userId,
      username,
      query: reply.searchLog.query.slice(0, 300),
      results_count: reply.searchLog.results_count,
      source: 'telegram',
      timestamp: new Date().toISOString(),
    });
    if (state.pendingHistory.length > 200) {
      state.pendingHistory.length = 200;
    }
  }

  if (reply.accessedItem) {
    state.pendingContentAccess.unshift({
      telegram_id: userId,
      username,
      content_id: reply.accessedItem.id,
      content_title: reply.accessedItem.title,
    });
    if (state.pendingContentAccess.length > 200) {
      state.pendingContentAccess.length = 200;
    }
  }

  state.lastActivityAt = new Date().toISOString();

  const token = resolveEffectiveBotToken(state.config);
  if (!token) return;

  if (cb?.id) {
    await telegramApiCall(token, 'answerCallbackQuery', { callback_query_id: cb.id }).catch(() => {});
  }

  const replyMarkup = formatTelegramKeyboard(reply.buttons);
  const sendRes = await telegramApiCall(token, 'sendMessage', {
    chat_id: chatId,
    text: reply.text,
    parse_mode: 'Markdown',
    ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
  }).catch((err: unknown) => ({
    ok: false,
    description: err instanceof Error ? err.message : 'Erro de rede ao enviar mensagem.',
  }));

  if (!sendRes.ok) {
    // Fallback without Markdown parse_mode in case text/URLs contain unescaped underscores or brackets
    const fallbackRes = await telegramApiCall(token, 'sendMessage', {
      chat_id: chatId,
      text: reply.text,
      ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
    }).catch((err: unknown) => ({
      ok: false,
      description: err instanceof Error ? err.message : 'Erro de rede no fallback.',
    }));
    if (!fallbackRes.ok) {
      state.lastError =
        fallbackRes.description || sendRes.description || 'Falha ao enviar resposta no Telegram.';
    }
  }
}

function formatTelegramPollingError(description?: string): string {
  const msg = description || 'Erro ao consultar Telegram Bot API.';
  if (/conflict|terminated by other getUpdates/i.test(msg)) {
    return 'Conflito (409): Outro processo ou webhook está usando este Bot Token. Clique em "Conectar Bot Ao Vivo" novamente e pause qualquer outro servidor com o mesmo token.';
  }
  if (/unauthorized|not found/i.test(msg)) {
    return 'Token rejeitado pelo Telegram (401). Verifique o token gerado no @BotFather.';
  }
  return msg;
}

async function runPollingLoop(state: BotRuntimeState, generation: number): Promise<void> {
  while (state.isPolling && state.pollGeneration === generation) {
    const token = resolveEffectiveBotToken(state.config);
    if (!token) {
      if (state.pollGeneration === generation) {
        state.isPolling = false;
        state.lastError = 'Token do bot não configurado.';
      }
      break;
    }

    const controller = new AbortController();
    state.pollAbortController = controller;

    try {
      const response = await telegramApiCall<TelegramUpdate[]>(
        token,
        'getUpdates',
        {
          offset: state.pollOffset,
          timeout: 20,
          allowed_updates: ['message', 'callback_query'],
        },
        controller.signal,
      );

      if (state.pollGeneration !== generation) break;

      if (!response.ok) {
        state.lastError = formatTelegramPollingError(response.description);
        state.isPolling = false;
        break;
      }

      state.lastError = null;
      const updates = response.result || [];
      for (const upd of updates) {
        state.pollOffset = Math.max(state.pollOffset, upd.update_id + 1);
        await handleIncomingTelegramUpdate(state, upd);
      }
    } catch (err: unknown) {
      if (
        !state.isPolling ||
        state.pollGeneration !== generation ||
        (err instanceof Error && err.name === 'AbortError')
      ) {
        break;
      }
      state.lastError = err instanceof Error ? err.message : 'Falha temporária no polling.';
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  }
}

async function startRuntimePolling(
  state: BotRuntimeState,
  options: { forceDeleteWebhook?: boolean } = {},
): Promise<{ botUsername: string }> {
  const token = resolveEffectiveBotToken(state.config);
  if (!token) {
    throw new Error('Salve um Token do Telegram válido ou configure TELEGRAM_BOT_TOKEN no servidor.');
  }

  const me = await telegramApiCall<{ id: number; username: string; first_name: string }>(
    token,
    'getMe',
  );
  if (!me.ok || !me.result) {
    throw new Error(formatTelegramPollingError(me.description));
  }

  state.botUsername = me.result.username;

  if (!options.forceDeleteWebhook) {
    const webhookInfo = await telegramApiCall<{ url?: string }>(token, 'getWebhookInfo');
    if (webhookInfo.ok && webhookInfo.result?.url) {
      // Respect active webhook unless user explicitly requested Polling start
      return { botUsername: me.result.username };
    }
  } else {
    await telegramApiCall(token, 'deleteWebhook', { drop_pending_updates: false });
  }

  state.pollAbortController?.abort();
  state.pollGeneration += 1;
  const gen = state.pollGeneration;
  state.isPolling = true;
  state.lastError = null;
  void runPollingLoop(state, gen);

  return { botUsername: me.result.username };
}

// M3U fetching & recursive extraction handled by ./src/server/m3uFetcher.ts and ./src/server/m3uExtractor.ts

const MEDIA_DIR = path.resolve(process.env.MEDIA_DIR || '/tmp/streambot_media');
fs.mkdirSync(MEDIA_DIR, { recursive: true });

const VIDEO_MIME_BY_EXT: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.ts': 'video/mp2t',
  '.m3u8': 'application/vnd.apple.mpegurl',
  '.avi': 'video/x-msvideo',
};

const MAX_VIDEO_UPLOAD_BYTES = 10 * 1024 * 1024 * 1024; // 10 GB for long high-quality movies

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  // Raw streaming upload for large, long high-quality video files (zero JSON/RAM bloat)
  app.post('/api/media/upload', (req, res) => {
    const rawName = typeof req.headers['x-file-name'] === 'string' ? req.headers['x-file-name'] : 'video.mp4';
    const rawExt = path.extname(rawName).toLowerCase();
    const ext = VIDEO_MIME_BY_EXT[rawExt] ? rawExt : '.mp4';
    const fileName = `${crypto.randomUUID()}${ext}`;
    const destPath = path.join(MEDIA_DIR, fileName);

    const declaredSize = Number(req.headers['content-length'] || '0');
    if (declaredSize > MAX_VIDEO_UPLOAD_BYTES) {
      res.status(413).json({ error: 'Arquivo excede o limite de 10 GB.' });
      return;
    }

    const writeStream = fs.createWriteStream(destPath);
    let receivedBytes = 0;
    let settled = false;

    const cleanupPartial = () => {
      writeStream.destroy();
      fs.promises.unlink(destPath).catch(() => {});
    };

    req.on('data', (chunk: Buffer) => {
      receivedBytes += chunk.length;
      if (receivedBytes > MAX_VIDEO_UPLOAD_BYTES && !settled) {
        settled = true;
        cleanupPartial();
        req.destroy();
        res.status(413).json({ error: 'Arquivo excede o limite de 10 GB.' });
      }
    });

    req.on('aborted', () => {
      if (!settled) {
        settled = true;
        cleanupPartial();
      }
    });

    writeStream.on('error', () => {
      if (!settled) {
        settled = true;
        cleanupPartial();
        if (!res.headersSent) {
          res.status(500).json({ error: 'Falha ao gravar arquivo de vídeo no servidor.' });
        }
      }
    });

    writeStream.on('finish', () => {
      if (settled) return;
      settled = true;
      const streamPath = `/api/media/stream/${fileName}`;
      const baseUrl = (process.env.APP_URL || '').replace(/\/$/, '');
      const fullUrl = baseUrl
        ? `${baseUrl}${streamPath}`
        : `${req.protocol}://${req.get('host')}${streamPath}`;
      res.json({
        success: true,
        fileName,
        path: streamPath,
        url: fullUrl,
        size: receivedBytes,
      });
    });

    req.pipe(writeStream);
  });

  // HTTP Range streaming endpoint for long 1080p/4K movies & episodes
  const handleStreamMedia = async (req: Request, res: Response) => {
    const fileName = req.params.fileName;
    if (!/^[a-zA-Z0-9_-]+\.(mp4|m4v|webm|mov|mkv|ts|m3u8|avi)$/i.test(fileName)) {
      res.status(400).json({ error: 'Identificador de mídia inválido.' });
      return;
    }

    const fullPath = path.join(MEDIA_DIR, fileName);
    let stat: fs.Stats;
    try {
      stat = await fs.promises.stat(fullPath);
    } catch {
      res.status(404).json({ error: 'Arquivo de vídeo não encontrado.' });
      return;
    }

    const ext = path.extname(fileName).toLowerCase();
    const contentType = VIDEO_MIME_BY_EXT[ext] || 'video/mp4';
    const fileSize = stat.size;
    const range = req.headers.range;

    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');

    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
      if (!match) {
        res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
        return;
      }
      const start = match[1] ? Number.parseInt(match[1], 10) : 0;
      const end = match[2] ? Math.min(Number.parseInt(match[2], 10), fileSize - 1) : fileSize - 1;
      if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= fileSize) {
        res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
        return;
      }

      const chunkSize = end - start + 1;
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
      res.setHeader('Content-Length', String(chunkSize));

      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      const stream = fs.createReadStream(fullPath, { start, end });
      stream.on('error', () => res.destroy());
      stream.pipe(res);
      return;
    }

    res.status(200);
    res.setHeader('Content-Length', String(fileSize));
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    const stream = fs.createReadStream(fullPath);
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  };

  app.get('/api/media/stream/:fileName', handleStreamMedia);
  app.head('/api/media/stream/:fileName', handleStreamMedia);

  app.use(express.json({ limit: '50mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.get('/api/env/status', (_req, res) => {
    res.json({
      hasBotToken: Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim()),
      hasM3uConfig: Boolean(process.env.M3U_URL?.trim()),
      botName: process.env.BOT_NAME?.trim() || '',
      welcomeMessage: process.env.WELCOME_MESSAGE?.trim() || '',
      dnsPrimary: process.env.DNS_PRIMARY?.trim() || '',
      dnsSecondary: process.env.DNS_SECONDARY?.trim() || '',
      epgUrl: process.env.EPG_URL?.trim() || '',
      apiSource: process.env.API_SOURCE?.trim() || '',
    });
  });

  app.post('/api/m3u/parse', (req, res) => {
    const { content } = req.body as { content?: unknown };
    if (typeof content !== 'string' || !content.trim()) {
      res.status(400).json({ error: 'Cole ou envie o conteúdo de uma lista M3U válida.' });
      return;
    }
    const items = parseM3U(content);
    res.json({ success: true, count: items.length, items });
  });

  app.post('/api/m3u/fetch', async (req, res) => {
    const { url, username, password } = req.body as {
      url?: unknown;
      username?: unknown;
      password?: unknown;
    };
    if (typeof url !== 'string' || !url.trim()) {
      res.status(400).json({ error: 'Informe a URL da lista M3U.' });
      return;
    }

    try {
      const root = await fetchExternalM3UWithRedirects(
        url,
        typeof username === 'string' ? username : undefined,
        typeof password === 'string' ? password : undefined,
      );
      const parsed = parseM3UDetailed(root.text, { baseUrl: root.finalUrl });
      if (parsed.subPlaylists.length > 0 && parsed.subPlaylists.length <= 45) {
        const expanded: ParsedM3UEntry[] = [...parsed.items];
        for (let i = 0; i < parsed.subPlaylists.length; i += 10) {
          const batch = parsed.subPlaylists.slice(i, i + 10);
          const subResults = await Promise.all(
            batch.map(async (sub) => {
              const subFetch = await fetchSingleCandidate(sub.url, {
                'User-Agent': 'VLC/3.0.20 LibVLC/3.0.20',
                Accept: '*/*',
              }).catch(() => null);
              if (!subFetch) return [];
              return parseM3UDetailed(subFetch.text, {
                baseUrl: subFetch.finalUrl,
                inheritedGroup: sub.groupHint || sub.title,
                deduplicate: false,
              }).items;
            }),
          );
          for (const list of subResults) expanded.push(...list);
        }
        res.json({ success: true, count: expanded.length, items: expanded });
        return;
      }
      res.json({
        success: true,
        count: parsed.items.length,
        items: parsed.items,
        hasNestedPlaylists: parsed.subPlaylists.length > 0,
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Erro ao buscar lista M3U.';
      res.status(400).json({ error: message });
    }
  });

  app.post('/api/m3u/sync-from-env', async (_req, res) => {
    const envUrl = process.env.M3U_URL?.trim();
    if (!envUrl) {
      res.status(400).json({ error: 'Variável M3U_URL não configurada no servidor.' });
      return;
    }
    try {
      const fetched = await fetchExternalM3UWithRedirects(
        envUrl,
        process.env.M3U_USER?.trim() || undefined,
        process.env.M3U_PASS || undefined,
      );
      const items = parseM3U(fetched.text);
      res.json({
        success: true,
        count: items.length,
        items,
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Erro ao sincronizar M3U do servidor.';
      res.status(400).json({ error: message });
    }
  });

  // Recursive SSIPTV/M3U extraction job routes (handles tens/hundreds of thousands of #EXTINF links)
  app.post('/api/m3u/extract/start', async (req, res) => {
    const { url, username, password, includeSections } = req.body as {
      url?: unknown;
      username?: unknown;
      password?: unknown;
      includeSections?: unknown;
    };
    if (typeof url !== 'string' || !url.trim()) {
      res.status(400).json({ error: 'Informe a URL da lista M3U ou SSIPTV.' });
      return;
    }

    const validSections = Array.isArray(includeSections)
      ? includeSections.filter(
          (s): s is ExtractionSection => s === 'live' || s === 'movies' || s === 'series',
        )
      : undefined;

    try {
      const status = await startExtractionJob({
        url,
        username: typeof username === 'string' ? username : undefined,
        password: typeof password === 'string' ? password : undefined,
        includeSections: validSections,
      });
      res.json({ success: true, ...status });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Erro ao iniciar extração M3U.';
      res.status(400).json({ error: message });
    }
  });

  app.get('/api/m3u/extract/status/:jobId', (req, res) => {
    const job = getExtractionJob(req.params.jobId);
    if (!job) {
      res.status(404).json({ error: 'Extração não encontrada ou expirada.' });
      return;
    }
    res.json(job.status);
  });

  app.post('/api/m3u/extract/stop/:jobId', (req, res) => {
    const status = stopExtractionJob(req.params.jobId);
    if (!status) {
      res.status(404).json({ error: 'Extração não encontrada.' });
      return;
    }
    res.json(status);
  });

  app.get('/api/m3u/extract/items/:jobId', (req, res) => {
    const page = Number.parseInt(String(req.query.page || '1'), 10) || 1;
    const pageSize = Number.parseInt(String(req.query.pageSize || '100'), 10) || 100;
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const rawType = typeof req.query.type === 'string' ? req.query.type : 'ALL';
    const type =
      rawType === 'MOVIE' || rawType === 'SERIES' || rawType === 'DORAMA' || rawType === 'CHANNEL'
        ? rawType
        : 'ALL';

    const data = queryExtractionItems(req.params.jobId, { page, pageSize, q, type });
    if (!data) {
      res.status(404).json({ error: 'Extração não encontrada ou expirada.' });
      return;
    }
    res.json(data);
  });

  app.get('/api/m3u/extract/download/:jobId', (req, res) => {
    const job = getExtractionJob(req.params.jobId);
    if (!job || !fs.existsSync(job.m3uFilePath)) {
      res.status(404).json({ error: 'Arquivo extraído não encontrado.' });
      return;
    }
    res.download(job.m3uFilePath, `lista-extraida-${job.status.extractedCount}.m3u`);
  });

  // High-scale server catalog routes (for large extracted playlists + Bot Telegram search)
  app.post('/api/catalog/server/import-job', async (req, res) => {
    const scope = await resolveOptionalScope(req);
    const { jobId, types, mode } = req.body as {
      jobId?: unknown;
      types?: unknown;
      mode?: unknown;
    };
    if (typeof jobId !== 'string' || !jobId) {
      res.status(400).json({ error: 'jobId inválido.' });
      return;
    }
    const job = getExtractionJob(jobId);
    if (!job) {
      res.status(404).json({ error: 'Extração não encontrada ou expirada.' });
      return;
    }

    const typeFilter = Array.isArray(types)
      ? new Set(
          types.filter(
            (t): t is ContentType =>
              t === 'MOVIE' || t === 'SERIES' || t === 'DORAMA' || t === 'CHANNEL',
          ),
        )
      : null;

    const entries =
      typeFilter && typeFilter.size > 0
        ? job.items.filter((it) => typeFilter.has(it.type))
        : job.items;

    const result = await setServerCatalogFromEntries(
      scope,
      entries,
      mode === 'replace' ? 'replace' : 'merge',
    );

    if (scope !== 'demo') {
      const runtime = getOrCreateRuntime(scope);
      runtime.catalog = result.items;
    }

    res.json({
      success: true,
      imported: entries.length,
      summary: result.summary,
    });
  });

  app.get('/api/catalog/server/items', async (req, res) => {
    const scope = await resolveOptionalScope(req);
    const page = Number.parseInt(String(req.query.page || '1'), 10) || 1;
    const pageSize = Number.parseInt(String(req.query.pageSize || '100'), 10) || 100;
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const rawType = typeof req.query.type === 'string' ? req.query.type : 'ALL';
    const type =
      rawType === 'MOVIE' || rawType === 'SERIES' || rawType === 'DORAMA' || rawType === 'CHANNEL'
        ? rawType
        : 'ALL';
    const group = typeof req.query.group === 'string' ? req.query.group : 'ALL';

    const data = queryServerCatalog(scope, { page, pageSize, q, type, group });
    res.json(data);
  });

  app.delete('/api/catalog/server', async (req, res) => {
    const scope = await resolveOptionalScope(req);
    await clearServerCatalog(scope);
    if (scope !== 'demo') {
      const runtime = getOrCreateRuntime(scope);
      runtime.catalog = [];
    }
    res.json({ success: true });
  });

  app.delete('/api/catalog/server/:id', async (req, res) => {
    const scope = await resolveOptionalScope(req);
    const summary = await deleteServerCatalogItem(scope, req.params.id);
    if (scope !== 'demo') {
      const runtime = getOrCreateRuntime(scope);
      runtime.catalog = getServerCatalogItems(scope);
    }
    res.json({ success: true, summary });
  });

  app.post('/api/bot/simulate', async (req, res) => {
    const scope = await resolveOptionalScope(req);
    const { text, callbackData, config } = req.body as {
      text?: unknown;
      callbackData?: unknown;
      config?: BotConfig;
    };
    const serverItems = getServerCatalogItems(scope);
    const runtime = scope !== 'demo' ? getOrCreateRuntime(scope) : null;
    const effectiveCatalog =
      serverItems.length > 0 ? serverItems : runtime?.catalog || [];
    const effectiveConfig = resolveEffectiveBotConfig(
      config || runtime?.config || {
        id: 'main',
        ownerId: scope,
        bot_token: '',
        welcome_message: 'Bem-vindo ao catálogo! Digite o nome de um filme, série, dorama ou canal.',
        support_link: '',
        last_m3u_update: null,
        is_active: true,
        updated_at: new Date().toISOString(),
      },
    );
    const reply = processTelegramUpdate({
      text: typeof text === 'string' ? text : undefined,
      callbackData: typeof callbackData === 'string' ? callbackData : undefined,
      config: effectiveConfig,
      catalog: effectiveCatalog,
      enforceActiveFlag: false,
    });
    res.json(reply);
  });

  app.post('/api/bot/verify-token', requireAuth, async (req: AuthRequest, res) => {
    const { bot_token } = req.body as { bot_token?: unknown };
    const effectiveToken =
      typeof bot_token === 'string' && bot_token.trim()
        ? bot_token.trim()
        : process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
    if (!effectiveToken) {
      res.status(400).json({ error: 'Informe o token do BotFather ou configure TELEGRAM_BOT_TOKEN.' });
      return;
    }
    try {
      const result = await telegramApiCall<{ id: number; username: string; first_name: string }>(
        effectiveToken,
        'getMe',
      );
      if (!result.ok || !result.result) {
        res.status(400).json({ error: result.description || 'Token rejeitado pelo Telegram.' });
        return;
      }
      const runtime = getOrCreateRuntime(req.user!.uid);
      runtime.botUsername = result.result.username;
      res.json({
        ok: true,
        bot: {
          id: result.result.id,
          username: result.result.username,
          first_name: result.result.first_name,
        },
      });
    } catch {
      res.status(502).json({ error: 'Não foi possível comunicar com a API do Telegram.' });
    }
  });

  app.post('/api/bot/sync', requireAuth, async (req: AuthRequest, res) => {
    const uid = req.user!.uid;
    const { config, catalog } = req.body as { config?: BotConfig; catalog?: ContentItem[] };
    const runtime = getOrCreateRuntime(uid);
    const serverItems = getServerCatalogItems(uid);

    if (config) {
      runtime.config = { ...config, ownerId: uid };
    }
    if (Array.isArray(catalog)) {
      runtime.catalog = serverItems.length > 0 ? [...catalog, ...serverItems] : catalog;
    } else if (serverItems.length > 0 && runtime.catalog.length === 0) {
      runtime.catalog = serverItems;
    }

    // Auto-resume polling after server restart if the bot is active and has a token
    if (runtime.config.is_active && resolveEffectiveBotToken(runtime.config) && !runtime.isPolling) {
      await startRuntimePolling(runtime, { forceDeleteWebhook: false }).catch((err: unknown) => {
        runtime.lastError = err instanceof Error ? err.message : 'Erro ao reconectar bot.';
      });
    }

    res.json({
      success: true,
      isPolling: runtime.isPolling,
      botUsername: runtime.botUsername,
      lastError: runtime.lastError,
      catalogSize: runtime.catalog.length,
      webhookUrl: process.env.APP_URL
        ? `${process.env.APP_URL.replace(/\/$/, '')}/api/telegram/webhook/${uid}`
        : null,
    });
  });

  app.get('/api/bot/status', requireAuth, (req: AuthRequest, res) => {
    const uid = req.user!.uid;
    const runtime = getOrCreateRuntime(uid);
    res.json({
      isPolling: runtime.isPolling,
      botUsername: runtime.botUsername,
      lastError: runtime.lastError,
      lastActivityAt: runtime.lastActivityAt,
      catalogSize: runtime.catalog.length,
      pendingHistoryCount: runtime.pendingHistory.length,
      webhookUrl: process.env.APP_URL
        ? `${process.env.APP_URL.replace(/\/$/, '')}/api/telegram/webhook/${uid}`
        : null,
    });
  });

  app.post('/api/bot/polling/start', requireAuth, async (req: AuthRequest, res) => {
    const uid = req.user!.uid;
    const { config, catalog } = req.body as { config?: BotConfig; catalog?: ContentItem[] };
    const runtime = getOrCreateRuntime(uid);
    const serverItems = getServerCatalogItems(uid);

    if (config) runtime.config = { ...config, ownerId: uid };
    if (Array.isArray(catalog)) {
      runtime.catalog = serverItems.length > 0 ? [...catalog, ...serverItems] : catalog;
    } else if (serverItems.length > 0 && runtime.catalog.length === 0) {
      runtime.catalog = serverItems;
    }

    try {
      const { botUsername } = await startRuntimePolling(runtime, { forceDeleteWebhook: true });
      res.json({
        success: true,
        isPolling: true,
        botUsername,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha ao conectar com a API do Telegram.';
      const status = msg.includes('Token') || msg.includes('Conflito') ? 400 : 502;
      res.status(status).json({ error: msg });
    }
  });

  app.post('/api/bot/polling/stop', requireAuth, (req: AuthRequest, res) => {
    const runtime = getOrCreateRuntime(req.user!.uid);
    runtime.pollGeneration += 1;
    runtime.isPolling = false;
    runtime.config.is_active = false;
    runtime.pollAbortController?.abort();
    runtime.pollAbortController = null;
    res.json({ success: true, isPolling: false });
  });

  app.post('/api/bot/webhook/setup', requireAuth, async (req: AuthRequest, res) => {
    const uid = req.user!.uid;
    const runtime = getOrCreateRuntime(uid);
    const token = resolveEffectiveBotToken(runtime.config);
    if (!token) {
      res.status(400).json({ error: 'Token do bot não configurado.' });
      return;
    }

    const baseUrl = (process.env.APP_URL || '').replace(/\/$/, '');
    if (!baseUrl || !baseUrl.startsWith('https://')) {
      res.status(400).json({ error: 'APP_URL HTTPS não disponível para configurar webhook.' });
      return;
    }

    runtime.pollGeneration += 1;
    runtime.isPolling = false;
    runtime.pollAbortController?.abort();

    const webhookUrl = `${baseUrl}/api/telegram/webhook/${uid}`;
    const result = await telegramApiCall(token, 'setWebhook', {
      url: webhookUrl,
      secret_token: runtime.webhookSecret,
      allowed_updates: ['message', 'callback_query'],
    });

    if (!result.ok) {
      res.status(400).json({ error: result.description || 'Falha ao registrar webhook no Telegram.' });
      return;
    }

    res.json({ success: true, webhookUrl });
  });

  app.get('/api/bot/pending-history', requireAuth, (req: AuthRequest, res) => {
    const uid = req.user!.uid;
    const needsSync = !botRuntimes.has(uid);
    const runtime = getOrCreateRuntime(uid);
    const events = runtime.pendingHistory.splice(0, runtime.pendingHistory.length);
    const telegramUsers = runtime.pendingTelegramUsers.splice(0, runtime.pendingTelegramUsers.length);
    const contentAccess = runtime.pendingContentAccess.splice(0, runtime.pendingContentAccess.length);
    res.json({
      events,
      telegramUsers,
      contentAccess,
      needsSync,
      isPolling: runtime.isPolling,
      lastError: runtime.lastError,
      botUsername: runtime.botUsername,
    });
  });

  app.post('/api/telegram/webhook/:ownerId', async (req, res) => {
    const ownerId = req.params.ownerId;
    const runtime = botRuntimes.get(ownerId);
    if (!runtime) {
      res.status(200).send('OK');
      return;
    }

    const secretHeader = req.headers['x-telegram-bot-api-secret-token'];
    if (typeof secretHeader !== 'string' || secretHeader !== runtime.webhookSecret) {
      res.status(403).json({ error: 'Secret inválido.' });
      return;
    }

    const update = req.body as TelegramUpdate;
    await handleIncomingTelegramUpdate(runtime, update).catch((err) => {
      console.error('Erro ao processar webhook Telegram:', err);
    });
    res.status(200).send('OK');
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  const port = 3000;
  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`StreamBot Studio server listening on http://0.0.0.0:${port}`);
  });
  // Allow long multi-hour uploads/streams for high-quality movies
  server.requestTimeout = 60 * 60 * 1000;
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
