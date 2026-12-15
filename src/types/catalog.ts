export type ContentType = 'MOVIE' | 'SERIES' | 'DORAMA' | 'CHANNEL';

export interface ContentItem {
  id: string;
  ownerId: string;
  title: string;
  type: ContentType;
  group_id: string;
  m3u_url: string;
  cover_url?: string;
  description?: string;
  season?: number | null;
  episode?: number | null;
  created_at: string;
  updated_at: string;
}

export interface ParsedM3UEntry {
  title: string;
  type: ContentType;
  group_id: string;
  m3u_url: string;
  cover_url?: string;
  season?: number | null;
  episode?: number | null;
}

export interface BotConfig {
  id: string;
  ownerId: string;
  bot_name?: string;
  bot_token: string;
  welcome_message: string;
  support_link: string;
  m3u_source_url?: string;
  m3u_username?: string;
  dns_primary?: string;
  dns_secondary?: string;
  epg_url?: string;
  api_source?: string;
  last_m3u_update: string | null;
  is_active: boolean;
  updated_at: string;
}

export interface SearchHistoryEntry {
  id: string;
  ownerId: string;
  user_id: string;
  username?: string;
  query: string;
  results_count: number;
  source: 'telegram' | 'simulator';
  timestamp: string;
}

export interface TelegramUserRecord {
  id: string;
  ownerId: string;
  telegram_id: string;
  username?: string;
  first_name?: string;
  is_active: boolean;
  last_active: string;
  created_at: string;
}

export interface ContentAccessRecord {
  id: string;
  ownerId: string;
  telegram_id: string;
  username?: string;
  content_id: string;
  content_title: string;
  accessed_at: string;
}

export interface ServerEnvStatus {
  hasBotToken: boolean;
  hasM3uConfig: boolean;
  botName: string;
  welcomeMessage: string;
  dnsPrimary: string;
  dnsSecondary: string;
  epgUrl: string;
  apiSource: string;
}

export interface TelegramInlineButton {
  text: string;
  callback_data?: string;
  url?: string;
}

export interface TelegramBotReply {
  text: string;
  buttons?: TelegramInlineButton[][];
  searchLog?: {
    query: string;
    results_count: number;
  };
  matchedItems?: ContentItem[];
  accessedItem?: ContentItem;
}

export interface SimulatorChatMessage {
  id: string;
  sender: 'user' | 'bot';
  text: string;
  timestamp: string;
  buttons?: TelegramInlineButton[][];
}

export type ExtractionSection = 'live' | 'movies' | 'series';

export interface ExtractionCountsByType {
  MOVIE: number;
  SERIES: number;
  DORAMA: number;
  CHANNEL: number;
}

export interface ExtractionJobStatus {
  jobId: string;
  sourceUrl: string;
  status: 'running' | 'completed' | 'cancelled' | 'error';
  stage: string;
  discoveredPlaylists: number;
  processedPlaylists: number;
  failedPlaylists: number;
  extractedCount: number;
  countsByType: ExtractionCountsByType;
  error?: string | null;
  startedAt: string;
  finishedAt?: string | null;
}

export interface ServerCatalogSummary {
  total: number;
  groupsCount: number;
  countsByType: ExtractionCountsByType;
  updatedAt: string;
}

