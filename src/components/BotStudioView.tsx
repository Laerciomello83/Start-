import { useEffect, useRef, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Play,
  Save,
  Send,
  ShieldCheck,
  Square,
  Webhook,
} from 'lucide-react';
import { processTelegramUpdate } from '../lib/botEngine';
import { authFetch } from '../lib/firebase';
import { maskBotToken, validateBotConfigInput } from '../lib/validation';
import type {
  BotConfig,
  ContentItem,
  ServerEnvStatus,
  SimulatorChatMessage,
  TelegramBotReply,
  TelegramInlineButton,
} from '../types/catalog';

interface BotStudioViewProps {
  isAuthenticated: boolean;
  config: BotConfig;
  catalog: ContentItem[];
  serverCatalogTotal?: number;
  envStatus?: ServerEnvStatus | null;
  onSaveConfig: (next: BotConfig) => Promise<void>;
  onRecordSimulatedSearch: (query: string, resultsCount: number) => Promise<void>;
  onRecordContentAccess?: (item: ContentItem) => Promise<void>;
}

export function BotStudioView({
  isAuthenticated,
  config,
  catalog,
  serverCatalogTotal = 0,
  envStatus,
  onSaveConfig,
  onRecordSimulatedSearch,
  onRecordContentAccess,
}: BotStudioViewProps) {
  const [botName, setBotName] = useState(config.bot_name || envStatus?.botName || '');
  const [botToken, setBotToken] = useState(config.bot_token);
  const [welcomeMessage, setWelcomeMessage] = useState(config.welcome_message);
  const [supportLink, setSupportLink] = useState(config.support_link);
  const [dnsPrimary, setDnsPrimary] = useState(config.dns_primary || envStatus?.dnsPrimary || '');
  const [dnsSecondary, setDnsSecondary] = useState(config.dns_secondary || envStatus?.dnsSecondary || '');
  const [epgUrl, setEpgUrl] = useState(config.epg_url || envStatus?.epgUrl || '');
  const [apiSource, setApiSource] = useState(config.api_source || envStatus?.apiSource || '');
  const [isActive, setIsActive] = useState(config.is_active);
  const [showToken, setShowToken] = useState(false);

  const [saving, setSaving] = useState(false);
  const [configError, setConfigError] = useState<string | null>(null);
  const [configSuccess, setConfigSuccess] = useState<string | null>(null);

  // Live Telegram Server Runner states (when authenticated)
  const [verifying, setVerifying] = useState(false);
  const [verifiedBotName, setVerifiedBotName] = useState<string | null>(null);
  const [isPolling, setIsPolling] = useState(false);
  const [pollingBusy, setPollingBusy] = useState(false);
  const [webhookUrl, setWebhookUrl] = useState<string | null>(null);
  const [runnerMsg, setRunnerMsg] = useState<string | null>(null);
  const [runtimeError, setRuntimeError] = useState<string | null>(null);

  // Interactive Simulator state
  const [simInput, setSimInput] = useState('');
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const [messages, setMessages] = useState<SimulatorChatMessage[]>(() => {
    const initialReply = processTelegramUpdate({
      text: '/start',
      config,
      catalog,
    });
    return [
      {
        id: 'sim-welcome',
        sender: 'bot',
        text: initialReply.text,
        timestamp: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
        buttons: initialReply.buttons,
      },
    ];
  });

  useEffect(() => {
    setBotName(config.bot_name || envStatus?.botName || '');
    setBotToken(config.bot_token);
    setWelcomeMessage(config.welcome_message || envStatus?.welcomeMessage || '');
    setSupportLink(config.support_link);
    setDnsPrimary(config.dns_primary || envStatus?.dnsPrimary || '');
    setDnsSecondary(config.dns_secondary || envStatus?.dnsSecondary || '');
    setEpgUrl(config.epg_url || envStatus?.epgUrl || '');
    setApiSource(config.api_source || envStatus?.apiSource || '');
    setIsActive(config.is_active);
  }, [config, envStatus]);

  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [messages]);

  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;
    const pollStatus = () => {
      authFetch('/api/bot/status')
        .then((res) => (res.ok ? res.json() : null))
        .then(
          (
            data: {
              isPolling?: boolean;
              botUsername?: string | null;
              webhookUrl?: string | null;
              lastError?: string | null;
            } | null,
          ) => {
            if (!data || cancelled) return;
            setIsPolling(Boolean(data.isPolling));
            if (data.botUsername) setVerifiedBotName(`@${data.botUsername}`);
            if (data.webhookUrl) setWebhookUrl(data.webhookUrl);
            setRuntimeError(data.lastError || null);
          },
        )
        .catch(() => {});
    };

    pollStatus();
    const timer = setInterval(pollStatus, 5000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [isAuthenticated]);

  const draftConfig: BotConfig = {
    ...config,
    bot_name: botName.trim(),
    bot_token: botToken.trim(),
    welcome_message: welcomeMessage.trim(),
    support_link: supportLink.trim(),
    dns_primary: dnsPrimary.trim(),
    dns_secondary: dnsSecondary.trim(),
    epg_url: epgUrl.trim(),
    api_source: apiSource.trim(),
    is_active: isActive,
  };

  const hasAvailableToken = Boolean(botToken.trim() || envStatus?.hasBotToken);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setConfigError(null);
    setConfigSuccess(null);

    const validationError = validateBotConfigInput({
      bot_name: botName,
      bot_token: botToken,
      welcome_message: welcomeMessage,
      support_link: supportLink,
      dns_primary: dnsPrimary,
      dns_secondary: dnsSecondary,
      epg_url: epgUrl,
      api_source: apiSource,
    });
    if (validationError) {
      setConfigError(validationError);
      return;
    }

    setSaving(true);
    try {
      await onSaveConfig(draftConfig);
      setConfigSuccess('Configurações do Bot salvas com sucesso.');
    } catch (err: unknown) {
      setConfigError(err instanceof Error ? err.message : 'Erro ao salvar configurações.');
    } finally {
      setSaving(false);
    }
  };

  const handleVerifyToken = async () => {
    setConfigError(null);
    setRunnerMsg(null);
    if (!hasAvailableToken) {
      setConfigError('Informe o Token do BotFather para validar.');
      return;
    }
    setVerifying(true);
    try {
      const res = await authFetch('/api/bot/verify-token', {
        method: 'POST',
        body: JSON.stringify({ bot_token: botToken.trim() }),
      });
      const data = (await res.json()) as {
        error?: string;
        bot?: { username: string; first_name: string };
      };
      if (!res.ok || !data.bot) {
        throw new Error(data.error || 'Token inválido.');
      }
      setVerifiedBotName(`@${data.bot.username}`);
      setRunnerMsg(`Bot validado: ${data.bot.first_name} (@${data.bot.username}).`);
    } catch (err: unknown) {
      setConfigError(err instanceof Error ? err.message : 'Erro ao validar token.');
    } finally {
      setVerifying(false);
    }
  };

  const handleTogglePolling = async () => {
    setConfigError(null);
    setRuntimeError(null);
    setRunnerMsg(null);
    if (!isPolling && !hasAvailableToken) {
      setConfigError('Informe o Token do @BotFather antes de conectar o bot.');
      return;
    }

    setPollingBusy(true);
    try {
      if (isPolling) {
        const res = await authFetch('/api/bot/polling/stop', { method: 'POST' });
        if (!res.ok) throw new Error('Falha ao parar polling.');
        setIsPolling(false);
        setIsActive(false);
        await onSaveConfig({ ...draftConfig, is_active: false }).catch(() => {});
        setRunnerMsg('Polling encerrado.');
      } else {
        const safeWelcome =
          draftConfig.welcome_message ||
          'Bem-vindo ao nosso catálogo! Digite o nome de um filme, série, dorama ou canal.';
        const activeConfig: BotConfig = {
          ...draftConfig,
          welcome_message: safeWelcome,
          is_active: true,
        };
        if (!draftConfig.welcome_message) setWelcomeMessage(safeWelcome);
        await onSaveConfig(activeConfig);
        setIsActive(true);
        const res = await authFetch('/api/bot/polling/start', {
          method: 'POST',
          body: JSON.stringify({
            config: activeConfig,
            catalog,
          }),
        });
        const data = (await res.json()) as { error?: string; botUsername?: string };
        if (!res.ok) throw new Error(data.error || 'Falha ao iniciar bot.');
        setIsPolling(true);
        if (data.botUsername) setVerifiedBotName(`@${data.botUsername}`);
        setRunnerMsg('Bot conectado ao Telegram via Polling em tempo real.');
      }
    } catch (err: unknown) {
      setConfigError(err instanceof Error ? err.message : 'Erro ao controlar bot.');
    } finally {
      setPollingBusy(false);
    }
  };

  const handleSetupWebhook = async () => {
    setConfigError(null);
    setRunnerMsg(null);
    setPollingBusy(true);
    try {
      await onSaveConfig({ ...draftConfig, is_active: true });
      await authFetch('/api/bot/sync', {
        method: 'POST',
        body: JSON.stringify({ config: { ...draftConfig, is_active: true }, catalog }),
      });
      const res = await authFetch('/api/bot/webhook/setup', { method: 'POST' });
      const data = (await res.json()) as { error?: string; webhookUrl?: string };
      if (!res.ok) throw new Error(data.error || 'Falha ao registrar webhook.');
      setIsPolling(false);
      if (data.webhookUrl) setWebhookUrl(data.webhookUrl);
      setRunnerMsg(`Webhook registrado no Telegram: ${data.webhookUrl}`);
    } catch (err: unknown) {
      setConfigError(err instanceof Error ? err.message : 'Erro ao configurar webhook.');
    } finally {
      setPollingBusy(false);
    }
  };

  const dispatchSimulatorInput = async (input: { text?: string; callbackData?: string; label?: string }) => {
    const userDisplay = input.label || input.text || input.callbackData || '';
    if (!userDisplay.trim()) return;

    const nowTime = new Date().toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
    });

    const userMsg: SimulatorChatMessage = {
      id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      sender: 'user',
      text: userDisplay,
      timestamp: nowTime,
    };

    let reply: TelegramBotReply | null = null;
    if (serverCatalogTotal > 0) {
      try {
        const fetcher = isAuthenticated ? authFetch : fetch;
        const res = await fetcher('/api/bot/simulate', {
          method: 'POST',
          headers: isAuthenticated ? undefined : { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: input.text,
            callbackData: input.callbackData,
            config: draftConfig,
          }),
        });
        if (res.ok) {
          reply = (await res.json()) as TelegramBotReply;
        }
      } catch {
        // Fallback to local simulator below
      }
    }

    if (!reply) {
      reply = processTelegramUpdate({
        text: input.text,
        callbackData: input.callbackData,
        config: draftConfig,
        catalog,
        enforceActiveFlag: false,
      });
    }

    const botMsg: SimulatorChatMessage = {
      id: `b-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      sender: 'bot',
      text: reply.text,
      timestamp: nowTime,
      buttons: reply.buttons,
    };

    setMessages((prev) => [...prev, userMsg, botMsg]);

    if (reply.searchLog) {
      await onRecordSimulatedSearch(reply.searchLog.query, reply.searchLog.results_count).catch(
        () => {},
      );
    }
    if (reply.accessedItem && onRecordContentAccess) {
      await onRecordContentAccess(reply.accessedItem).catch(() => {});
    }
  };

  const handleSimSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = simInput.trim();
    if (!val) return;
    setSimInput('');
    await dispatchSimulatorInput({ text: val });
  };

  const handleSimButton = async (btn: TelegramInlineButton) => {
    if (btn.url) {
      setMessages((prev) => [
        ...prev,
        {
          id: `b-url-${Date.now()}`,
          sender: 'bot',
          text: `Link externo configurado: ${btn.url}`,
          timestamp: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
      return;
    }
    if (btn.callback_data) {
      await dispatchSimulatorInput({
        callbackData: btn.callback_data,
        label: btn.text,
      });
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
      {/* Left: Bot Configuration & Live Runner */}
      <section className="xl:col-span-6 bg-[#121826] border border-slate-800/90 rounded-xl p-6 flex flex-col justify-between space-y-6">
        <form onSubmit={handleSave} className="space-y-5">
          <div className="flex items-center justify-between border-b border-slate-800/80 pb-4">
            <div>
              <h2 className="text-lg font-semibold text-white">Configuração do Bot Telegram</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Gerencie token do BotFather, mensagem de boas-vindas e estado ativo.
              </p>
            </div>
            <div className="flex items-center gap-2.5">
              <span className={`text-xs font-medium ${isActive ? 'text-emerald-400' : 'text-amber-400'}`}>
                {isActive ? 'Ativo' : 'Pausado'}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={isActive}
                aria-label="Ativar ou pausar bot"
                onClick={() => setIsActive((v) => !v)}
                className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                  isActive ? 'bg-emerald-600' : 'bg-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                    isActive ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          </div>

          {isAuthenticated && (
            <div
              className={`p-3 rounded-lg border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs ${
                isPolling
                  ? 'bg-emerald-950/40 border-emerald-800/70 text-emerald-200'
                  : 'bg-[#0B0F17] border-slate-800 text-slate-300'
              }`}
            >
              <div className="space-y-0.5">
                <div className="font-medium text-white">
                  {isPolling
                    ? `Bot online no Telegram${verifiedBotName ? ` (${verifiedBotName})` : ''}`
                    : 'Bot desconectado no Telegram'}
                </div>
                <p className="text-[11px] text-slate-400">
                  {isPolling
                    ? 'Ouvindo mensagens em tempo real via Polling.'
                    : 'Cole o Token do @BotFather e toque em "Conectar Bot Ao Vivo" para responder no Telegram.'}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {isPolling && verifiedBotName && (
                  <a
                    href={`https://t.me/${verifiedBotName.replace(/^@/, '')}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-emerald-700/60 hover:bg-emerald-700 text-white rounded-md transition-colors whitespace-nowrap"
                  >
                    Abrir no Telegram
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
                {!isPolling && hasAvailableToken && (
                  <button
                    type="button"
                    disabled={pollingBusy}
                    onClick={handleTogglePolling}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-md transition-colors whitespace-nowrap"
                  >
                    {pollingBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                    Conectar Bot Ao Vivo
                  </button>
                )}
              </div>
            </div>
          )}

          {(configError || runtimeError) && (
            <div role="alert" className="p-3 text-xs text-rose-200 bg-rose-950/60 border border-rose-800/80 rounded-lg">
              {configError || runtimeError}
            </div>
          )}

          {configSuccess && (
            <div role="status" className="p-3 text-xs text-emerald-200 bg-emerald-950/60 border border-emerald-800/80 rounded-lg flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>{configSuccess}</span>
            </div>
          )}

          {runnerMsg && (
            <div role="status" className="p-3 text-xs text-sky-200 bg-sky-950/60 border border-sky-800/80 rounded-lg">
              {runnerMsg}
            </div>
          )}

          <div>
            <label htmlFor="bot-name-input" className="block text-xs font-medium text-slate-300 mb-1.5">
              Nome do Bot (BOT_NAME)
            </label>
            <input
              id="bot-name-input"
              type="text"
              value={botName}
              onChange={(e) => setBotName(e.target.value)}
              placeholder="MagicHW Bot"
              className="w-full px-3 py-2 text-sm bg-[#0B0F17] border border-slate-800 rounded-lg text-white placeholder:text-slate-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="bot-token-input" className="text-xs font-medium text-slate-300">
                Bot Token (TELEGRAM_BOT_TOKEN)
              </label>
              {botToken && !showToken && (
                <span className="text-xs font-mono text-slate-500">
                  {maskBotToken(botToken)}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <input
                  id="bot-token-input"
                  type={showToken ? 'text' : 'password'}
                  value={botToken}
                  onChange={(e) => setBotToken(e.target.value)}
                  placeholder={
                    envStatus?.hasBotToken
                      ? 'Token configurado via variável TELEGRAM_BOT_TOKEN do servidor'
                      : '123456789:ABCdefGHIjklMNOpqrsTUVwxyz'
                  }
                  className="w-full pl-3 pr-10 py-2 text-sm font-mono bg-[#0B0F17] border border-slate-800 rounded-lg text-white placeholder:text-slate-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                />
                <button
                  type="button"
                  onClick={() => setShowToken((v) => !v)}
                  aria-label={showToken ? 'Ocultar token' : 'Mostrar token'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                >
                  {showToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {isAuthenticated && (
                <button
                  type="button"
                  disabled={verifying || !hasAvailableToken}
                  onClick={handleVerifyToken}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-700 hover:border-slate-600 disabled:opacity-50 text-slate-200 rounded-lg transition-colors whitespace-nowrap"
                >
                  {verifying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                  Validar
                </button>
              )}
            </div>
            {envStatus?.hasBotToken && !botToken.trim() && (
              <p className="mt-1.5 text-xs text-sky-400">
                Variável TELEGRAM_BOT_TOKEN detectada no servidor.
              </p>
            )}
            {verifiedBotName && (
              <p className="mt-1.5 text-xs text-emerald-400 font-mono">
                Bot verificado: {verifiedBotName}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="welcome-message-input" className="block text-xs font-medium text-slate-300 mb-1.5">
              Mensagem de Boas-Vindas (/start) *
            </label>
            <textarea
              id="welcome-message-input"
              required
              rows={3}
              value={welcomeMessage}
              onChange={(e) => setWelcomeMessage(e.target.value)}
              placeholder="Bem-vindo ao nosso catálogo! Digite o nome de um filme ou série."
              className="w-full px-3 py-2 text-sm bg-[#0B0F17] border border-slate-800 rounded-lg text-white placeholder:text-slate-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
            />
          </div>

          <div>
            <label htmlFor="support-link-input" className="block text-xs font-medium text-slate-300 mb-1.5">
              Link de Suporte (Telegram ou WhatsApp)
            </label>
            <input
              id="support-link-input"
              type="url"
              value={supportLink}
              onChange={(e) => setSupportLink(e.target.value)}
              placeholder="https://t.me/seu_suporte"
              className="w-full px-3 py-2 text-sm font-mono bg-[#0B0F17] border border-slate-800 rounded-lg text-white placeholder:text-slate-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div>
              <label htmlFor="dns-primary-input" className="block text-xs font-medium text-slate-300 mb-1.5">
                DNS Primário (DNS_PRIMARY)
              </label>
              <input
                id="dns-primary-input"
                type="text"
                value={dnsPrimary}
                onChange={(e) => setDnsPrimary(e.target.value)}
                placeholder="dns1.exemplo.com"
                className="w-full px-3 py-2 text-sm font-mono bg-[#0B0F17] border border-slate-800 rounded-lg text-white placeholder:text-slate-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
              />
            </div>
            <div>
              <label htmlFor="dns-secondary-input" className="block text-xs font-medium text-slate-300 mb-1.5">
                DNS Secundário (DNS_SECONDARY)
              </label>
              <input
                id="dns-secondary-input"
                type="text"
                value={dnsSecondary}
                onChange={(e) => setDnsSecondary(e.target.value)}
                placeholder="dns2.exemplo.com"
                className="w-full px-3 py-2 text-sm font-mono bg-[#0B0F17] border border-slate-800 rounded-lg text-white placeholder:text-slate-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
              />
            </div>
            <div>
              <label htmlFor="epg-url-input" className="block text-xs font-medium text-slate-300 mb-1.5">
                URL Guia EPG (EPG_URL)
              </label>
              <input
                id="epg-url-input"
                type="url"
                value={epgUrl}
                onChange={(e) => setEpgUrl(e.target.value)}
                placeholder="https://epg.exemplo.com/guide.xml"
                className="w-full px-3 py-2 text-sm font-mono bg-[#0B0F17] border border-slate-800 rounded-lg text-white placeholder:text-slate-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
              />
            </div>
            <div>
              <label htmlFor="api-source-input" className="block text-xs font-medium text-slate-300 mb-1.5">
                API Source (API_SOURCE)
              </label>
              <input
                id="api-source-input"
                type="url"
                value={apiSource}
                onChange={(e) => setApiSource(e.target.value)}
                placeholder="https://api.exemplo.com"
                className="w-full px-3 py-2 text-sm font-mono bg-[#0B0F17] border border-slate-800 rounded-lg text-white placeholder:text-slate-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800/80">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white rounded-lg transition-colors whitespace-nowrap"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              {saving ? 'Salvando...' : 'Salvar Configurações'}
            </button>

            {isAuthenticated ? (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={pollingBusy || !hasAvailableToken}
                  onClick={handleTogglePolling}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                    isPolling
                      ? 'bg-rose-600 hover:bg-rose-500 text-white'
                      : 'bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white'
                  }`}
                >
                  {isPolling ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  {isPolling ? 'Parar Polling' : 'Conectar Bot Ao Vivo'}
                </button>
                <button
                  type="button"
                  disabled={pollingBusy || !hasAvailableToken}
                  onClick={handleSetupWebhook}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-slate-700 hover:border-slate-600 disabled:opacity-50 text-slate-200 rounded-lg transition-colors whitespace-nowrap"
                >
                  <Webhook className="w-3.5 h-3.5" />
                  Ativar Webhook
                </button>
              </div>
            ) : (
              <span className="text-xs text-slate-400">
                Entre com Google no topo para conectar o bot real no Telegram.
              </span>
            )}
          </div>

          {webhookUrl && (
            <div className="p-3 bg-[#0B0F17] border border-slate-800 rounded-lg space-y-1">
              <div className="text-xs font-medium text-slate-400">Endpoint Webhook</div>
              <code className="block text-xs font-mono text-sky-300 break-all">{webhookUrl}</code>
            </div>
          )}
        </form>
      </section>

      {/* Right: Interactive Telegram Chat Simulator */}
      <section className="xl:col-span-6 bg-[#121826] border border-slate-800/90 rounded-xl flex flex-col overflow-hidden min-h-[540px]">
        <div className="px-5 py-4 border-b border-slate-800/80 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Bot className="w-5 h-5 text-sky-400" />
            <div>
              <h3 className="text-sm font-semibold text-white">Simulador de Comandos Telegram</h3>
              <p className="text-xs text-slate-400">
                Testa em tempo real sobre os {(catalog.length + serverCatalogTotal).toLocaleString('pt-BR')} itens do catálogo e registra buscas no histórico.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => dispatchSimulatorInput({ text: '/start' })}
            className="px-2.5 py-1 text-xs font-mono text-sky-400 hover:text-sky-300 border border-slate-800 rounded-md transition-colors"
          >
            /start
          </button>
        </div>

        <div ref={chatScrollRef} className="flex-1 p-4 space-y-3 overflow-y-auto bg-[#0B0F17] max-h-[420px]">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${msg.sender === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[88%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap break-words ${
                  msg.sender === 'user'
                    ? 'bg-sky-600 text-white'
                    : 'bg-[#161F30] border border-slate-800 text-slate-100'
                }`}
              >
                {msg.text}
                <div
                  className={`mt-1 text-[10px] font-mono tabular-nums text-right ${
                    msg.sender === 'user' ? 'text-sky-100/80' : 'text-slate-500'
                  }`}
                >
                  {msg.timestamp}
                </div>
              </div>

              {msg.sender === 'bot' && msg.buttons && msg.buttons.length > 0 && (
                <div className="mt-1.5 flex flex-col gap-1 max-w-[88%] w-full">
                  {msg.buttons.map((row, rowIdx) => (
                    <div key={rowIdx} className="flex gap-1">
                      {row.map((btn, btnIdx) => (
                        <button
                          key={btnIdx}
                          type="button"
                          onClick={() => handleSimButton(btn)}
                          className="flex-1 px-2.5 py-1.5 text-xs font-medium bg-[#182235] hover:bg-slate-700/80 border border-slate-700/80 text-sky-300 rounded-lg transition-colors truncate"
                        >
                          {btn.text}
                        </button>
                      ))}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>

        <div className="p-3 bg-[#121826] border-t border-slate-800/80 space-y-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {['/start', '/help', '/epg', '/search matrix', '/doramas', '/canais'].map((cmd) => (
              <button
                key={cmd}
                type="button"
                onClick={() => dispatchSimulatorInput({ text: cmd })}
                className="px-2.5 py-1 text-xs font-mono bg-[#0B0F17] hover:bg-slate-800 border border-slate-800 text-slate-300 rounded-md transition-colors whitespace-nowrap"
              >
                {cmd}
              </button>
            ))}
          </div>

          <form onSubmit={handleSimSubmit} className="flex items-center gap-2">
            <label htmlFor="telegram-sim-input" className="sr-only">
              Enviar mensagem ou comando para o simulador
            </label>
            <input
              id="telegram-sim-input"
              type="text"
              value={simInput}
              onChange={(e) => setSimInput(e.target.value)}
              placeholder="Digite /search nome ou qualquer título..."
              className="flex-1 px-3 py-2 text-sm bg-[#0B0F17] border border-slate-800 rounded-lg text-white placeholder:text-slate-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
            />
            <button
              type="submit"
              aria-label="Enviar mensagem no simulador"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-sky-600 hover:bg-sky-500 text-white rounded-lg transition-colors whitespace-nowrap"
            >
              <Send className="w-4 h-4" />
              Enviar
            </button>
          </form>
        </div>
      </section>
    </div>
  );
}
