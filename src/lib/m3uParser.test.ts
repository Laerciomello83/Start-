import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectContentType,
  extractSeasonEpisode,
  isLikelyM3UUrl,
  normalizeM3uUrl,
  parseM3U,
  parseM3UDetailed,
} from './m3uParser';

test('detectContentType classifies MOVIE, SERIES, DORAMA, and CHANNEL accurately', () => {
  assert.equal(detectContentType('Filmes Ação', 'Matrix', 'https://cdn.test/matrix.mp4'), 'MOVIE');
  assert.equal(detectContentType('Doramas Legendados', 'Pousando no Amor S01E01', 'https://cdn.test/d1.mp4'), 'DORAMA');
  assert.equal(detectContentType('Séries 2025', 'Ruptura S02E01', 'https://cdn.test/s1.mp4'), 'SERIES');
  assert.equal(detectContentType('Canais TV Ao Vivo', 'Globo HD', 'https://cdn.test/live/globo.m3u8'), 'CHANNEL');
  assert.equal(detectContentType('Geral', 'Ruptura S01E04', 'https://cdn.test/ep4.mp4'), 'SERIES');
});

test('extractSeasonEpisode extracts SxxExx, NxM, and Portuguese patterns', () => {
  assert.deepEqual(extractSeasonEpisode('Pousando no Amor S01E05'), { season: 1, episode: 5 });
  assert.deepEqual(extractSeasonEpisode('Dark 2x10 Dublado'), { season: 2, episode: 10 });
  assert.deepEqual(extractSeasonEpisode('Novela T03 Ep 12'), { season: 3, episode: 12 });
  assert.deepEqual(extractSeasonEpisode('Interestelar 2014'), { season: null, episode: null });
});

test('parseM3U parses attributes, handles commas in quotes, and deduplicates by title', () => {
  const sample = `#EXTM3U
#EXTINF:-1 tvg-logo="https://img.test/a.jpg" group-title="Doramas, Coreia",Alquimia das Almas S01E02
https://cdn.test/alquimia-s01e02.mp4

#extinf:-1 group-title="Canais Live",SporTV HD
https://cdn.test/live/sportv.m3u8

#EXTINF:-1 group-title="Filmes",Matrix (1999)
https://cdn.test/matrix-old.mp4

#EXTINF:-1 group-title="Filmes 4K",Matrix (1999)
https://cdn.test/matrix-4k.mp4

#EXTINF:-1 group-title="Invalido",Sem URL Valida
javascript:alert(1)
`;

  const parsed = parseM3U(sample);
  assert.equal(parsed.length, 3);

  assert.equal(parsed[0].title, 'Alquimia das Almas S01E02');
  assert.equal(parsed[0].type, 'DORAMA');
  assert.equal(parsed[0].group_id, 'Doramas, Coreia');
  assert.equal(parsed[0].cover_url, 'https://img.test/a.jpg');
  assert.equal(parsed[0].season, 1);
  assert.equal(parsed[0].episode, 2);

  assert.equal(parsed[1].title, 'SporTV HD');
  assert.equal(parsed[1].type, 'CHANNEL');

  // Deduplication keeps latest upsert entry for duplicate title
  assert.equal(parsed[2].title, 'Matrix (1999)');
  assert.equal(parsed[2].m3u_url, 'https://cdn.test/matrix-4k.mp4');
});

test('isLikelyM3UUrl and normalizeM3uUrl detect wrapped or schemeless M3U URLs cleanly', () => {
  const wrapped = 'http://cdn.exemplo.com/get.php?\nusername=demo&password=123&type=m3u_plus&output=hls';
  assert.equal(
    isLikelyM3UUrl(wrapped),
    'http://cdn.exemplo.com/get.php?username=demo&password=123&type=m3u_plus&output=hls',
  );
  assert.equal(normalizeM3uUrl('  cdn.exemplo.com/lista.m3u  '), 'http://cdn.exemplo.com/lista.m3u');
  assert.equal(isLikelyM3UUrl('#EXTM3U\n#EXTINF:-1,Filme\nhttp://cdn.exemplo.com/a.mp4'), null);
});

test('parseM3U strips UTF-8 BOM and respects #EXTGRP', () => {
  const withBom = `\uFEFF#EXTM3U\n#EXTGRP:Canais VIP\n#EXTINF:-1,Canal Teste HD\nhttps://cdn.test/live/canal.m3u8\n`;
  const parsed = parseM3U(withBom);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].title, 'Canal Teste HD');
  assert.equal(parsed[0].group_id, 'Canais VIP');
  assert.equal(parsed[0].type, 'CHANNEL');
});

test('parseM3UDetailed separates SSIPTV type=playlist links, parses #EXTBG, and splits #EXTM3U"#EXTINF headers', () => {
  const ssiptvIndex = `#EXTM3U size="big"
#EXTINF:0 type="playlist", AO VIVO
#EXTBG:http://ssclover.top/images/canais.jpeg
http://ssclover.top/playlist/86841203/u521S2037t/live
#EXTINF:0 type="playlist", FILMES
http://ssclover.top/playlist/86841203/u521S2037t/movies-categories`;

  const rootParsed = parseM3UDetailed(ssiptvIndex);
  assert.equal(rootParsed.items.length, 0);
  assert.equal(rootParsed.subPlaylists.length, 2);
  assert.equal(rootParsed.subPlaylists[0].title, 'AO VIVO');
  assert.equal(rootParsed.subPlaylists[0].coverUrl, 'http://ssclover.top/images/canais.jpeg');
  assert.equal(rootParsed.subPlaylists[1].url, 'http://ssclover.top/playlist/86841203/u521S2037t/movies-categories');

  const malformedEpisodes = `#EXTM3U"#EXTINF:-1 tvg-logo="https://img.test/w.jpg" group-title="S01", WandaVision - S01E01 - Gravado ao Vivo
http://rc.ssclover.top/series/86841203/u521S2037t/7724.mp4
#EXTINF:-1 tvg-logo="https://img.test/w.jpg" group-title="S01", WandaVision - S01E02 - Não Mude de Canal
http://rc.ssclover.top/series/86841203/u521S2037t/7725.mp4`;

  const epParsed = parseM3UDetailed(malformedEpisodes, { inheritedGroup: 'WandaVision' });
  assert.equal(epParsed.subPlaylists.length, 0);
  assert.equal(epParsed.items.length, 2);
  assert.equal(epParsed.items[0].title, 'WandaVision - S01E01 - Gravado ao Vivo');
  assert.equal(epParsed.items[0].type, 'SERIES');
  assert.equal(epParsed.items[0].group_id, 'WandaVision · S01');
  assert.equal(epParsed.items[0].season, 1);
  assert.equal(epParsed.items[0].episode, 1);
});



