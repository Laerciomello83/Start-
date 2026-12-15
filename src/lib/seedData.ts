import type {
  BotConfig,
  ContentAccessRecord,
  ContentItem,
  SearchHistoryEntry,
  TelegramUserRecord,
} from '../types/catalog';

const NOW_ISO = '2026-12-14T20:00:00.000Z';

export const SAMPLE_M3U_PLAYLIST = `#EXTM3U
#EXTINF:-1 tvg-id="matrix.1999" tvg-name="Matrix" group-title="Filmes Ficção & Ação",Matrix (1999) Dublado
https://streams.example.com/movies/matrix-1999.mp4
#EXTINF:-1 tvg-id="interestelar" tvg-name="Interestelar" group-title="Filmes Cinema 4K",Interestelar (2014) 4K
https://streams.example.com/movies/interestelar-4k.mp4
#EXTINF:-1 tvg-id="pousando.s01e01" tvg-name="Pousando no Amor" group-title="Doramas Legendados",Pousando no Amor S01E01
https://streams.example.com/doramas/pousando-no-amor-s01e01.mp4
#EXTINF:-1 tvg-id="alquimia.s01e02" tvg-name="Alquimia das Almas" group-title="Doramas K-Drama",Alquimia das Almas S01E02
https://streams.example.com/doramas/alquimia-s01e02.mp4
#EXTINF:-1 tvg-id="ruptura.s02e01" tvg-name="Ruptura" group-title="Séries Exclusivas",Ruptura S02E01
https://streams.example.com/series/ruptura-s02e01.mp4
#EXTINF:-1 tvg-id="globo.sp" tvg-name="TV Globo SP" group-title="Canais TV Ao Vivo",TV Globo SP HD
https://streams.example.com/live/globo-sp/index.m3u8`;

export const INITIAL_DEMO_CONTENTS: ContentItem[] = [
  {
    id: 'demo-movie-matrix',
    ownerId: 'demo',
    title: 'Matrix (1999) Dublado',
    type: 'MOVIE',
    group_id: 'Filmes Ficção & Ação',
    m3u_url: 'https://streams.example.com/movies/matrix-1999.mp4',
    description: 'Um programador descobre que a realidade é uma simulação digital controlada por máquinas.',
    season: null,
    episode: null,
    created_at: NOW_ISO,
    updated_at: NOW_ISO,
  },
  {
    id: 'demo-movie-interestelar',
    ownerId: 'demo',
    title: 'Interestelar (2014) 4K',
    type: 'MOVIE',
    group_id: 'Filmes Cinema 4K',
    m3u_url: 'https://streams.example.com/movies/interestelar-4k.mp4',
    description: 'Exploradores espaciais atravessam um buraco de minhoca em busca de um novo lar para a humanidade.',
    season: null,
    episode: null,
    created_at: NOW_ISO,
    updated_at: NOW_ISO,
  },
  {
    id: 'demo-dorama-pousando',
    ownerId: 'demo',
    title: 'Pousando no Amor S01E01',
    type: 'DORAMA',
    group_id: 'Doramas Legendados',
    m3u_url: 'https://streams.example.com/doramas/pousando-no-amor-s01e01.mp4',
    description: 'Uma herdeira sul-coreana sofre um acidente de parapente e conhece um oficial norte-coreano.',
    season: 1,
    episode: 1,
    created_at: NOW_ISO,
    updated_at: NOW_ISO,
  },
  {
    id: 'demo-dorama-vincenzo',
    ownerId: 'demo',
    title: 'Vincenzo S01E04',
    type: 'DORAMA',
    group_id: 'Doramas K-Drama',
    m3u_url: 'https://streams.example.com/doramas/vincenzo-s01e04.mp4',
    description: 'Um advogado da máfia italiana retorna à Coreia do Sul para recuperar ouro escondido.',
    season: 1,
    episode: 4,
    created_at: NOW_ISO,
    updated_at: NOW_ISO,
  },
  {
    id: 'demo-series-ruptura',
    ownerId: 'demo',
    title: 'Ruptura S02E01',
    type: 'SERIES',
    group_id: 'Séries Exclusivas',
    m3u_url: 'https://streams.example.com/series/ruptura-s02e01.mp4',
    description: 'Funcionários passam por um procedimento que separa memórias pessoais e profissionais.',
    season: 2,
    episode: 1,
    created_at: NOW_ISO,
    updated_at: NOW_ISO,
  },
  {
    id: 'demo-series-the-last-of-us',
    ownerId: 'demo',
    title: 'The Last of Us S01E01',
    type: 'SERIES',
    group_id: 'Séries Drama & Suspense',
    m3u_url: 'https://streams.example.com/series/tlou-s01e01.mp4',
    description: 'Sobreviventes atravessam os Estados Unidos devastados em uma missão decisiva.',
    season: 1,
    episode: 1,
    created_at: NOW_ISO,
    updated_at: NOW_ISO,
  },
  {
    id: 'demo-channel-globo',
    ownerId: 'demo',
    title: 'TV Globo SP HD',
    type: 'CHANNEL',
    group_id: 'Canais TV Ao Vivo',
    m3u_url: 'https://streams.example.com/live/globo-sp/index.m3u8',
    description: 'Transmissão ao vivo 24h em alta definição.',
    season: null,
    episode: null,
    created_at: NOW_ISO,
    updated_at: NOW_ISO,
  },
  {
    id: 'demo-channel-sportv',
    ownerId: 'demo',
    title: 'SporTV HD Ao Vivo',
    type: 'CHANNEL',
    group_id: 'Canais Esportes Live',
    m3u_url: 'https://streams.example.com/live/sportv-hd/index.m3u8',
    description: 'Cobertura esportiva ao vivo com campeonatos nacionais e internacionais.',
    season: null,
    episode: null,
    created_at: NOW_ISO,
    updated_at: NOW_ISO,
  },
];

