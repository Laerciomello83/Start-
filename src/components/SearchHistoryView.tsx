import { useMemo, useState } from 'react';
import { Eye, History, Search, Trash2, Users } from 'lucide-react';
import type {
  ContentAccessRecord,
  SearchHistoryEntry,
  TelegramUserRecord,
} from '../types/catalog';

interface SearchHistoryViewProps {
  history: SearchHistoryEntry[];
  telegramUsers: TelegramUserRecord[];
  contentAccess: ContentAccessRecord[];
  onClearHistory: () => Promise<void>;
  onToggleTelegramUserActive: (user: TelegramUserRecord) => Promise<void>;
}

type ActivitySubTab = 'searches' | 'users' | 'access';

export function SearchHistoryView({
  history,
  telegramUsers,
  contentAccess,
  onClearHistory,
  onToggleTelegramUserActive,
}: SearchHistoryViewProps) {
  const [subTab, setSubTab] = useState<ActivitySubTab>('searches');
  const [filterText, setFilterText] = useState('');
  const [clearing, setClearing] = useState(false);

  const filtered = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return history;
    return history.filter(
      (item) =>
        item.query.toLowerCase().includes(q) ||
        item.user_id.toLowerCase().includes(q) ||
        (item.username || '').toLowerCase().includes(q),
    );
  }, [history, filterText]);

  const filteredUsers = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return telegramUsers;
    return telegramUsers.filter(
      (u) =>
        u.telegram_id.toLowerCase().includes(q) ||
        (u.username || '').toLowerCase().includes(q) ||
        (u.first_name || '').toLowerCase().includes(q),
    );
  }, [telegramUsers, filterText]);

  const filteredAccess = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return contentAccess;
    return contentAccess.filter(
      (a) =>
        a.content_title.toLowerCase().includes(q) ||
        a.telegram_id.toLowerCase().includes(q) ||
        (a.username || '').toLowerCase().includes(q),
    );
  }, [contentAccess, filterText]);

  const topTerms = useMemo(() => {
    const counts = new Map<string, number>();
    for (const entry of history) {
      const key = entry.query.trim().toLowerCase();
      if (!key) continue;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);
  }, [history]);

  const handleClear = async () => {
    setClearing(true);
    try {
      await onClearHistory();
    } finally {
      setClearing(false);
    }
  };

  const formatDateTime = (iso: string) => {
    try {
      return new Intl.DateTimeFormat('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(iso));
    } catch {
      return iso;
    }
  };

  return (
    <div className="space-y-6">
      <section className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-[#121826] border border-slate-800/90 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-400">Buscas Registradas</div>
          <p className="mt-2 text-2xl font-semibold font-mono tabular-nums text-white" data-testid="history-count">
            {history.length}
          </p>
          <p className="mt-1 text-xs text-slate-400">Telegram e Simulador</p>
        </div>

        <div className="bg-[#121826] border border-slate-800/90 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-400">Usuários Telegram</div>
          <p className="mt-2 text-2xl font-semibold font-mono tabular-nums text-white">
            {telegramUsers.length}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {telegramUsers.filter((u) => u.is_active).length} ativos
          </p>
        </div>

        <div className="bg-[#121826] border border-slate-800/90 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-400">Acessos a Títulos</div>
          <p className="mt-2 text-2xl font-semibold font-mono tabular-nums text-white">
            {contentAccess.length}
          </p>
          <p className="mt-1 text-xs text-slate-400">Links entregues</p>
        </div>

        <div className="bg-[#121826] border border-slate-800/90 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-400 mb-2">Termos Mais Buscados</div>
          {topTerms.length === 0 ? (
            <p className="text-sm text-slate-500">Nenhuma busca ainda.</p>
          ) : (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
              {topTerms.map(([term, count]) => (
                <div key={term} className="text-xs text-slate-200">
                  <span className="font-medium">{term}</span>{' '}
                  <span className="font-mono tabular-nums text-slate-400">({count}×)</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      <section className="bg-[#121826] border border-slate-800/90 rounded-xl p-4 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div
            role="group"
            aria-label="Visualização de atividade"
            className="inline-flex items-center gap-1 p-1 bg-[#0B0F17] border border-slate-800 rounded-lg self-start"
          >
            <button
              type="button"
              onClick={() => setSubTab('searches')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                subTab === 'searches' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              Buscas
            </button>
            <button
              type="button"
              onClick={() => setSubTab('users')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                subTab === 'users' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              Usuários Telegram
            </button>
            <button
              type="button"
              onClick={() => setSubTab('access')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                subTab === 'access' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              Acessos
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3 flex-1 justify-end">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <label htmlFor="history-search" className="sr-only">
                Filtrar registros
              </label>
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="history-search"
                type="search"
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder="Filtrar por termo, título ou usuário..."
                className="w-full pl-9 pr-4 py-2 text-sm bg-[#0B0F17] border border-slate-800 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
              />
            </div>

            {subTab === 'searches' && history.length > 0 && (
              <button
                type="button"
                disabled={clearing}
                onClick={handleClear}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-rose-300 hover:text-rose-200 border border-slate-700 hover:border-rose-800 rounded-lg transition-colors whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {clearing ? 'Limpando...' : 'Limpar Histórico'}
              </button>
            )}
          </div>
        </div>

        {subTab === 'searches' && (
          filtered.length === 0 ? (
            <div className="py-12 text-center border-t border-slate-800/80 space-y-2">
              <History className="w-9 h-9 text-slate-600 mx-auto" />
              <p className="text-sm text-slate-300">Nenhum registro de busca encontrado.</p>
              <p className="text-xs text-slate-500">
                Use o Simulador do Bot ou envie consultas reais no Telegram para gerar registros.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto border-t border-slate-800/80">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800/80 text-xs font-medium text-slate-400">
                    <th className="py-3 pr-3">Termo Buscado</th>
                    <th className="hidden sm:table-cell py-3 px-3">Usuário / ID</th>
                    <th className="py-3 px-2 sm:px-3">Origem</th>
                    <th className="py-3 px-2 sm:px-3 text-right">Qtd</th>
                    <th className="hidden md:table-cell py-3 pl-3 text-right">Data / Hora</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 text-sm">
                  {filtered.map((entry) => (
                    <tr key={entry.id} className="hover:bg-slate-800/35 transition-colors">
                      <td className="py-2.5 pr-3 font-medium text-slate-100">{entry.query}</td>
                      <td className="hidden sm:table-cell py-2.5 px-3 text-xs font-mono text-slate-300">
                        {entry.username ? `${entry.username} · ${entry.user_id}` : entry.user_id}
                      </td>
                      <td className="py-2.5 px-2 sm:px-3 text-xs text-slate-400">
                        {entry.source === 'telegram' ? 'Telegram' : 'Simulador'}
                      </td>
                      <td className="py-2.5 px-2 sm:px-3 text-right font-mono tabular-nums text-xs text-slate-200">
                        {entry.results_count}
                      </td>
                      <td className="hidden md:table-cell py-2.5 pl-3 text-right font-mono tabular-nums text-xs text-slate-400 whitespace-nowrap">
                        {formatDateTime(entry.timestamp)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}

        {subTab === 'users' && (
          filteredUsers.length === 0 ? (
            <div className="py-12 text-center border-t border-slate-800/80 space-y-2">
              <Users className="w-9 h-9 text-slate-600 mx-auto" />
              <p className="text-sm text-slate-300">Nenhum usuário Telegram registrado ainda.</p>
            </div>
          ) : (
            <div className="overflow-x-auto border-t border-slate-800/80">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800/80 text-xs font-medium text-slate-400">
                    <th className="py-3 pr-3">Usuário</th>
                    <th className="py-3 px-3">Telegram ID</th>
                    <th className="hidden md:table-cell py-3 px-3 text-right">Última Atividade</th>
                    <th className="py-3 pl-3 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 text-sm">
                  {filteredUsers.map((tgUser) => (
                    <tr key={tgUser.id} className="hover:bg-slate-800/35 transition-colors">
                      <td className="py-2.5 pr-3">
                        <div className="font-medium text-slate-100">
                          {tgUser.username || tgUser.first_name || 'Usuário Telegram'}
                        </div>
                        {tgUser.first_name && tgUser.username && (
                          <div className="text-xs text-slate-400">{tgUser.first_name}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-xs font-mono text-slate-300">
                        {tgUser.telegram_id}
                      </td>
                      <td className="hidden md:table-cell py-2.5 px-3 text-right font-mono tabular-nums text-xs text-slate-400 whitespace-nowrap">
                        {formatDateTime(tgUser.last_active)}
                      </td>
                      <td className="py-2.5 pl-3 text-right">
                        <button
                          type="button"
                          onClick={() => onToggleTelegramUserActive(tgUser)}
                          className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors ${
                            tgUser.is_active
                              ? 'border-emerald-700/80 text-emerald-400 hover:bg-emerald-950/40'
                              : 'border-slate-700 text-slate-400 hover:text-white'
                          }`}
                        >
                          {tgUser.is_active ? 'Ativo' : 'Bloqueado'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}

        {subTab === 'access' && (
          filteredAccess.length === 0 ? (
            <div className="py-12 text-center border-t border-slate-800/80 space-y-2">
              <Eye className="w-9 h-9 text-slate-600 mx-auto" />
              <p className="text-sm text-slate-300">Nenhum acesso a conteúdo registrado.</p>
            </div>
          ) : (
            <div className="overflow-x-auto border-t border-slate-800/80">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800/80 text-xs font-medium text-slate-400">
                    <th className="py-3 pr-3">Conteúdo Acessado</th>
                    <th className="py-3 px-3">Usuário / ID</th>
                    <th className="hidden md:table-cell py-3 pl-3 text-right">Data / Hora</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 text-sm">
                  {filteredAccess.map((acc) => (
                    <tr key={acc.id} className="hover:bg-slate-800/35 transition-colors">
                      <td className="py-2.5 pr-3 font-medium text-slate-100">{acc.content_title}</td>
                      <td className="py-2.5 px-3 text-xs font-mono text-slate-300">
                        {acc.username ? `${acc.username} · ${acc.telegram_id}` : acc.telegram_id}
                      </td>
                      <td className="hidden md:table-cell py-2.5 pl-3 text-right font-mono tabular-nums text-xs text-slate-400 whitespace-nowrap">
                        {formatDateTime(acc.accessed_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}
      </section>
    </div>
  );
}

