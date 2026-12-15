import { useState } from 'react';
import { Check, Copy } from 'lucide-react';

const CORRECTED_SQL_SCHEMA = `-- Tabela de Conteúdo Principal
CREATE TABLE IF NOT EXISTS contents (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  title TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL, -- 'MOVIE', 'SERIES', 'DORAMA', 'CHANNEL'
  group_id TEXT,
  m3u_url TEXT NOT NULL,
  cover_url TEXT,
  description TEXT,
  season INTEGER,
  episode INTEGER,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Tabela de Configurações do Bot
CREATE TABLE IF NOT EXISTS bot_configs (
  id TEXT PRIMARY KEY DEFAULT 'main',
  bot_token TEXT,
  welcome_message TEXT,
  support_link TEXT,
  last_m3u_update TIMESTAMP WITH TIME ZONE,
  is_active BOOLEAN DEFAULT false
);

-- Tabela de Histórico de Buscas
CREATE TABLE IF NOT EXISTS search_history (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id TEXT,
  query TEXT,
  results_count INTEGER DEFAULT 0,
  timestamp TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_contents_type ON contents(type);
CREATE INDEX IF NOT EXISTS idx_contents_title ON contents(title);`;

export function ReferenceSqlView({ uid }: { uid?: string }) {
  const [copied, setCopied] = useState(false);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const webhookEndpoint = `${origin}/api/telegram/webhook/${uid || '{ownerId}'}`;

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(CORRECTED_SQL_SCHEMA);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="space-y-6">
      <section className="bg-[#121826] border border-slate-800/90 rounded-xl p-6 space-y-4">
        <div>
          <h2 className="text-lg font-semibold text-white">API & Webhook do Servidor</h2>
          <p className="text-xs text-slate-400 mt-1">
            Endpoints integrados em execução no servidor Node.js/Express para importação M3U e Bot do Telegram.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-4 bg-[#0B0F17] border border-slate-800 rounded-lg space-y-1.5">
            <div className="text-xs font-medium text-slate-400">Importação M3U (POST)</div>
            <code className="block text-xs font-mono text-sky-300 break-all">
              {origin}/api/m3u/fetch
            </code>
            <p className="text-xs text-slate-500">
              Aceita <code className="font-mono">url</code>, <code className="font-mono">username</code> e{' '}
              <code className="font-mono">password</code> com proteção de rede integrada.
            </p>
          </div>

          <div className="p-4 bg-[#0B0F17] border border-slate-800 rounded-lg space-y-1.5">
            <div className="text-xs font-medium text-slate-400">Webhook Telegram (POST)</div>
            <code className="block text-xs font-mono text-emerald-300 break-all">
              {webhookEndpoint}
            </code>
            <p className="text-xs text-slate-500">
              Processa <code className="font-mono">/start</code>, <code className="font-mono">/help</code>,{' '}
              <code className="font-mono">/search</code> e botões inline automaticamente.
            </p>
          </div>
        </div>
      </section>

      <section className="bg-[#121826] border border-slate-800/90 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-white">Esquema SQL Corrigido (PostgreSQL)</h3>
            <p className="text-xs text-slate-400 mt-0.5">
              DDL revisado com <code className="font-mono text-sky-300">TIMESTAMP WITH TIME ZONE</code> e restrição <code className="font-mono text-sky-300">UNIQUE</code> para upsert por título.
            </p>
          </div>
          <button
            type="button"
            onClick={handleCopySql}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-700 hover:border-slate-600 text-slate-200 rounded-lg transition-colors whitespace-nowrap"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'SQL Copiado' : 'Copiar SQL'}
          </button>
        </div>

        <pre className="p-4 bg-[#0B0F17] border border-slate-800 rounded-lg text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed">
          {CORRECTED_SQL_SCHEMA}
        </pre>
      </section>
    </div>
  );
}
