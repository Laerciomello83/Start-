import type {
  BotConfig,
  ContentItem,
  ContentType,
  TelegramBotReply,
  TelegramInlineButton,
} from '../types/catalog';

function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

const TYPE_LABELS: Record<ContentType, string> = {
  MOVIE: 'Filme',
  SERIES: 'Série',
  DORAMA: 'Dorama',
  CHANNEL: 'Canal ao Vivo',
};

const TYPE_ICONS: Record<ContentType, string> = {
  MOVIE: '🎬',
  SERIES: '📺',
  DORAMA: '🌸',
  CHANNEL: '📡',
};

function formatResultLine(item: ContentItem, index: number): string {
  const icon = TYPE_ICONS[item.type] || '🎬';
  const label = TYPE_LABELS[item.type] || item.type;
  const epTag =
    item.season && item.episode
      ? ` (T${String(item.season).padStart(2, '0')}E${String(item.episode).padStart(2, '0')})`
      : '';
  return `${index + 1}. ${icon} *${escapeMarkdown(item.title)}*${epTag}\n   Categoria: ${label} · Grupo: ${escapeMarkdown(item.group_id)}\n   Link: ${item.m3u_url}`;
}

function escapeMarkdown(text: string): string {
  return text.replace(/([_*`\[])/g, '\\$1');
}

function isTelegramButtonSafeUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return host !== 'localhost' && host !== '127.0.0.1' && !host.startsWith('192.168.');
  } catch {
    return false;
  }
}

function buildItemDetailsReply(
  found: ContentItem,
  defaultKeyboard: TelegramInlineButton[][],
): TelegramBotReply {
  const epLine =
    found.season && found.episode
      ? `Temporada ${String(found.season).padStart(2, '0')} · Capítulo ${String(found.episode).padStart(2, '0')}\n`
      : '';
  const buttons: TelegramInlineButton[][] = [
    ...(isTelegramButtonSafeUrl(found.m3u_url)
      ? [[{ text: '▶️ Assistir Vídeo', url: found.m3u_url }]]
      : []),
    ...defaultKeyboard,
  ];
  return {
    text:
      `${TYPE_ICONS[found.type]} *${escapeMarkdown(found.title)}*\n` +
      `Tipo: ${TYPE_LABELS[found.type]} · Gênero: ${escapeMarkdown(found.group_id)}\n` +
      epLine +
      (found.description ? `${escapeMarkdown(found.description)}\n` : '') +
      `Link do Vídeo:\n${found.m3u_url}`,
    matchedItems: [found],
    accessedItem: found,
    buttons,
  };
}

export function searchCatalog(
  catalog: ContentItem[],
  queryText: string,
  limitCount = 6,
): ContentItem[] {
  const q = normalizeSearch(queryText);
  if (!q) return [];

  const exactOrStarts: ContentItem[] = [];
  const partialMatches: ContentItem[] = [];

  for (const item of catalog) {
    const normTitle = normalizeSearch(item.title);
    const normGroup = normalizeSearch(item.group_id);
    if (normTitle === q || normTitle.startsWith(q)) {
      exactOrStarts.push(item);
    } else if (normTitle.includes(q) || normGroup.includes(q)) {
      partialMatches.push(item);
    }
  }

  return [...exactOrStarts, ...partialMatches].slice(0, limitCount);
}

export function processTelegramUpdate(params: {
  text?: string;
  callbackData?: string;
  config: BotConfig;
  catalog: ContentItem[];
  enforceActiveFlag?: boolean;
}): TelegramBotReply {
  const { text, callbackData, config, catalog, enforceActiveFlag = false } = params;

  if (enforceActiveFlag && !config.is_active) {
    return {
      text: 'O catálogo está temporariamente em manutenção. Tente novamente em alguns instantes.',
    };
  }

  const rawInput = (callbackData || text || '').trim();
  if (!rawInput) {
    return {
      text: 'Envie o nome de um filme, série, dorama ou canal para buscar no catálogo, ou use /help.',
    };
  }

  const defaultKeyboard: TelegramInlineButton[][] = [
    [
      { text: '🎬 Filmes', callback_data: 'cat:MOVIE' },
      { text: '📺 Séries', callback_data: 'cat:SERIES' },
    ],
    [
      { text: '🌸 Doramas', callback_data: 'cat:DORAMA' },
      { text: '📡 Canais', callback_data: 'cat:CHANNEL' },
    ],
    [
      { text: '❓ Ajuda', callback_data: 'cmd:help' },
      ...(config.support_link
        ? [{ text: '💬 Suporte', url: config.support_link }]
        : []),
    ],
  ];

  const deepLinkMatch = rawInput.match(/^\/start\s+item_([a-zA-Z0-9_-]+)$/i);
  if (deepLinkMatch) {
    const targetId = deepLinkMatch[1];
    const found = catalog.find((c) => c.id === targetId);
    if (!found) {
      return {
        text: 'Conteúdo não encontrado ou removido do catálogo.',
        buttons: defaultKeyboard,
      };
    }
    return buildItemDetailsReply(found, defaultKeyboard);
  }

  if (rawInput === '/start' || rawInput === 'cmd:start') {
    const counts = {
      MOVIE: catalog.filter((c) => c.type === 'MOVIE').length,
      SERIES: catalog.filter((c) => c.type === 'SERIES').length,
      DORAMA: catalog.filter((c) => c.type === 'DORAMA').length,
      CHANNEL: catalog.filter((c) => c.type === 'CHANNEL').length,
    };
    const botNameHeader = config.bot_name?.trim()
      ? `*${escapeMarkdown(config.bot_name.trim())}*\n\n`
      : '';
    const welcome =
      config.welcome_message?.trim() ||
      'Bem-vindo ao nosso catálogo! Digite o nome de um filme, série, dorama ou canal para buscar.';
    const summary = `\n\nAcervo atual: ${catalog.length} títulos (${counts.MOVIE} filmes · ${counts.SERIES} séries · ${counts.DORAMA} doramas · ${counts.CHANNEL} canais).`;
    const supportLine = config.support_link
      ? `\nSuporte oficial: ${config.support_link}`
      : '';

    return {
      text: `${botNameHeader}${welcome}${summary}${supportLine}`,
      buttons: defaultKeyboard,
    };
  }

  if (rawInput === '/help' || rawInput === 'cmd:help') {
    const supportLine = config.support_link
      ? `\n• Suporte: ${config.support_link}`
      : '';
    const epgLine =
      config.dns_primary || config.epg_url
        ? '\n• /epg — Consultar fontes DNS e guia EPG'
        : '';
    return {
      text:
        'Comandos disponíveis:\n' +
        '• /start — Boas-vindas e resumo do catálogo\n' +
        '• /search [nome] — Buscar conteúdo pelo título\n' +
        '• /filmes, /series, /doramas, /canais — Listar por categoria' +
        epgLine +
        '\n• Ou digite diretamente qualquer nome para pesquisar.' +
        supportLine,
      buttons: defaultKeyboard,
    };
  }

  if (rawInput === '/epg' || rawInput === '/dns') {
    const lines: string[] = [];
    if (config.dns_primary?.trim()) lines.push(`• DNS Primário: ${config.dns_primary.trim()}`);
    if (config.dns_secondary?.trim()) lines.push(`• DNS Secundário: ${config.dns_secondary.trim()}`);
    if (config.epg_url?.trim()) lines.push(`• EPG URL: ${config.epg_url.trim()}`);
    if (config.api_source?.trim()) lines.push(`• API Source: ${config.api_source.trim()}`);
    return {
      text:
        lines.length > 0
          ? `📡 *Fontes e Guia EPG*\n\n${lines.join('\n')}`
          : 'Nenhuma fonte DNS ou EPG configurada no momento.',
      buttons: defaultKeyboard,
    };
  }

  // Category filter commands or callback queries
  const categoryMap: Record<string, ContentType> = {
    '/filmes': 'MOVIE',
    '/movies': 'MOVIE',
    'cat:MOVIE': 'MOVIE',
    '/series': 'SERIES',
    'cat:SERIES': 'SERIES',
    '/doramas': 'DORAMA',
    'cat:DORAMA': 'DORAMA',
    '/canais': 'CHANNEL',
    '/channels': 'CHANNEL',
    'cat:CHANNEL': 'CHANNEL',
  };

  const lowerCmd = rawInput.toLowerCase();
  const matchedCategory = categoryMap[rawInput] || categoryMap[lowerCmd];
  if (matchedCategory) {
    const items = catalog.filter((item) => item.type === matchedCategory).slice(0, 6);
    if (items.length === 0) {
      return {
        text: `Nenhum título cadastrado na categoria ${TYPE_LABELS[matchedCategory]} no momento.`,
        buttons: defaultKeyboard,
      };
    }
    const header = `${TYPE_ICONS[matchedCategory]} *${TYPE_LABELS[matchedCategory]}s no Catálogo* (mostrando ${items.length}):\n\n`;
    const body = items.map((item, idx) => formatResultLine(item, idx)).join('\n\n');
    return {
      text: `${header}${body}`,
      matchedItems: items,
      buttons: defaultKeyboard,
    };
  }

  if (rawInput.startsWith('item:')) {
    const id = rawInput.slice('item:'.length);
    const found = catalog.find((c) => c.id === id);
    if (!found) {
      return {
        text: 'Conteúdo não encontrado ou removido do catálogo.',
        buttons: defaultKeyboard,
      };
    }
    return buildItemDetailsReply(found, defaultKeyboard);
  }

  // Extract search query from /search or /buscar or plain text
  let queryTerm = rawInput;
  if (/^\/(search|buscar)\b/i.test(rawInput)) {
    queryTerm = rawInput.replace(/^\/(search|buscar)\s*/i, '').trim();
    if (!queryTerm) {
      return {
        text: 'Informe o nome após o comando. Exemplo: /search Interestelar',
      };
    }
  } else if (rawInput.startsWith('/')) {
    return {
      text: 'Comando não reconhecido. Use /help para ver os comandos disponíveis ou digite o nome de um título.',
      buttons: defaultKeyboard,
    };
  }

  const results = searchCatalog(catalog, queryTerm, 6);

  if (results.length === 0) {
    return {
      text: `Nenhum conteúdo encontrado para "${queryTerm}". Tente outro título ou escolha uma categoria abaixo.`,
      searchLog: {
        query: queryTerm,
        results_count: 0,
      },
      matchedItems: [],
      buttons: defaultKeyboard,
    };
  }

  const header = `Resultados para "${queryTerm}" (${results.length} encontrado${results.length > 1 ? 's' : ''}):\n\n`;
  const body = results.map((item, idx) => formatResultLine(item, idx)).join('\n\n');

  const resultButtons: TelegramInlineButton[][] = results.slice(0, 4).map((item) => [
    {
      text: `${TYPE_ICONS[item.type]} ${item.title.slice(0, 32)}`,
      callback_data: `item:${item.id}`,
    },
  ]);

  return {
    text: `${header}${body}`,
    searchLog: {
      query: queryTerm,
      results_count: results.length,
    },
    matchedItems: results,
    buttons: resultButtons,
  };
}
