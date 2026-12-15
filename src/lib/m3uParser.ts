import type { ContentType, ParsedM3UEntry } from '../types/catalog';
import { isSafeHttpUrl, isSafeStreamUrl, VALIDATION_LIMITS } from './validation';

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function normalizeM3uUrl(rawUrl: string): string {
  const compact = rawUrl.replace(/\s+/g, '').trim();
  if (!compact) return '';
  if (!/^https?:\/\//i.test(compact)) {
    return `http://${compact}`;
  }
  return compact;
}

export function isLikelyM3UUrl(rawText: string): string | null {
  if (!rawText || typeof rawText !== 'string') return null;
  if (/#extinf\b/i.test(rawText) || /#extm3u\b/i.test(rawText)) {
    return null;
  }
  const compact = rawText.replace(/\s+/g, '').trim();
  if (!compact || compact.length > 2048) return null;
  if (/^https?:\/\/[a-z0-9.-]+/i.test(compact)) {
    return compact;
  }
  if (/^[a-z0-9.-]+\.[a-z]{2,}(?::\d+)?\/.*(?:get\.php|\.m3u8?|username=|type=m3u)/i.test(compact)) {
    return `http://${compact}`;
  }
  return null;
}

export function detectContentType(
  groupTitle?: string,
  title?: string,
  streamUrl?: string,
): ContentType {
  const g = normalizeText(groupTitle || '');
  const t = normalizeText(title || '');
  const u = normalizeText(streamUrl || '');

  if (
    g.includes('dorama') ||
    g.includes('k-drama') ||
    g.includes('kdrama') ||
    g.includes('korea') ||
    g.includes('coreia') ||
    g.includes('asiatic') ||
    t.includes('dorama') ||
    t.includes('k-drama')
  ) {
    return 'DORAMA';
  }

  if (
    g.includes('serie') ||
    g.includes('novela') ||
    g.includes('anime') ||
    u.includes('/series/') ||
    /s\d{1,2}\s*e\d{1,3}/i.test(t) ||
    /\b\d{1,2}x\d{1,3}\b/i.test(t) ||
    /temporada\s*\d+/i.test(t)
  ) {
    return 'SERIES';
  }

  if (
    g.includes('tv') ||
    g.includes('live') ||
    g.includes('canal') ||
    g.includes('canais') ||
    g.includes('ao vivo') ||
    g.includes('aberta') ||
    g.includes('esporte') ||
    g.includes('noticia') ||
    g.includes('24h') ||
    g.includes('radio') ||
    u.includes('/live/')
  ) {
    return 'CHANNEL';
  }

  if (
    g.includes('movie') ||
    g.includes('filme') ||
    g.includes('cinema') ||
    g.includes('vod') ||
    g.includes('lancamento') ||
    u.includes('/movie/')
  ) {
    return 'MOVIE';
  }

  if (u.endsWith('.m3u8') && !u.includes('/movie/') && !u.includes('/series/')) {
    return 'CHANNEL';
  }

  return 'MOVIE';
}

export function extractSeasonEpisode(title: string): {
  season: number | null;
  episode: number | null;
} {
  const sxe = title.match(/\bS(\d{1,2})\s*[-_.]?\s*E(\d{1,3})\b/i);
  if (sxe) {
    return {
      season: Number.parseInt(sxe[1], 10),
      episode: Number.parseInt(sxe[2], 10),
    };
  }

  const xPattern = title.match(/\b(\d{1,2})x(\d{1,3})\b/i);
  if (xPattern) {
    return {
      season: Number.parseInt(xPattern[1], 10),
      episode: Number.parseInt(xPattern[2], 10),
    };
  }

  const ptPattern = title.match(/\bT(?:emp(?:orada)?)?\s*(\d{1,2})\s*[-–|]?\s*Ep(?:is[oó]dio)?\.?\s*(\d{1,3})\b/i);
  if (ptPattern) {
    return {
      season: Number.parseInt(ptPattern[1], 10),
      episode: Number.parseInt(ptPattern[2], 10),
    };
  }

  return { season: null, episode: null };
}

