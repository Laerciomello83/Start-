import test from 'node:test';
import assert from 'node:assert/strict';
import { processTelegramUpdate, searchCatalog } from './botEngine';
import { INITIAL_DEMO_BOT_CONFIG, INITIAL_DEMO_CONTENTS } from './seedData';

test('searchCatalog finds matches case-insensitively and accent-insensitively', () => {
  const results = searchCatalog(INITIAL_DEMO_CONTENTS, 'ficcao');
  assert.ok(results.length >= 1);
  assert.equal(results[0].title, 'Matrix (1999) Dublado');
});

test('processTelegramUpdate handles /start with configured welcome message and buttons', () => {
  const reply = processTelegramUpdate({
    text: '/start',
    config: INITIAL_DEMO_BOT_CONFIG,
    catalog: INITIAL_DEMO_CONTENTS,
  });
  assert.ok(reply.text.includes('StreamBot Catálogo'));
  assert.ok(reply.text.includes(INITIAL_DEMO_BOT_CONFIG.support_link));
  assert.ok(Array.isArray(reply.buttons) && reply.buttons.length >= 2);
});

test('processTelegramUpdate handles /search and records searchLog count', () => {
  const reply = processTelegramUpdate({
    text: '/search pousando',
    config: INITIAL_DEMO_BOT_CONFIG,
    catalog: INITIAL_DEMO_CONTENTS,
  });
  assert.equal(reply.searchLog?.query, 'pousando');
  assert.equal(reply.searchLog?.results_count, 1);
  assert.ok(reply.text.includes('Pousando no Amor'));
});

test('processTelegramUpdate handles category callback queries and empty searches', () => {
  const catReply = processTelegramUpdate({
    callbackData: 'cat:CHANNEL',
    config: INITIAL_DEMO_BOT_CONFIG,
    catalog: INITIAL_DEMO_CONTENTS,
  });
  assert.ok(catReply.text.includes('TV Globo SP HD'));

  const emptyReply = processTelegramUpdate({
    text: 'TituloInexistenteXYZ999',
    config: INITIAL_DEMO_BOT_CONFIG,
    catalog: INITIAL_DEMO_CONTENTS,
  });
  assert.equal(emptyReply.searchLog?.results_count, 0);
  assert.ok(emptyReply.text.includes('Nenhum conteúdo encontrado'));
});

test('processTelegramUpdate respects is_active when enforceActiveFlag is true', () => {
  const inactiveConfig = { ...INITIAL_DEMO_BOT_CONFIG, is_active: false };
  const reply = processTelegramUpdate({
    text: '/start',
    config: inactiveConfig,
    catalog: INITIAL_DEMO_CONTENTS,
    enforceActiveFlag: true,
  });
  assert.ok(reply.text.includes('manutenção'));
});

test('processTelegramUpdate includes bot_name in /start, returns accessedItem on item callback, and handles /epg', () => {
  const namedConfig = {
    ...INITIAL_DEMO_BOT_CONFIG,
    bot_name: 'MagicHW Bot',
    dns_primary: 'dns1.exemplo.com',
    epg_url: 'https://epg.exemplo.com/guide.xml',
  };
  const startReply = processTelegramUpdate({
    text: '/start',
    config: namedConfig,
    catalog: INITIAL_DEMO_CONTENTS,
  });
  assert.ok(startReply.text.includes('MagicHW Bot'));

  const itemReply = processTelegramUpdate({
    callbackData: `item:${INITIAL_DEMO_CONTENTS[0].id}`,
    config: namedConfig,
    catalog: INITIAL_DEMO_CONTENTS,
  });
  assert.equal(itemReply.accessedItem?.id, INITIAL_DEMO_CONTENTS[0].id);

  const epgReply = processTelegramUpdate({
    text: '/epg',
    config: namedConfig,
    catalog: INITIAL_DEMO_CONTENTS,
  });
  assert.ok(epgReply.text.includes('dns1.exemplo.com'));
  assert.ok(epgReply.text.includes('https://epg.exemplo.com/guide.xml'));

  const deepReply = processTelegramUpdate({
    text: `/start item_${INITIAL_DEMO_CONTENTS[2].id}`,
    config: namedConfig,
    catalog: INITIAL_DEMO_CONTENTS,
  });
  assert.equal(deepReply.accessedItem?.id, INITIAL_DEMO_CONTENTS[2].id);
  assert.ok(deepReply.text.includes('Temporada 01 · Capítulo 01'));
  assert.equal(deepReply.buttons?.[0]?.[0]?.text, '▶️ Assistir Vídeo');
  assert.equal(deepReply.buttons?.[0]?.[0]?.url, INITIAL_DEMO_CONTENTS[2].m3u_url);
});