export const INITIAL_DEMO_BOT_CONFIG: BotConfig = {
  id: 'main',
  ownerId: 'demo',
  bot_name: 'MagicHW Bot',
  bot_token: '',
  welcome_message:
    'Olá! Bem-vindo ao StreamBot Catálogo. Digite o nome de um filme, série, dorama ou canal ao vivo para receber o link instantaneamente.',
  support_link: 'https://t.me/suporte_catalogo',
  m3u_source_url: '',
  m3u_username: '',
  dns_primary: 'dns1.exemplo.com',
  dns_secondary: 'dns2.exemplo.com',
  epg_url: 'https://epg.exemplo.com/guide.xml',
  api_source: 'https://api.exemplo.com',
  last_m3u_update: NOW_ISO,
  is_active: true,
  updated_at: NOW_ISO,
};

export const INITIAL_DEMO_SEARCH_HISTORY: SearchHistoryEntry[] = [
  {
    id: 'hist-1',
    ownerId: 'demo',
    user_id: '749201845',
    username: '@marcos_silva',
    query: 'Matrix',
    results_count: 1,
    source: 'telegram',
    timestamp: '2026-12-14T22:41:10.000Z',
  },
  {
    id: 'hist-2',
    ownerId: 'demo',
    user_id: '512904412',
    username: '@juliana_k',
    query: 'Pousando no Amor',
    results_count: 1,
    source: 'telegram',
    timestamp: '2026-12-14T22:55:02.000Z',
  },
  {
    id: 'hist-3',
    ownerId: 'demo',
    user_id: 'simulador',
    username: 'Operador',
    query: 'Ruptura',
    results_count: 1,
    source: 'simulator',
    timestamp: '2026-12-14T23:04:19.000Z',
  },
];

export const INITIAL_DEMO_TELEGRAM_USERS: TelegramUserRecord[] = [
  {
    id: 'tg-749201845',
    ownerId: 'demo',
    telegram_id: '749201845',
    username: '@marcos_silva',
    first_name: 'Marcos',
    is_active: true,
    last_active: '2026-12-14T22:41:10.000Z',
    created_at: '2026-12-10T14:20:00.000Z',
  },
  {
    id: 'tg-512904412',
    ownerId: 'demo',
    telegram_id: '512904412',
    username: '@juliana_k',
    first_name: 'Juliana',
    is_active: true,
    last_active: '2026-12-14T22:55:02.000Z',
    created_at: '2026-12-12T18:05:00.000Z',
  },
];

export const INITIAL_DEMO_CONTENT_ACCESS: ContentAccessRecord[] = [
  {
    id: 'acc-1',
    ownerId: 'demo',
    telegram_id: '749201845',
    username: '@marcos_silva',
    content_id: 'demo-movie-matrix',
    content_title: 'Matrix (1999) Dublado',
    accessed_at: '2026-12-14T22:41:25.000Z',
  },
  {
    id: 'acc-2',
    ownerId: 'demo',
    telegram_id: '512904412',
    username: '@juliana_k',
    content_id: 'demo-dorama-pousando',
    content_title: 'Pousando no Amor S01E01',
    accessed_at: '2026-12-14T22:55:18.000Z',
  },
];

