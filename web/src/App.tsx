import { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Check,
  Lock,
  MessageSquare,
  Play,
  Send,
  Sparkles,
  Square,
  Trash2,
  Unlock,
} from 'lucide-react';
import type {
  AgentPublicState,
  AIProviderName,
  BrowserChannel,
  DraftReply,
  ReplyMode,
} from './types';

export function App() {
  const [state, setState] = useState<AgentPublicState | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Editable config form state
  const [targetChatUrl, setTargetChatUrl] = useState('');
  const [aiProvider, setAiProvider] = useState<AIProviderName>('gemini');
  const [geminiModel, setGeminiModel] = useState('gemini-3.5-flash-lite');
  const [claudeModel, setClaudeModel] = useState('claude-3-5-sonnet-latest');
  const [replyMode, setReplyMode] = useState<ReplyMode>('approval');
  const [systemPrompt, setSystemPrompt] = useState('');
  const [debounceMs, setDebounceMs] = useState(1800);
  const [includeAiNote, setIncludeAiNote] = useState(false);
  const [aiNoteText, setAiNoteText] = useState('[AI-generated response]');
  const [browserChannel, setBrowserChannel] = useState<BrowserChannel>('chrome');
  const [geminiApiKey, setGeminiApiKey] = useState('');
  const [anthropicApiKey, setAnthropicApiKey] = useState('');

  // Draft edits and AI test
  const [draftEdits, setDraftEdits] = useState<Record<string, string>>({});
  const [testPrompt, setTestPrompt] = useState('');
  const [testResult, setTestResult] = useState<string | null>(null);
  const [availableGeminiModels, setAvailableGeminiModels] = useState<string[]>([]);
  const formSyncedRef = useRef(false);

  useEffect(() => {
    let disposed = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | undefined;

    const syncForm = (data: AgentPublicState) => {
      if (!formSyncedRef.current) {
        setTargetChatUrl(data.config.targetChatUrl);
        setAiProvider(data.config.aiProvider);
        setGeminiModel(data.config.geminiModel);
        setClaudeModel(data.config.claudeModel);
        setReplyMode(data.config.replyMode);
        setSystemPrompt(data.config.systemPrompt);
        setDebounceMs(data.config.debounceMs);
        setIncludeAiNote(data.config.includeAiNote);
        setAiNoteText(data.config.aiNoteText);
        setBrowserChannel(data.config.browserChannel);
        formSyncedRef.current = true;
      }
    };

    fetch('/api/state')
      .then((r) => r.json())
      .then((data: AgentPublicState) => {
        if (!disposed) {
          setState(data);
          syncForm(data);
        }
      })
      .catch(() => {
        if (!disposed) {
          setErrorBanner('Cannot reach backend server on port 3001.');
        }
      });

    const connectWs = () => {
      if (disposed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${protocol}//${window.location.host}/ws`);

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data) as { type: string; data: AgentPublicState };
          if (msg.type === 'state') {
            setState(msg.data);
            syncForm(msg.data);
          }
        } catch {
          // Ignore malformed messages
        }
      };

      ws.onclose = () => {
        if (!disposed) {
          reconnectTimer = window.setTimeout(connectWs, 2000);
        }
      };
    };

    // Delay initial WS connect slightly so React StrictMode's dev unmount
    // doesn't abort a socket mid-handshake (which triggers Vite's ECONNABORTED log).
    const initialConnectTimer = window.setTimeout(connectWs, 60);

    return () => {
      disposed = true;
      window.clearTimeout(initialConnectTimer);
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        ws.close();
      }
    };
  }, []);

  const saveConfig = async () => {
    setErrorBanner(null);
    setBusy(true);
    try {
      const res = await fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetChatUrl,
          aiProvider,
          geminiModel,
          claudeModel,
          replyMode,
          systemPrompt,
          debounceMs: Number(debounceMs),
          includeAiNote,
          aiNoteText,
          browserChannel,
          ...(geminiApiKey.trim() ? { geminiApiKey: geminiApiKey.trim() } : {}),
          ...(anthropicApiKey.trim() ? { anthropicApiKey: anthropicApiKey.trim() } : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error?.message || JSON.stringify(json.error) || 'Failed to save config');
      }
      setGeminiApiKey('');
      setAnthropicApiKey('');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to save config');
    } finally {
      setBusy(false);
    }
  };

  const startAgent = async () => {
    setErrorBanner(null);
    await saveConfig();
    setBusy(true);
    try {
      const res = await fetch('/api/agent/start', { method: 'POST' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to start agent');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to start agent');
    } finally {
      setBusy(false);
    }
  };

  const stopAgent = async () => {
    setErrorBanner(null);
    setBusy(true);
    try {
      await fetch('/api/agent/stop', { method: 'POST' });
    } finally {
      setBusy(false);
    }
  };

  const sendDraft = async (draft: DraftReply) => {
    setErrorBanner(null);
    const text = draftEdits[draft.id] ?? draft.constructedReply;
    try {
      const res = await fetch(`/api/drafts/${draft.id}/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to send draft');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to send draft');
    }
  };

  const discardDraft = async (id: string) => {
    await fetch(`/api/drafts/${id}/discard`, { method: 'POST' });
  };

  const loadGeminiModels = async () => {
    setErrorBanner(null);
    try {
      await saveConfig();
      const res = await fetch('/api/models/gemini');
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to load Gemini models');
      setAvailableGeminiModels(json.models ?? []);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to load Gemini models');
    }
  };

  const runTestAI = async () => {
    if (!testPrompt.trim()) return;
    setErrorBanner(null);
    setTestResult('Generating...');
    try {
      await saveConfig();
      const res = await fetch('/api/test-ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: testPrompt }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'AI test failed');
      setTestResult(json.reply);
    } catch (err) {
      setTestResult(null);
      setErrorBanner(err instanceof Error ? err.message : 'AI test failed');
    }
  };

  const isRunning = state && state.status !== 'idle' && state.status !== 'error';

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="title-group">
          <h1>
            <Bot size={22} /> Messenger Single-Chat AI Agent
          </h1>
          <p>{state?.statusDetail ?? 'Connecting to backend...'}</p>
        </div>

        <div className="controls">
          <span className={`status-badge status-${state?.status ?? 'idle'}`}>
            {state?.status ?? 'idle'}
          </span>

          {!isRunning ? (
            <button className="btn btn-primary" onClick={startAgent} disabled={busy}>
              <Play size={16} /> Start Playwright Agent
            </button>
          ) : (
            <button className="btn btn-danger" onClick={stopAgent} disabled={busy}>
              <Square size={16} /> Stop Agent
            </button>
          )}
        </div>
      </header>

      {errorBanner && <div className="alert-banner" style={{ marginBottom: 16 }}>{errorBanner}</div>}

      <div className="grid">
        {/* Left Column: Strict Chat Lock & AI Configuration */}
        <section className="card">
          <h2 className="card-title">
            <span>Strict Chat Lock & AI</span>
            {state?.config.lockedThreadId ? (
              <span className="lock-pill">
                <Lock size={12} /> Thread: {state.config.lockedThreadId}
              </span>
            ) : (
              <span className="lock-pill missing">
                <Unlock size={12} /> Not Locked
              </span>
            )}
          </h2>

          <div className="field">
            <label>Target Messenger Chat URL (Strict Single-Chat Only)</label>
            <input
              type="url"
              placeholder="https://www.messenger.com/t/100012345678901"
              value={targetChatUrl}
              onChange={(e) => setTargetChatUrl(e.target.value)}
            />
          </div>

          <div className="field">
            <label>AI Provider</label>
            <select
              value={aiProvider}
              onChange={(e) => setAiProvider(e.target.value as AIProviderName)}
            >
              <option value="gemini">Google Gemini</option>
              <option value="claude">Anthropic Claude</option>
            </select>
          </div>

          {aiProvider === 'gemini' ? (
            <>
              <div className="field">
                <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>Gemini Model</span>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ padding: '2px 8px', fontSize: '0.72rem' }}
                    onClick={loadGeminiModels}
                  >
                    Fetch Models
                  </button>
                </label>
                <input
                  list="gemini-models-list"
                  value={geminiModel}
                  onChange={(e) => setGeminiModel(e.target.value)}
                />
                <datalist id="gemini-models-list">
                  {availableGeminiModels.map((m) => (
                    <option key={m} value={m} />
                  ))}
                </datalist>
              </div>
              <div className="field">
                <label>
                  Gemini API Key {state?.hasGeminiKey ? '(Configured)' : '(Missing)'}
                </label>
                <input
                  type="password"
                  placeholder={state?.hasGeminiKey ? '•••••••••••• (leave blank to keep)' : 'AIza...'}
                  value={geminiApiKey}
                  onChange={(e) => setGeminiApiKey(e.target.value)}
                />
              </div>
            </>
          ) : (
            <>
              <div className="field">
                <label>Claude Model</label>
                <input value={claudeModel} onChange={(e) => setClaudeModel(e.target.value)} />
              </div>
              <div className="field">
                <label>
                  Anthropic API Key {state?.hasClaudeKey ? '(Configured)' : '(Missing)'}
                </label>
                <input
                  type="password"
                  placeholder={state?.hasClaudeKey ? '•••••••••••• (leave blank to keep)' : 'sk-ant-...'}
                  value={anthropicApiKey}
                  onChange={(e) => setAnthropicApiKey(e.target.value)}
                />
              </div>
            </>
          )}

          <div className="field">
            <label>Browser</label>
            <select
              value={browserChannel}
              onChange={(e) => setBrowserChannel(e.target.value as BrowserChannel)}
            >
              <option value="chrome">Google Chrome (Installed)</option>
              <option value="chromium">Playwright Chromium</option>
            </select>
          </div>

          <div className="field">
            <label>Reply Mode</label>
            <select value={replyMode} onChange={(e) => setReplyMode(e.target.value as ReplyMode)}>
              <option value="approval">Approval / Draft Mode (Review before sending)</option>
              <option value="auto">Auto-Reply Mode (Send immediately)</option>
            </select>
          </div>

          <div className="field">
            <label>Debounce Window (ms)</label>
            <input
              type="number"
              min={300}
              max={15000}
              value={debounceMs}
              onChange={(e) => setDebounceMs(Number(e.target.value))}
            />
          </div>

          <div className="field">
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
              <input
                type="checkbox"
                style={{ width: 'auto' }}
                checked={includeAiNote}
                onChange={(e) => setIncludeAiNote(e.target.checked)}
              />
              Note that reply is AI-generated
            </label>
            {includeAiNote && (
              <input
                value={aiNoteText}
                placeholder="[AI-generated response]"
                onChange={(e) => setAiNoteText(e.target.value)}
              />
            )}
          </div>

          <div className="field">
            <label>System Prompt / Persona</label>
            <textarea value={systemPrompt} onChange={(e) => setSystemPrompt(e.target.value)} />
          </div>

          <button className="btn btn-secondary" onClick={saveConfig} disabled={busy}>
            <Check size={16} /> Save Configuration
          </button>

          <hr style={{ borderColor: 'var(--border)', width: '100%', margin: '4px 0' }} />

          <div className="field">
            <label>Quick AI Test (No Messenger Needed)</label>
            <input
              placeholder="Simulate an incoming message..."
              value={testPrompt}
              onChange={(e) => setTestPrompt(e.target.value)}
            />
          </div>
          <button className="btn btn-secondary" onClick={runTestAI}>
            <Sparkles size={16} /> Test AI Response
          </button>
          {testResult && (
            <div className="draft-card" style={{ whiteSpace: 'pre-wrap', fontSize: '0.84rem' }}>
              {testResult}
            </div>
          )}
        </section>

        {/* Right Column: Live Chat, Drafts & Logs */}
        <div className="right-column">
          <section className="card">
            <h2 className="card-title">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <MessageSquare size={18} /> Live Locked Chat Stream
              </span>
              <span style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
                {state?.messages.length ?? 0} messages
              </span>
            </h2>

            <div className="chat-feed">
              {!state || state.messages.length === 0 ? (
                <p style={{ color: 'var(--muted)', fontSize: '0.875rem', margin: 0 }}>
                  No messages captured yet. Start the agent and open your locked Messenger thread.
                </p>
              ) : (
                state.messages.map((msg) => (
                  <div key={msg.id} className={`chat-bubble ${msg.sender}`}>
                    <div className="chat-meta">
                      {msg.author} • {new Date(msg.timestamp).toLocaleTimeString()}
                    </div>
                    <div>{msg.text}</div>
                  </div>
                ))
              )}
            </div>
          </section>

          <section className="card">
            <h2 className="card-title">Constructed Responses & Drafts</h2>
            {!state || state.drafts.length === 0 ? (
              <p style={{ color: 'var(--muted)', fontSize: '0.875rem', margin: 0 }}>
                Incoming messages from the locked chat will generate AI responses here.
              </p>
            ) : (
              state.drafts.map((draft) => (
                <div key={draft.id} className="draft-card">
                  <div className="draft-header">
                    <span>
                      {draft.provider.toUpperCase()} ({draft.model})
                    </span>
                    <span>Status: {draft.status}</span>
                  </div>
                  <div className="draft-incoming">Incoming: {draft.incomingText}</div>
                  <div className="field">
                    <textarea
                      value={draftEdits[draft.id] ?? draft.constructedReply}
                      disabled={draft.status === 'sent' || draft.status === 'discarded'}
                      onChange={(e) =>
                        setDraftEdits((prev) => ({ ...prev, [draft.id]: e.target.value }))
                      }
                    />
                  </div>
                  {draft.error && <div className="log-error">{draft.error}</div>}
                  {(draft.status === 'pending' || draft.status === 'failed') && (
                    <div className="controls">
                      <button className="btn btn-success" onClick={() => sendDraft(draft)}>
                        <Send size={14} /> Send to Messenger
                      </button>
                      <button
                        className="btn btn-secondary"
                        onClick={() => discardDraft(draft.id)}
                      >
                        <Trash2 size={14} /> Discard
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </section>

          <section className="card">
            <h2 className="card-title">Agent & Guardrail Logs</h2>
            <div className="logs-box">
              {state?.logs.map((log) => (
                <div key={log.id} className={`log-${log.level}`}>
                  [{new Date(log.timestamp).toLocaleTimeString()}] [{log.level.toUpperCase()}]{' '}
                  {log.message}
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
export default App;
