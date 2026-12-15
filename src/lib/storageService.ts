import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type {
  BotConfig,
  ContentAccessRecord,
  ContentItem,
  ParsedM3UEntry,
  SearchHistoryEntry,
  TelegramUserRecord,
} from '../types/catalog';
import { db } from './firebase';
import { handleFirestoreError, OperationType } from './firestoreErrors';
import {
  INITIAL_DEMO_BOT_CONFIG,
  INITIAL_DEMO_CONTENT_ACCESS,
  INITIAL_DEMO_CONTENTS,
  INITIAL_DEMO_SEARCH_HISTORY,
  INITIAL_DEMO_TELEGRAM_USERS,
} from './seedData';
import { sanitizeSlugId } from './validation';

const DEMO_KEYS = {
  CONTENTS: 'streambot_demo_contents_v1',
  BOT_CONFIG: 'streambot_demo_bot_config_v1',
  HISTORY: 'streambot_demo_history_v1',
  TG_USERS: 'streambot_demo_tg_users_v1',
  CONTENT_ACCESS: 'streambot_demo_content_access_v1',
} as const;

function toIsoString(value: unknown): string {
  if (!value) return new Date().toISOString();
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof value === 'string') return value;
  return new Date().toISOString();
}

export function loadDemoState(): {
  contents: ContentItem[];
  botConfig: BotConfig;
  searchHistory: SearchHistoryEntry[];
  telegramUsers: TelegramUserRecord[];
  contentAccess: ContentAccessRecord[];
} {
  try {
    const rawContents = localStorage.getItem(DEMO_KEYS.CONTENTS);
    const rawConfig = localStorage.getItem(DEMO_KEYS.BOT_CONFIG);
    const rawHistory = localStorage.getItem(DEMO_KEYS.HISTORY);
    const rawTgUsers = localStorage.getItem(DEMO_KEYS.TG_USERS);
    const rawAccess = localStorage.getItem(DEMO_KEYS.CONTENT_ACCESS);

    const contents: ContentItem[] = rawContents
      ? JSON.parse(rawContents)
      : INITIAL_DEMO_CONTENTS;
    const botConfig: BotConfig = rawConfig
      ? JSON.parse(rawConfig)
      : INITIAL_DEMO_BOT_CONFIG;
    const searchHistory: SearchHistoryEntry[] = rawHistory
      ? JSON.parse(rawHistory)
      : INITIAL_DEMO_SEARCH_HISTORY;
    const telegramUsers: TelegramUserRecord[] = rawTgUsers
      ? JSON.parse(rawTgUsers)
      : INITIAL_DEMO_TELEGRAM_USERS;
    const contentAccess: ContentAccessRecord[] = rawAccess
      ? JSON.parse(rawAccess)
      : INITIAL_DEMO_CONTENT_ACCESS;

    return { contents, botConfig, searchHistory, telegramUsers, contentAccess };
  } catch {
    return {
      contents: INITIAL_DEMO_CONTENTS,
      botConfig: INITIAL_DEMO_BOT_CONFIG,
      searchHistory: INITIAL_DEMO_SEARCH_HISTORY,
      telegramUsers: INITIAL_DEMO_TELEGRAM_USERS,
      contentAccess: INITIAL_DEMO_CONTENT_ACCESS,
    };
  }
}

export function saveDemoContents(contents: ContentItem[]) {
  try {
    localStorage.setItem(DEMO_KEYS.CONTENTS, JSON.stringify(contents));
  } catch {
    // Ignore storage quota errors in demo mode
  }
}

