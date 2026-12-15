import fs from 'node:fs';
import path from 'node:path';
import type {
  ContentItem,
  ContentType,
  ExtractionCountsByType,
  ParsedM3UEntry,
  ServerCatalogSummary,
} from '../types/catalog.ts';

const CATALOG_DIR = path.resolve(process.env.SERVER_CATALOG_DIR || '/tmp/streambot_catalog');
fs.mkdirSync(CATALOG_DIR, { recursive: true });

interface ServerCatalogEntry {
  items: ContentItem[];
  groups: string[];
  summary: ServerCatalogSummary;
}

const serverCatalogs = new Map<string, ServerCatalogEntry>();

function sanitizeScope(scope: string): string {
  return scope.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128) || 'demo';
}

function getCatalogFilePath(scope: string): string {
  return path.join(CATALOG_DIR, `${sanitizeScope(scope)}.ndjson`);
}

function computeMeta(items: ContentItem[]): {
  groups: string[];
  summary: ServerCatalogSummary;
} {
  const countsByType: ExtractionCountsByType = { MOVIE: 0, SERIES: 0, DORAMA: 0, CHANNEL: 0 };
  const groupSet = new Set<string>();
  for (const item of items) {
    countsByType[item.type] += 1;
    if (item.group_id) groupSet.add(item.group_id);
  }
  const groups = Array.from(groupSet).sort((a, b) => a.localeCompare(b));
  return {
    groups,
    summary: {
      total: items.length,
      groupsCount: groups.length,
      countsByType,
      updatedAt: new Date().toISOString(),
    },
  };
}

async function persistCatalogToDisk(scope: string, items: ContentItem[]): Promise<void> {
  const filePath = getCatalogFilePath(scope);
  if (items.length === 0) {
    await fs.promises.unlink(filePath).catch(() => {});
    return;
  }
  const stream = fs.createWriteStream(filePath, { encoding: 'utf8' });
  for (const item of items) {
    const ok = stream.write(`${JSON.stringify(item)}\n`);
    if (!ok) {
      await new Promise<void>((resolve) => stream.once('drain', resolve));
    }
  }
  await new Promise<void>((resolve, reject) => {
    stream.on('error', reject);
    stream.end(resolve);
  });
}

function loadCatalogFromDiskSync(scope: string): ServerCatalogEntry | null {
  const filePath = getCatalogFilePath(scope);
  if (!fs.existsSync(filePath)) return null;
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const items: ContentItem[] = [];
    for (const line of raw.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      items.push(JSON.parse(trimmed) as ContentItem);
    }
    const { groups, summary } = computeMeta(items);
    const entry = { items, groups, summary };
    serverCatalogs.set(scope, entry);
    return entry;
  } catch {
    return null;
  }
}

function getOrLoadEntry(scope: string): ServerCatalogEntry | null {
  return serverCatalogs.get(scope) ?? loadCatalogFromDiskSync(scope);
}

export async function setServerCatalogFromEntries(
  scope: string,
  entries: ParsedM3UEntry[],
  mode: 'replace' | 'merge' = 'merge',
): Promise<ServerCatalogEntry> {
  const nowIso = new Date().toISOString();
  const existing = mode === 'merge' ? getOrLoadEntry(scope)?.items || [] : [];
  const byKey = new Map<string, ContentItem>();

  for (const item of existing) {
    byKey.set(`${item.title.trim().toLowerCase()}|${item.m3u_url}`, item);
  }

  const baseTs = Date.now().toString(36);
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const key = `${e.title.trim().toLowerCase()}|${e.m3u_url}`;
    const prev = byKey.get(key);
    if (prev) {
      byKey.set(key, {
        ...prev,
        ...e,
        updated_at: nowIso,
      });
    } else {
      byKey.set(key, {
        id: `srv-${baseTs}-${i}`,
        ownerId: scope,
        title: e.title,
        type: e.type,
        group_id: e.group_id,
        m3u_url: e.m3u_url,
        ...(e.cover_url ? { cover_url: e.cover_url } : {}),
        ...(e.season !== undefined ? { season: e.season } : {}),
        ...(e.episode !== undefined ? { episode: e.episode } : {}),
        created_at: nowIso,
        updated_at: nowIso,
      });
    }
  }

  const items = Array.from(byKey.values());
  const { groups, summary } = computeMeta(items);
  const entry: ServerCatalogEntry = { items, groups, summary };
  serverCatalogs.set(scope, entry);
  await persistCatalogToDisk(scope, items);
  return entry;
}

export function getServerCatalogItems(scope: string): ContentItem[] {
  return getOrLoadEntry(scope)?.items || [];
}

export function getServerCatalogSummary(scope: string): ServerCatalogSummary | null {
  return getOrLoadEntry(scope)?.summary || null;
}

export function queryServerCatalog(
  scope: string,
  params: {
    page?: number;
    pageSize?: number;
    q?: string;
    type?: 'ALL' | ContentType;
    group?: string;
  },
): {
  summary: ServerCatalogSummary;
  groups: string[];
  items: ContentItem[];
  total: number;
  page: number;
  totalPages: number;
} {
  const entry = getOrLoadEntry(scope);
  if (!entry) {
    return {
      summary: {
        total: 0,
        groupsCount: 0,
        countsByType: { MOVIE: 0, SERIES: 0, DORAMA: 0, CHANNEL: 0 },
        updatedAt: new Date().toISOString(),
      },
      groups: [],
      items: [],
      total: 0,
      page: 1,
      totalPages: 1,
    };
  }

  const pageSize = Math.min(Math.max(1, params.pageSize ?? 100), 200);
  const q = (params.q || '').trim().toLowerCase();
  const type = params.type && params.type !== 'ALL' ? params.type : null;
  const group = params.group && params.group !== 'ALL' ? params.group : null;

  let filtered: ContentItem[];
  if (!q && !type && !group) {
    filtered = entry.items;
  } else {
    filtered = entry.items.filter((item) => {
      if (type && item.type !== type) return false;
      if (group && item.group_id !== group) return false;
      if (q) {
        return (
          item.title.toLowerCase().includes(q) ||
          item.group_id.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(1, params.page ?? 1), totalPages);
  const start = (page - 1) * pageSize;

  return {
    summary: entry.summary,
    groups: entry.groups,
    items: filtered.slice(start, start + pageSize),
    total,
    page,
    totalPages,
  };
}

export async function deleteServerCatalogItem(scope: string, id: string): Promise<ServerCatalogSummary> {
  const entry = getOrLoadEntry(scope);
  if (!entry) {
    return {
      total: 0,
      groupsCount: 0,
      countsByType: { MOVIE: 0, SERIES: 0, DORAMA: 0, CHANNEL: 0 },
      updatedAt: new Date().toISOString(),
    };
  }
  const items = entry.items.filter((c) => c.id !== id);
  const { groups, summary } = computeMeta(items);
  serverCatalogs.set(scope, { items, groups, summary });
  await persistCatalogToDisk(scope, items);
  return summary;
}

export async function clearServerCatalog(scope: string): Promise<void> {
  serverCatalogs.delete(scope);
  await persistCatalogToDisk(scope, []);
}