function extractExtInfAttr(line: string, attrName: string): string | undefined {
  const escaped = attrName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const doubleQuoted = new RegExp(`${escaped}="([^"]*)"`, 'i').exec(line);
  if (doubleQuoted) return doubleQuoted[1].trim();
  const singleQuoted = new RegExp(`${escaped}='([^']*)'`, 'i').exec(line);
  if (singleQuoted) return singleQuoted[1].trim();
  return undefined;
}

function extractExtInfTitle(line: string): string {
  // Find the last comma outside of quoted attribute values
  let inQuotes = false;
  let quoteChar = '';
  let lastCommaOutsideQuotes = -1;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === quoteChar) {
        inQuotes = false;
        quoteChar = '';
      }
    } else {
      if (ch === '"' || ch === "'") {
        inQuotes = true;
        quoteChar = ch;
      } else if (ch === ',') {
        lastCommaOutsideQuotes = i;
      }
    }
  }

  if (lastCommaOutsideQuotes === -1) return '';
  return line.slice(lastCommaOutsideQuotes + 1).trim();
}

export interface SubPlaylistRef {
  title: string;
  url: string;
  groupHint?: string;
  coverUrl?: string;
}

export interface ParseM3UDetailedOptions {
  baseUrl?: string;
  inheritedGroup?: string;
  deduplicate?: boolean;
}

export interface ParseM3UDetailedResult {
  items: ParsedM3UEntry[];
  subPlaylists: SubPlaylistRef[];
}

function isNestedPlaylistEntry(extInfLine: string, streamUrl: string): boolean {
  const entryType = extractExtInfAttr(extInfLine, 'type')?.toLowerCase();
  if (entryType === 'playlist') return true;
  // SSIPTV index / playlist / episode list endpoints without media extensions
  if (
    /\/(?:ssiptv|playlist|episodes)\//i.test(streamUrl) &&
    !/\.(?:mp4|m4v|mkv|avi|ts|m3u8?|webm|mov|flv)(?:\?|$)/i.test(streamUrl)
  ) {
    return true;
  }
  return false;
}

