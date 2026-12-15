import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseM3UDetailed } from '../lib/m3uParser.ts';
import type {
  ContentType,
  ExtractionCountsByType,
  ExtractionJobStatus,
  ExtractionSection,
  ParsedM3UEntry,
} from '../types/catalog.ts';
import { fetchExternalM3UWithRedirects, fetchSingleCandidate } from './m3uFetcher.ts';

const EXTRACT_DIR = path.resolve(process.env.EXTRACT_DIR || '/tmp/streambot_m3u');
fs.mkdirSync(EXTRACT_DIR, { recursive: true });

interface QueueTask {
  url: string;
  depth: number;
  inheritedGroup?: string;
}

export interface ExtractionJobRecord {
  status: ExtractionJobStatus;
  items: ParsedM3UEntry[];
  seenKeys: Set<string>;
  visitedUrls: Set<string>;
  m3uFilePath: string;
  aborted: boolean;
  includeSections: Set<ExtractionSection>;
}

const extractionJobs = new Map<string, ExtractionJobRecord>();
const MAX_KEPT_JOBS = 3;

function cleanupOldJobs() {
  if (extractionJobs.size <= MAX_KEPT_JOBS) return;
  const entries = Array.from(extractionJobs.entries());
  for (let i = 0; i < entries.length - MAX_KEPT_JOBS; i++) {
    const [oldId, rec] = entries[i];
    if (rec.status.status === 'running') continue;
    extractionJobs.delete(oldId);
    fs.promises.unlink(rec.m3uFilePath).catch(() => {});
  }
}

function classifyPlaylistSection(title: string, url: string): ExtractionSection | null {
  const t = title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const u = url.toLowerCase();
  if (u.includes('/live') || /\b(ao vivo|canais|tv)\b/.test(t)) return 'live';
  if (u.includes('/movies') || /\b(filmes|movie)\b/.test(t)) return 'movies';
  if (u.includes('/series') || u.includes('/episodes') || /\b(series|novelas|doramas|animes)\b/.test(t)) {
    return 'series';
  }
  return null;
}

