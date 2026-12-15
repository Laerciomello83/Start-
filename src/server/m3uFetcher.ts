import { normalizeM3uUrl } from '../lib/m3uParser.ts';
import { assertSafeExternalUrl } from './ssrfGuard.ts';

export function buildCandidateM3uRequests(
  rawUrl: string,
  username?: string,
  password?: string,
): Array<{ url: string; headers: Record<string, string> }> {
  const normalized = normalizeM3uUrl(rawUrl);
  const parsed = new URL(normalized);
  const hasQueryCredentials =
    parsed.searchParams.has('username') || parsed.searchParams.has('token');

  const candidates: Array<{ url: string; headers: Record<string, string> }> = [];
  const baseUserAgents = [
    'VLC/3.0.20 LibVLC/3.0.20',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  ];

  if (
    !hasQueryCredentials &&
    username?.trim() &&
    (parsed.pathname === '/' || parsed.pathname.endsWith('/get.php'))
  ) {
    const xtreamUrl = new URL(parsed.toString());
    if (xtreamUrl.pathname === '/') xtreamUrl.pathname = '/get.php';
    xtreamUrl.searchParams.set('username', username.trim());
    xtreamUrl.searchParams.set('password', password ?? '');
    if (!xtreamUrl.searchParams.has('type')) xtreamUrl.searchParams.set('type', 'm3u_plus');
    if (!xtreamUrl.searchParams.has('output')) xtreamUrl.searchParams.set('output', 'hls');
    candidates.push({
      url: xtreamUrl.toString(),
      headers: { 'User-Agent': baseUserAgents[0], Accept: '*/*' },
    });
  }

  for (const ua of baseUserAgents) {
    candidates.push({
      url: normalized,
      headers: { 'User-Agent': ua, Accept: '*/*' },
    });
  }

  if (!hasQueryCredentials && username?.trim()) {
    const encoded = Buffer.from(`${username.trim()}:${password ?? ''}`).toString('base64');
    candidates.push({
      url: normalized,
      headers: {
        'User-Agent': baseUserAgents[1],
        Accept: '*/*',
        Authorization: `Basic ${encoded}`,
      },
    });
  }

  return candidates;
}

export async function fetchSingleCandidate(
  targetUrl: string,
  headers: Record<string, string>,
  timeoutMs = 45000,
): Promise<{ text: string; finalUrl: string }> {
  let currentUrl = await assertSafeExternalUrl(targetUrl);

  for (let hop = 0; hop < 5; hop++) {
    const res = await fetch(currentUrl.toString(), {
      headers,
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) {
        throw new Error('Redirecionamento inválido sem destino.');
      }
      const nextRaw = new URL(location, currentUrl).toString();
      const nextParsed = await assertSafeExternalUrl(nextRaw);
      if (
        nextParsed.hostname === 'www.google.com' ||
        nextParsed.hostname === 'google.com'
      ) {
        throw new Error(
          'O servidor IPTV redirecionou a requisição (provável proteção contra bot ou link expirado/offline).',
        );
      }
      currentUrl = nextParsed;
      continue;
    }

    if (!res.ok) {
      throw new Error(`Servidor remoto retornou status ${res.status}.`);
    }

    const contentLength = Number(res.headers.get('content-length') || '0');
    const maxBytes = 80 * 1024 * 1024;
    if (contentLength > maxBytes) {
      throw new Error('Arquivo M3U excede o limite máximo de 80 MB.');
    }

    const buffer = await res.arrayBuffer();
    if (buffer.byteLength > maxBytes) {
      throw new Error('Arquivo M3U excede o limite máximo de 80 MB.');
    }

    const text = new TextDecoder('utf-8').decode(buffer);
    const trimmed = text.trim();
    if (trimmed.startsWith('{') && /"auth"\s*:\s*0/.test(trimmed)) {
      throw new Error('Credenciais M3U inválidas ou conta expirada no servidor IPTV.');
    }
    if (
      /^<!doctype\s+html|^<html\b/i.test(trimmed) &&
      !/#extinf\b/i.test(trimmed)
    ) {
      throw new Error(
        'O servidor retornou uma página HTML em vez de uma lista M3U (#EXTINF). Verifique se a URL ou credenciais estão corretas.',
      );
    }

    return { text, finalUrl: currentUrl.toString() };
  }

  throw new Error('Muitos redirecionamentos ao buscar a lista M3U.');
}

export async function fetchExternalM3UWithRedirects(
  rawUrl: string,
  username?: string,
  password?: string,
  timeoutMs = 45000,
): Promise<{ text: string; finalUrl: string }> {
  const candidates = buildCandidateM3uRequests(rawUrl, username, password);
  let lastError: Error | null = null;

  for (const candidate of candidates) {
    try {
      return await fetchSingleCandidate(candidate.url, candidate.headers, timeoutMs);
    } catch (err: unknown) {
      lastError = err instanceof Error ? err : new Error('Erro ao buscar lista M3U.');
      const msg = lastError.message;
      const retryable =
        msg.includes('status 401') ||
        msg.includes('status 403') ||
        msg.includes('status 404') ||
        msg.includes('status 406') ||
        msg.includes('redirecionou') ||
        msg.includes('HTML');
      if (!retryable) {
        throw lastError;
      }
    }
  }

  const finalMsg = lastError?.message || 'Erro ao buscar lista M3U.';
  if (finalMsg.includes('status 404')) {
    throw new Error(
      'Servidor remoto retornou status 404 (lista não encontrada, link expirado ou domínio offline). Confirme a URL no seu painel IPTV ou envie o arquivo .m3u baixado.',
    );
  }
  throw lastError ?? new Error(finalMsg);
}