function resolvePlaylistUrl(candidateUrl: string, baseUrl?: string): string {
  if (/^https?:\/\//i.test(candidateUrl)) return candidateUrl;
  if (!baseUrl) return candidateUrl;
  try {
    return new URL(candidateUrl, baseUrl).toString();
  } catch {
    return candidateUrl;
  }
}

function resolveGroupName(
  rawGroup: string | undefined,
  inheritedGroup: string | undefined,
  parentTitle: string | undefined,
): string {
  const cleanedRaw = (rawGroup || '').trim();
  const cleanedParent = (parentTitle || '').trim();
  const cleanedInherited = (inheritedGroup || '').trim();

  if (!cleanedRaw || cleanedRaw.toLowerCase() === 'geral') {
    return cleanedInherited || cleanedParent || 'Geral';
  }
  // SSIPTV series episode lists use group-title="S01" — combine with parent series name for clear filtering
  if (/^S\d{1,2}$/i.test(cleanedRaw) && cleanedInherited) {
    return `${cleanedInherited} · ${cleanedRaw.toUpperCase()}`.slice(0, VALIDATION_LIMITS.GROUP_MAX);
  }
  return cleanedRaw.slice(0, VALIDATION_LIMITS.GROUP_MAX);
}

export function parseM3UDetailed(
  rawText: string,
  options: ParseM3UDetailedOptions = {},
): ParseM3UDetailedResult {
  if (!rawText || typeof rawText !== 'string') {
    return { items: [], subPlaylists: [] };
  }

  // Strip UTF-8 BOM and split malformed '#EXTM3U"#EXTINF:-1 ...' headers onto a new line
  const cleanText = rawText
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/^(\s*#EXTM3U[^\n]*?)(?=#EXTINF[:\s])/gim, '$1\n');

  const lines = cleanText.split('\n');
  const results: ParsedM3UEntry[] = [];
  const subPlaylists: SubPlaylistRef[] = [];
  let currentExtGrp: string | undefined;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    const upperLine = line.toUpperCase();
    if (upperLine.startsWith('#EXTGRP:')) {
      currentExtGrp = line.slice('#EXTGRP:'.length).trim() || undefined;
      continue;
    }

    if (upperLine.startsWith('#EXTINF:') || upperLine.startsWith('#EXTINF ')) {
      const explicitGroup = extractExtInfAttr(line, 'group-title') || currentExtGrp;
      let coverRaw =
        extractExtInfAttr(line, 'tvg-logo') ||
        extractExtInfAttr(line, 'logo');
      const rawTitle =
        extractExtInfTitle(line) ||
        extractExtInfAttr(line, 'tvg-name') ||
        '';

      // Look ahead for the next non-empty, non-comment URL line (capturing #EXTGRP / #EXTBG)
      let streamUrl = '';
      let lookaheadGroup = explicitGroup;
      for (let j = i + 1; j < lines.length; j++) {
        const candidate = lines[j].trim();
        if (!candidate) continue;
        const upperCandidate = candidate.toUpperCase();
        if (upperCandidate.startsWith('#EXTGRP:')) {
          lookaheadGroup = candidate.slice('#EXTGRP:'.length).trim() || lookaheadGroup;
          continue;
        }
        if (upperCandidate.startsWith('#EXTBG:')) {
          const bg = candidate.slice('#EXTBG:'.length).trim();
          if (bg && !coverRaw) coverRaw = bg;
          continue;
        }
        if (upperCandidate.startsWith('#EXTINF:') || upperCandidate.startsWith('#EXTINF ')) {
          // Malformed entry without URL; stop lookahead
          break;
        }
        if (candidate.startsWith('#')) {
          continue;
        }
        streamUrl = resolvePlaylistUrl(candidate, options.baseUrl);
        i = j;
        break;
      }

      const cleanTitle = rawTitle.slice(0, VALIDATION_LIMITS.TITLE_MAX).trim();
      if (!cleanTitle || !streamUrl || !isSafeStreamUrl(streamUrl)) {
        continue;
      }

      const coverUrl =
        coverRaw && isSafeHttpUrl(coverRaw) && coverRaw.length <= VALIDATION_LIMITS.COVER_MAX
          ? coverRaw
          : undefined;

      if (isNestedPlaylistEntry(line, streamUrl)) {
        subPlaylists.push({
          title: cleanTitle,
          url: streamUrl,
          groupHint: explicitGroup || cleanTitle,
          ...(coverUrl ? { coverUrl } : {}),
        });
        continue;
      }

      const cleanGroup = resolveGroupName(lookaheadGroup, options.inheritedGroup, undefined);
      const type = detectContentType(cleanGroup, cleanTitle, streamUrl);
      const { season, episode } =
        type === 'SERIES' || type === 'DORAMA'
          ? extractSeasonEpisode(cleanTitle)
          : { season: null, episode: null };

      results.push({
        title: cleanTitle,
        type,
        group_id: cleanGroup,
        m3u_url: streamUrl,
        ...(coverUrl ? { cover_url: coverUrl } : {}),
        ...(season !== null ? { season } : {}),
        ...(episode !== null ? { episode } : {}),
      });
    }
  }

  return {
    items: options.deduplicate === false ? results : deduplicateParsedItems(results),
    subPlaylists,
  };
}

export function parseM3U(rawText: string): ParsedM3UEntry[] {
  return parseM3UDetailed(rawText, { deduplicate: true }).items;
}

export function deduplicateParsedItems(items: ParsedM3UEntry[]): ParsedM3UEntry[] {
  const byNormalizedTitle = new Map<string, ParsedM3UEntry>();
  for (const item of items) {
    const key = item.title.trim().toLowerCase();
    if (!key) continue;
    byNormalizedTitle.set(key, item);
  }
  return Array.from(byNormalizedTitle.values());
}