function formatExtInfLine(entry: ParsedM3UEntry): string {
  const safeLogo = (entry.cover_url || '').replace(/[\r\n"]/g, '');
  const safeGroup = (entry.group_id || 'Geral').replace(/[\r\n"]/g, '');
  const safeTitle = entry.title.replace(/[\r\n]+/g, ' ').trim();
  const logoAttr = safeLogo ? ` tvg-logo="${safeLogo}"` : '';
  return `#EXTINF:-1${logoAttr} group-title="${safeGroup}",${safeTitle}\n${entry.m3u_url}\n`;
}

function createEmptyCounts(): ExtractionCountsByType {
  return { MOVIE: 0, SERIES: 0, DORAMA: 0, CHANNEL: 0 };
}

async function fetchSubPlaylistText(url: string): Promise<{ text: string; finalUrl: string }> {
  const headers = {
    'User-Agent': 'VLC/3.0.20 LibVLC/3.0.20',
    Accept: '*/*',
  };
  try {
    return await fetchSingleCandidate(url, headers, 15000);
  } catch {
    // Retry once after short backoff
    await new Promise((r) => setTimeout(r, 250));
    return await fetchSingleCandidate(url, headers, 15000);
  }
}

export async function startExtractionJob(params: {
  url: string;
  username?: string;
  password?: string;
  includeSections?: ExtractionSection[];
}): Promise<ExtractionJobStatus> {
  cleanupOldJobs();

  const jobId = crypto.randomUUID();
  const m3uFilePath = path.join(EXTRACT_DIR, `${jobId}.m3u`);
  const sections = new Set<ExtractionSection>(
    params.includeSections && params.includeSections.length > 0
      ? params.includeSections
      : ['live', 'movies', 'series'],
  );

  // Fetch root playlist synchronously first so invalid URLs / 404 / auth errors fail immediately
  const rootFetch = await fetchExternalM3UWithRedirects(
    params.url,
    params.username,
    params.password,
  );
  const rootParsed = parseM3UDetailed(rootFetch.text, {
    baseUrl: rootFetch.finalUrl,
    deduplicate: false,
  });

  const record: ExtractionJobRecord = {
    status: {
      jobId,
      sourceUrl: rootFetch.finalUrl,
      status: 'running',
      stage: 'Iniciando extração das sub-listas...',
      discoveredPlaylists: 1,
      processedPlaylists: 1,
      failedPlaylists: 0,
      extractedCount: 0,
      countsByType: createEmptyCounts(),
      error: null,
      startedAt: new Date().toISOString(),
      finishedAt: null,
    },
    items: [],
    seenKeys: new Set<string>(),
    visitedUrls: new Set<string>([rootFetch.finalUrl]),
    m3uFilePath,
    aborted: false,
    includeSections: sections,
  };

  extractionJobs.set(jobId, record);

  const writeStream = fs.createWriteStream(m3uFilePath, { encoding: 'utf8' });
  writeStream.write('#EXTM3U\n');

  const appendEntry = (entry: ParsedM3UEntry) => {
    const dedupKey = `${entry.title.trim().toLowerCase()}|${entry.m3u_url}`;
    if (record.seenKeys.has(dedupKey)) return;
    record.seenKeys.add(dedupKey);
    record.items.push(entry);
    record.status.extractedCount = record.items.length;
    record.status.countsByType[entry.type] += 1;
    writeStream.write(formatExtInfLine(entry));
  };

  for (const item of rootParsed.items) {
    appendEntry(item);
  }

  const queue: QueueTask[] = [];
  for (const sub of rootParsed.subPlaylists) {
    const section = classifyPlaylistSection(sub.title, sub.url);
    if (section && !sections.has(section)) continue;
    if (!record.visitedUrls.has(sub.url)) {
      record.visitedUrls.add(sub.url);
      queue.push({
        url: sub.url,
        depth: 1,
        inheritedGroup: sub.groupHint || sub.title,
      });
    }
  }

  record.status.discoveredPlaylists = 1 + queue.length;

  // Flat playlist (no nested sub-playlists) -> complete immediately!
  if (queue.length === 0) {
    await new Promise<void>((resolve) => writeStream.end(resolve));
    record.status.status = 'completed';
    record.status.stage = `${record.status.extractedCount.toLocaleString('pt-BR')} links #EXTINF extraídos.`;
    record.status.finishedAt = new Date().toISOString();
    return { ...record.status };
  }

  // Launch background concurrent worker pool
  void (async () => {
    const MAX_DEPTH = 5;
    const MAX_PLAYLISTS = 25000;
    const CONCURRENCY = 35;

    const runWorker = async () => {
      while (!record.aborted) {
        const task = queue.shift();
        if (!task) break;

        try {
          const fetched = await fetchSubPlaylistText(task.url);
          if (record.aborted) break;

          const parsed = parseM3UDetailed(fetched.text, {
            baseUrl: fetched.finalUrl,
            inheritedGroup: task.inheritedGroup,
            deduplicate: false,
          });

          for (const item of parsed.items) {
            appendEntry(item);
          }

          if (task.depth < MAX_DEPTH && record.visitedUrls.size < MAX_PLAYLISTS) {
            for (const sub of parsed.subPlaylists) {
              if (record.visitedUrls.size >= MAX_PLAYLISTS) break;
              if (!record.visitedUrls.has(sub.url)) {
                record.visitedUrls.add(sub.url);
                queue.push({
                  url: sub.url,
                  depth: task.depth + 1,
                  inheritedGroup: sub.groupHint || sub.title || task.inheritedGroup,
                });
                record.status.discoveredPlaylists += 1;
              }
            }
          }
        } catch {
          record.status.failedPlaylists += 1;
        } finally {
          record.status.processedPlaylists += 1;
          record.status.stage = `Extraindo sub-listas (${record.status.processedPlaylists.toLocaleString('pt-BR')} / ${record.status.discoveredPlaylists.toLocaleString('pt-BR')})...`;
        }
      }
    };

    try {
      // Initial workers might exit early if queue temporarily empties before a sub-index returns,
      // so loop rounds until queue is empty or aborted.
      while (!record.aborted && queue.length > 0) {
        const workerCount = Math.min(CONCURRENCY, queue.length);
        await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
      }

      await new Promise<void>((resolve) => writeStream.end(resolve));
      record.status.status = record.aborted ? 'cancelled' : 'completed';
      record.status.stage = record.aborted
        ? `Extração pausada com ${record.status.extractedCount.toLocaleString('pt-BR')} links #EXTINF.`
        : `Concluído: ${record.status.extractedCount.toLocaleString('pt-BR')} links #EXTINF extraídos.`;
      record.status.finishedAt = new Date().toISOString();
    } catch (err: unknown) {
      await new Promise<void>((resolve) => writeStream.end(resolve));
      record.status.status = 'error';
      record.status.error = err instanceof Error ? err.message : 'Erro durante extração.';
      record.status.finishedAt = new Date().toISOString();
    }
  })();

  return { ...record.status };
}

export function getExtractionJob(jobId: string): ExtractionJobRecord | null {
  return extractionJobs.get(jobId) || null;
}

export function stopExtractionJob(jobId: string): ExtractionJobStatus | null {
  const rec = extractionJobs.get(jobId);
  if (!rec) return null;
  rec.aborted = true;
  if (rec.status.status === 'running') {
    rec.status.status = 'cancelled';
    rec.status.stage = `Extração interrompida pelo usuário (${rec.status.extractedCount.toLocaleString('pt-BR')} links #EXTINF mantidos).`;
    rec.status.finishedAt = new Date().toISOString();
  }
  return { ...rec.status };
}

export function queryExtractionItems(
  jobId: string,
  params: { page?: number; pageSize?: number; q?: string; type?: 'ALL' | ContentType },
): {
  items: ParsedM3UEntry[];
  total: number;
  page: number;
  totalPages: number;
} | null {
  const rec = extractionJobs.get(jobId);
  if (!rec) return null;

  const pageSize = Math.min(Math.max(1, params.pageSize ?? 100), 200);
  const q = (params.q || '').trim().toLowerCase();
  const type = params.type && params.type !== 'ALL' ? params.type : null;

  let filtered: ParsedM3UEntry[];
  if (!q && !type) {
    filtered = rec.items;
  } else {
    filtered = rec.items.filter((item) => {
      if (type && item.type !== type) return false;
      if (q) {
        return (
          item.title.toLowerCase().includes(q) ||
          item.group_id.toLowerCase().includes(q) ||
          item.m3u_url.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(1, params.page ?? 1), totalPages);
  const start = (page - 1) * pageSize;
  const items = filtered.slice(start, start + pageSize);

  return { items, total, page, totalPages };
}
