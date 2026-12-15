import type { ContentType } from '../types/catalog';

export const VALIDATION_LIMITS = {
  TITLE_MIN: 1,
  TITLE_MAX: 200,
  GROUP_MIN: 1,
  GROUP_MAX: 120,
  URL_MIN: 1,
  URL_MAX: 2048,
  COVER_MAX: 2048,
  DESC_MAX: 2000,
  SEASON_MAX: 999,
  EPISODE_MAX: 9999,
  BOT_NAME_MAX: 120,
  BOT_TOKEN_MAX: 200,
  WELCOME_MIN: 1,
  WELCOME_MAX: 2000,
  SUPPORT_LINK_MAX: 500,
  M3U_USERNAME_MAX: 120,
  DNS_MAX: 253,
  QUERY_MIN: 1,
  QUERY_MAX: 300,
  USERNAME_MAX: 120,
  USER_ID_MAX: 128,
} as const;

export const ALLOWED_CONTENT_TYPES: readonly ContentType[] = [
  'MOVIE',
  'SERIES',
  'DORAMA',
  'CHANNEL',
];

export const VALID_ID_REGEX = /^[a-zA-Z0-9_-]+$/;

export function isSafeHttpUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isSafeStreamUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > VALIDATION_LIMITS.URL_MAX) return false;
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === 'http:' ||
      parsed.protocol === 'https:' ||
      parsed.protocol === 'rtmp:' ||
      parsed.protocol === 'rtsp:'
    );
  } catch {
    return false;
  }
}

export function validateContentInput(input: {
  title: string;
  type: ContentType;
  group_id: string;
  m3u_url: string;
  cover_url?: string;
  description?: string;
  season?: number | null;
  episode?: number | null;
}): string | null {
  const title = input.title.trim();
  if (title.length < VALIDATION_LIMITS.TITLE_MIN || title.length > VALIDATION_LIMITS.TITLE_MAX) {
    return `O título deve ter entre 1 e ${VALIDATION_LIMITS.TITLE_MAX} caracteres.`;
  }
  if (!ALLOWED_CONTENT_TYPES.includes(input.type)) {
    return 'Tipo de conteúdo inválido.';
  }
  const groupId = input.group_id.trim();
  if (groupId.length < VALIDATION_LIMITS.GROUP_MIN || groupId.length > VALIDATION_LIMITS.GROUP_MAX) {
    return `O grupo deve ter entre 1 e ${VALIDATION_LIMITS.GROUP_MAX} caracteres.`;
  }
  if (!isSafeStreamUrl(input.m3u_url)) {
    return 'Informe uma URL de stream válida (http://, https://, rtmp:// ou rtsp://).';
  }
  if (input.cover_url && input.cover_url.trim().length > 0) {
    if (!isSafeHttpUrl(input.cover_url) || input.cover_url.trim().length > VALIDATION_LIMITS.COVER_MAX) {
      return 'A URL da capa deve ser um link http:// ou https:// válido.';
    }
  }
  if (input.description && input.description.length > VALIDATION_LIMITS.DESC_MAX) {
    return `A descrição deve ter no máximo ${VALIDATION_LIMITS.DESC_MAX} caracteres.`;
  }
  if (input.season !== undefined && input.season !== null) {
    if (!Number.isInteger(input.season) || input.season < 0 || input.season > VALIDATION_LIMITS.SEASON_MAX) {
      return `Temporada deve ser um número inteiro entre 0 e ${VALIDATION_LIMITS.SEASON_MAX}.`;
    }
  }
  if (input.episode !== undefined && input.episode !== null) {
    if (!Number.isInteger(input.episode) || input.episode < 0 || input.episode > VALIDATION_LIMITS.EPISODE_MAX) {
      return `Episódio deve ser um número inteiro entre 0 e ${VALIDATION_LIMITS.EPISODE_MAX}.`;
    }
  }
  return null;
}

export function validateBotConfigInput(input: {
  bot_name?: string;
  bot_token: string;
  welcome_message: string;
  support_link: string;
  m3u_source_url?: string;
  dns_primary?: string;
  dns_secondary?: string;
  epg_url?: string;
  api_source?: string;
}): string | null {
  if (input.bot_name && input.bot_name.trim().length > VALIDATION_LIMITS.BOT_NAME_MAX) {
    return `O nome do bot deve ter no máximo ${VALIDATION_LIMITS.BOT_NAME_MAX} caracteres.`;
  }
  if (input.bot_token.trim().length > VALIDATION_LIMITS.BOT_TOKEN_MAX) {
    return `O token do bot deve ter no máximo ${VALIDATION_LIMITS.BOT_TOKEN_MAX} caracteres.`;
  }
  const welcome = input.welcome_message.trim();
  if (welcome.length < VALIDATION_LIMITS.WELCOME_MIN || welcome.length > VALIDATION_LIMITS.WELCOME_MAX) {
    return `A mensagem de boas-vindas deve ter entre 1 e ${VALIDATION_LIMITS.WELCOME_MAX} caracteres.`;
  }
  if (input.support_link.trim().length > 0) {
    if (!isSafeHttpUrl(input.support_link) || input.support_link.trim().length > VALIDATION_LIMITS.SUPPORT_LINK_MAX) {
      return 'O link de suporte deve ser uma URL válida (https://...).';
    }
  }
  if (input.m3u_source_url && input.m3u_source_url.trim().length > 0) {
    if (!isSafeHttpUrl(input.m3u_source_url) || input.m3u_source_url.trim().length > VALIDATION_LIMITS.URL_MAX) {
      return 'A URL da lista M3U deve ser um link http:// ou https:// válido.';
    }
  }
  if (input.dns_primary && input.dns_primary.trim().length > VALIDATION_LIMITS.DNS_MAX) {
    return `DNS Primário deve ter no máximo ${VALIDATION_LIMITS.DNS_MAX} caracteres.`;
  }
  if (input.dns_secondary && input.dns_secondary.trim().length > VALIDATION_LIMITS.DNS_MAX) {
    return `DNS Secundário deve ter no máximo ${VALIDATION_LIMITS.DNS_MAX} caracteres.`;
  }
  if (input.epg_url && input.epg_url.trim().length > 0) {
    if (!isSafeHttpUrl(input.epg_url) || input.epg_url.trim().length > VALIDATION_LIMITS.URL_MAX) {
      return 'A URL do EPG deve ser um link http:// ou https:// válido.';
    }
  }
  if (input.api_source && input.api_source.trim().length > 0) {
    if (!isSafeHttpUrl(input.api_source) || input.api_source.trim().length > VALIDATION_LIMITS.URL_MAX) {
      return 'A URL da API Source deve ser um link http:// ou https:// válido.';
    }
  }
  return null;
}

export function maskBotToken(token: string): string {
  const trimmed = token.trim();
  if (!trimmed) return '';
  const colonIdx = trimmed.indexOf(':');
  if (colonIdx > 0 && trimmed.length > colonIdx + 8) {
    return `${trimmed.slice(0, colonIdx + 4)}••••••••${trimmed.slice(-4)}`;
  }
  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 4)}••••••••${trimmed.slice(-4)}`;
}

export function sanitizeSlugId(raw: string): string {
  const normalized = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return normalized || `item-${Date.now()}`;
}