export function saveDemoBotConfig(config: BotConfig) {
  try {
    localStorage.setItem(DEMO_KEYS.BOT_CONFIG, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors in demo mode
  }
}

export function saveDemoHistory(history: SearchHistoryEntry[]) {
  try {
    localStorage.setItem(DEMO_KEYS.HISTORY, JSON.stringify(history.slice(0, 200)));
  } catch {
    // Ignore storage quota errors in demo mode
  }
}

export function saveDemoTelegramUsers(users: TelegramUserRecord[]) {
  try {
    localStorage.setItem(DEMO_KEYS.TG_USERS, JSON.stringify(users.slice(0, 200)));
  } catch {
    // Ignore storage quota errors in demo mode
  }
}

export function saveDemoContentAccess(accessList: ContentAccessRecord[]) {
  try {
    localStorage.setItem(DEMO_KEYS.CONTENT_ACCESS, JSON.stringify(accessList.slice(0, 200)));
  } catch {
    // Ignore storage quota errors in demo mode
  }
}

export async function ensureUserProfile(uid: string, email: string, displayName: string) {
  const path = `users/${uid}`;
  try {
    const userRef = doc(db, 'users', uid);
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      await setDoc(userRef, {
        uid,
        email,
        displayName: displayName.slice(0, 120),
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
    } else {
      await updateDoc(userRef, {
        email,
        displayName: displayName.slice(0, 120),
        updated_at: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchUserContents(uid: string): Promise<ContentItem[]> {
  const path = `users/${uid}/contents`;
  try {
    const q = query(
      collection(db, 'users', uid, 'contents'),
      where('ownerId', '==', uid),
      orderBy('updated_at', 'desc'),
      limit(500),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId || uid),
        title: String(data.title || ''),
        type: data.type || 'MOVIE',
        group_id: String(data.group_id || 'Geral'),
        m3u_url: String(data.m3u_url || ''),
        cover_url: data.cover_url ? String(data.cover_url) : undefined,
        description: data.description ? String(data.description) : undefined,
        season: typeof data.season === 'number' ? data.season : null,
        episode: typeof data.episode === 'number' ? data.episode : null,
        created_at: toIsoString(data.created_at),
        updated_at: toIsoString(data.updated_at),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function upsertSingleContent(
  uid: string,
  item: Omit<ContentItem, 'id' | 'ownerId' | 'created_at' | 'updated_at'> & { id?: string },
): Promise<ContentItem> {
  const docId = item.id && /^[a-zA-Z0-9_-]+$/.test(item.id)
    ? item.id.slice(0, 128)
    : `${sanitizeSlugId(item.title)}-${Date.now().toString(36)}`.slice(0, 128);
  const path = `users/${uid}/contents/${docId}`;

  try {
    const ref = doc(db, 'users', uid, 'contents', docId);
    const existingSnap = await getDoc(ref);
    const payload: Record<string, unknown> = {
      ownerId: uid,
      title: item.title.trim(),
      type: item.type,
      group_id: item.group_id.trim() || 'Geral',
      m3u_url: item.m3u_url.trim(),
      updated_at: serverTimestamp(),
    };

    if (item.cover_url?.trim()) payload.cover_url = item.cover_url.trim();
    if (item.description?.trim()) payload.description = item.description.trim();
    if (item.season !== undefined) payload.season = item.season;
    if (item.episode !== undefined) payload.episode = item.episode;

    if (existingSnap.exists()) {
      const updatePayload = { ...payload };
      delete updatePayload.ownerId;
      await updateDoc(ref, updatePayload);
      const prev = existingSnap.data();
      return {
        id: docId,
        ownerId: uid,
        title: String(payload.title),
        type: item.type,
        group_id: String(payload.group_id),
        m3u_url: String(payload.m3u_url),
        cover_url: item.cover_url?.trim() || undefined,
        description: item.description?.trim() || undefined,
        season: item.season ?? null,
        episode: item.episode ?? null,
        created_at: toIsoString(prev.created_at),
        updated_at: new Date().toISOString(),
      };
    } else {
      payload.created_at = serverTimestamp();
      await setDoc(ref, payload);
      const nowIso = new Date().toISOString();
      return {
        id: docId,
        ownerId: uid,
        title: String(payload.title),
        type: item.type,
        group_id: String(payload.group_id),
        m3u_url: String(payload.m3u_url),
        cover_url: item.cover_url?.trim() || undefined,
        description: item.description?.trim() || undefined,
        season: item.season ?? null,
        episode: item.episode ?? null,
        created_at: nowIso,
        updated_at: nowIso,
      };
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function bulkUpsertContents(
  uid: string,
  entries: ParsedM3UEntry[],
  existingItems: ContentItem[],
): Promise<ContentItem[]> {
  const path = `users/${uid}/contents`;
  const existingByTitle = new Map<string, ContentItem>();
  for (const item of existingItems) {
    existingByTitle.set(item.title.trim().toLowerCase(), item);
  }

  const nowIso = new Date().toISOString();
  const resultMap = new Map<string, ContentItem>();
  for (const item of existingItems) {
    resultMap.set(item.id, item);
  }

  try {
    const chunkSize = 400;
    for (let i = 0; i < entries.length; i += chunkSize) {
      const chunk = entries.slice(i, i + chunkSize);
      const batch = writeBatch(db);

      for (let j = 0; j < chunk.length; j++) {
        const entry = chunk[j];
        const existing = existingByTitle.get(entry.title.trim().toLowerCase());
        const docId = existing
          ? existing.id
          : `${sanitizeSlugId(entry.title)}-${(Date.now() + i + j).toString(36)}`.slice(0, 128);

        const ref = doc(db, 'users', uid, 'contents', docId);

        if (existing) {
          const updateFields: Record<string, unknown> = {
            title: entry.title.trim(),
            type: entry.type,
            group_id: entry.group_id.trim() || 'Geral',
            m3u_url: entry.m3u_url.trim(),
            updated_at: serverTimestamp(),
          };
          if (entry.cover_url) updateFields.cover_url = entry.cover_url;
          if (entry.season !== undefined) updateFields.season = entry.season;
          if (entry.episode !== undefined) updateFields.episode = entry.episode;

          batch.update(ref, updateFields);
          resultMap.set(docId, {
            ...existing,
            ...entry,
            id: docId,
            updated_at: nowIso,
          });
        } else {
          const createFields: Record<string, unknown> = {
            ownerId: uid,
            title: entry.title.trim(),
            type: entry.type,
            group_id: entry.group_id.trim() || 'Geral',
            m3u_url: entry.m3u_url.trim(),
            created_at: serverTimestamp(),
            updated_at: serverTimestamp(),
          };
          if (entry.cover_url) createFields.cover_url = entry.cover_url;
          if (entry.season !== undefined && entry.season !== null) createFields.season = entry.season;
          if (entry.episode !== undefined && entry.episode !== null) createFields.episode = entry.episode;

          batch.set(ref, createFields);
          const created: ContentItem = {
            id: docId,
            ownerId: uid,
            title: entry.title.trim(),
            type: entry.type,
            group_id: entry.group_id.trim() || 'Geral',
            m3u_url: entry.m3u_url.trim(),
            cover_url: entry.cover_url,
            season: entry.season ?? null,
            episode: entry.episode ?? null,
            created_at: nowIso,
            updated_at: nowIso,
          };
          resultMap.set(docId, created);
          existingByTitle.set(created.title.toLowerCase(), created);
        }
      }

      await batch.commit();
    }

    return Array.from(resultMap.values());
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteUserContent(uid: string, contentId: string): Promise<void> {
  const path = `users/${uid}/contents/${contentId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'contents', contentId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteAllUserContents(uid: string, ids: string[]): Promise<void> {
  const path = `users/${uid}/contents`;
  try {
    const chunkSize = 400;
    for (let i = 0; i < ids.length; i += chunkSize) {
      const batch = writeBatch(db);
      for (const id of ids.slice(i, i + chunkSize)) {
        batch.delete(doc(db, 'users', uid, 'contents', id));
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchUserBotConfig(uid: string): Promise<BotConfig> {
  const path = `users/${uid}/bot_configs/main`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'bot_configs', 'main'));
    if (!snap.exists()) {
      return {
        ...INITIAL_DEMO_BOT_CONFIG,
        ownerId: uid,
        bot_name: '',
        dns_primary: '',
        dns_secondary: '',
        epg_url: '',
        api_source: '',
        last_m3u_update: null,
        is_active: false,
      };
    }
    const data = snap.data();
    return {
      id: snap.id,
      ownerId: String(data.ownerId || uid),
      bot_name: data.bot_name ? String(data.bot_name) : '',
      bot_token: String(data.bot_token || ''),
      welcome_message: String(data.welcome_message || INITIAL_DEMO_BOT_CONFIG.welcome_message),
      support_link: String(data.support_link || ''),
      m3u_source_url: data.m3u_source_url ? String(data.m3u_source_url) : '',
      m3u_username: data.m3u_username ? String(data.m3u_username) : '',
      dns_primary: data.dns_primary ? String(data.dns_primary) : '',
      dns_secondary: data.dns_secondary ? String(data.dns_secondary) : '',
      epg_url: data.epg_url ? String(data.epg_url) : '',
      api_source: data.api_source ? String(data.api_source) : '',
      last_m3u_update: data.last_m3u_update ? toIsoString(data.last_m3u_update) : null,
      is_active: Boolean(data.is_active),
      updated_at: toIsoString(data.updated_at),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveUserBotConfig(uid: string, config: BotConfig, touchM3uTimestamp = false): Promise<BotConfig> {
  const path = `users/${uid}/bot_configs/main`;
  try {
    const ref = doc(db, 'users', uid, 'bot_configs', 'main');
    const existingSnap = await getDoc(ref);
    const payload: Record<string, unknown> = {
      bot_name: (config.bot_name || '').trim().slice(0, 120),
      bot_token: config.bot_token.trim().slice(0, 200),
      welcome_message: config.welcome_message.trim().slice(0, 2000),
      support_link: config.support_link.trim().slice(0, 500),
      m3u_source_url: (config.m3u_source_url || '').trim().slice(0, 2048),
      m3u_username: (config.m3u_username || '').trim().slice(0, 120),
      dns_primary: (config.dns_primary || '').trim().slice(0, 253),
      dns_secondary: (config.dns_secondary || '').trim().slice(0, 253),
      epg_url: (config.epg_url || '').trim().slice(0, 2048),
      api_source: (config.api_source || '').trim().slice(0, 2048),
      is_active: Boolean(config.is_active),
      updated_at: serverTimestamp(),
    };

    if (touchM3uTimestamp) {
      payload.last_m3u_update = serverTimestamp();
    }

    if (existingSnap.exists()) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, {
        ownerId: uid,
        ...payload,
        ...(touchM3uTimestamp ? {} : { last_m3u_update: null }),
      });
    }

    const nowIso = new Date().toISOString();
    return {
      ...config,
      id: 'main',
      ownerId: uid,
      last_m3u_update: touchM3uTimestamp ? nowIso : config.last_m3u_update,
      updated_at: nowIso,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchUserSearchHistory(uid: string): Promise<SearchHistoryEntry[]> {
  const path = `users/${uid}/search_history`;
  try {
    const q = query(
      collection(db, 'users', uid, 'search_history'),
      where('ownerId', '==', uid),
      orderBy('timestamp', 'desc'),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId || uid),
        user_id: String(data.user_id || 'simulador'),
        username: data.username ? String(data.username) : undefined,
        query: String(data.query || ''),
        results_count: typeof data.results_count === 'number' ? data.results_count : 0,
        source: data.source === 'telegram' ? 'telegram' : 'simulator',
        timestamp: toIsoString(data.timestamp),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function recordUserSearchHistory(
  uid: string,
  entry: Omit<SearchHistoryEntry, 'id' | 'ownerId' | 'timestamp'>,
): Promise<SearchHistoryEntry> {
  const docId = `q-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const path = `users/${uid}/search_history/${docId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'search_history', docId), {
      ownerId: uid,
      user_id: entry.user_id.slice(0, 128),
      ...(entry.username ? { username: entry.username.slice(0, 120) } : {}),
      query: entry.query.slice(0, 300),
      results_count: Math.max(0, Math.floor(entry.results_count)),
      source: entry.source,
      timestamp: serverTimestamp(),
    });
    return {
      id: docId,
      ownerId: uid,
      user_id: entry.user_id,
      username: entry.username,
      query: entry.query,
      results_count: entry.results_count,
      source: entry.source,
      timestamp: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function clearUserSearchHistory(uid: string, ids: string[]): Promise<void> {
  const path = `users/${uid}/search_history`;
  try {
    const chunkSize = 400;
    for (let i = 0; i < ids.length; i += chunkSize) {
      const batch = writeBatch(db);
      for (const id of ids.slice(i, i + chunkSize)) {
        batch.delete(doc(db, 'users', uid, 'search_history', id));
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchUserTelegramUsers(uid: string): Promise<TelegramUserRecord[]> {
  const path = `users/${uid}/telegram_users`;
  try {
    const q = query(
      collection(db, 'users', uid, 'telegram_users'),
      where('ownerId', '==', uid),
      orderBy('last_active', 'desc'),
      limit(200),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId || uid),
        telegram_id: String(data.telegram_id || ''),
        username: data.username ? String(data.username) : undefined,
        first_name: data.first_name ? String(data.first_name) : undefined,
        is_active: Boolean(data.is_active),
        last_active: toIsoString(data.last_active),
        created_at: toIsoString(data.created_at),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function upsertUserTelegramUser(
  uid: string,
  entry: { telegram_id: string; username?: string; first_name?: string; is_active?: boolean },
): Promise<TelegramUserRecord> {
  const safeTgId = entry.telegram_id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 100) || 'unknown';
  const docId = `tg-${safeTgId}`.slice(0, 128);
  const path = `users/${uid}/telegram_users/${docId}`;
  try {
    const ref = doc(db, 'users', uid, 'telegram_users', docId);
    const existingSnap = await getDoc(ref);
    const nowIso = new Date().toISOString();

    if (existingSnap.exists()) {
      const prev = existingSnap.data();
      const nextActive = entry.is_active !== undefined ? entry.is_active : Boolean(prev.is_active);
      const updatePayload: Record<string, unknown> = {
        is_active: nextActive,
        last_active: serverTimestamp(),
      };
      if (entry.username !== undefined) updatePayload.username = entry.username.slice(0, 120);
      if (entry.first_name !== undefined) updatePayload.first_name = entry.first_name.slice(0, 120);
      await updateDoc(ref, updatePayload);
      return {
        id: docId,
        ownerId: uid,
        telegram_id: String(prev.telegram_id || entry.telegram_id),
        username: entry.username ?? (prev.username ? String(prev.username) : undefined),
        first_name: entry.first_name ?? (prev.first_name ? String(prev.first_name) : undefined),
        is_active: nextActive,
        last_active: nowIso,
        created_at: toIsoString(prev.created_at),
      };
    }

    const createPayload: Record<string, unknown> = {
      ownerId: uid,
      telegram_id: entry.telegram_id.slice(0, 128),
      is_active: entry.is_active ?? true,
      created_at: serverTimestamp(),
      last_active: serverTimestamp(),
    };
    if (entry.username) createPayload.username = entry.username.slice(0, 120);
    if (entry.first_name) createPayload.first_name = entry.first_name.slice(0, 120);
    await setDoc(ref, createPayload);

    return {
      id: docId,
      ownerId: uid,
      telegram_id: entry.telegram_id.slice(0, 128),
      username: entry.username?.slice(0, 120),
      first_name: entry.first_name?.slice(0, 120),
      is_active: entry.is_active ?? true,
      last_active: nowIso,
      created_at: nowIso,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function toggleUserTelegramActive(
  uid: string,
  docId: string,
  isActive: boolean,
): Promise<void> {
  const path = `users/${uid}/telegram_users/${docId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'telegram_users', docId), {
      is_active: isActive,
      last_active: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchUserContentAccess(uid: string): Promise<ContentAccessRecord[]> {
  const path = `users/${uid}/content_access`;
  try {
    const q = query(
      collection(db, 'users', uid, 'content_access'),
      where('ownerId', '==', uid),
      orderBy('accessed_at', 'desc'),
      limit(150),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId || uid),
        telegram_id: String(data.telegram_id || ''),
        username: data.username ? String(data.username) : undefined,
        content_id: String(data.content_id || ''),
        content_title: String(data.content_title || ''),
        accessed_at: toIsoString(data.accessed_at),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function recordUserContentAccess(
  uid: string,
  entry: Omit<ContentAccessRecord, 'id' | 'ownerId' | 'accessed_at'>,
): Promise<ContentAccessRecord> {
  const docId = `acc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const path = `users/${uid}/content_access/${docId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'content_access', docId), {
      ownerId: uid,
      telegram_id: entry.telegram_id.slice(0, 128),
      ...(entry.username ? { username: entry.username.slice(0, 120) } : {}),
      content_id: entry.content_id.slice(0, 128),
      content_title: entry.content_title.slice(0, 200),
      accessed_at: serverTimestamp(),
    });
    return {
      id: docId,
      ownerId: uid,
      telegram_id: entry.telegram_id,
      username: entry.username,
      content_id: entry.content_id,
      content_title: entry.content_title,
      accessed_at: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

