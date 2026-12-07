import { EventEmitter } from 'node:events';
import { createInitialConfig, secrets } from '../config.js';
import { extractThreadId } from '../threadLock.js';
import type {
  AgentConfig,
  AgentPublicState,
  AgentStatus,
  ChatMessage,
  DraftReply,
  LogEntry,
} from '../types.js';

const MAX_MESSAGES = 100;
const MAX_DRAFTS = 50;
const MAX_LOGS = 150;

export class StateStore extends EventEmitter {
  private status: AgentStatus = 'idle';
  private statusDetail = 'Agent is idle. Configure a target Messenger chat URL and click Start.';
  private config: AgentConfig = createInitialConfig();
  private messages: ChatMessage[] = [];
  private drafts: DraftReply[] = [];
  private logs: LogEntry[] = [];
  private currentBrowserUrl: string | null = null;

  getPublicState(): AgentPublicState {
    return {
      status: this.status,
      statusDetail: this.statusDetail,
      config: { ...this.config },
      hasGeminiKey: Boolean(secrets.geminiApiKey),
      hasClaudeKey: Boolean(secrets.anthropicApiKey),
      messages: [...this.messages],
      drafts: [...this.drafts],
      logs: [...this.logs],
      currentBrowserUrl: this.currentBrowserUrl,
    };
  }

  getConfig(): AgentConfig {
    return { ...this.config };
  }

  getMessages(): ChatMessage[] {
    return [...this.messages];
  }

  getDraft(id: string): DraftReply | undefined {
    return this.drafts.find((d) => d.id === id);
  }

  setStatus(status: AgentStatus, statusDetail: string): void {
    this.status = status;
    this.statusDetail = statusDetail;
    this.emitUpdate();
  }

  setCurrentBrowserUrl(url: string | null): void {
    if (this.currentBrowserUrl !== url) {
      this.currentBrowserUrl = url;
      this.emitUpdate();
    }
  }

  updateConfig(patch: Partial<AgentConfig> & { geminiApiKey?: string; anthropicApiKey?: string }): AgentConfig {
    const nextUrl =
      patch.targetChatUrl !== undefined ? patch.targetChatUrl.trim() : this.config.targetChatUrl;
    const lockedThreadId = extractThreadId(nextUrl);

    if (patch.geminiApiKey !== undefined && patch.geminiApiKey.trim()) {
      secrets.geminiApiKey = patch.geminiApiKey.trim();
    }
    if (patch.anthropicApiKey !== undefined && patch.anthropicApiKey.trim()) {
      secrets.anthropicApiKey = patch.anthropicApiKey.trim();
    }

    this.config = {
      ...this.config,
      ...(patch.aiProvider !== undefined ? { aiProvider: patch.aiProvider } : {}),
      ...(patch.geminiModel !== undefined ? { geminiModel: patch.geminiModel } : {}),
      ...(patch.claudeModel !== undefined ? { claudeModel: patch.claudeModel } : {}),
      ...(patch.systemPrompt !== undefined ? { systemPrompt: patch.systemPrompt } : {}),
      ...(patch.replyMode !== undefined ? { replyMode: patch.replyMode } : {}),
      ...(patch.debounceMs !== undefined ? { debounceMs: patch.debounceMs } : {}),
      ...(patch.headless !== undefined ? { headless: patch.headless } : {}),
      ...(patch.includeAiNote !== undefined ? { includeAiNote: patch.includeAiNote } : {}),
      ...(patch.aiNoteText !== undefined ? { aiNoteText: patch.aiNoteText } : {}),
      ...(patch.browserChannel !== undefined ? { browserChannel: patch.browserChannel } : {}),
      targetChatUrl: nextUrl,
      lockedThreadId,
    };

    this.addLog(
      'info',
      `Configuration updated (provider=${this.config.aiProvider}, mode=${this.config.replyMode}, lockedThreadId=${lockedThreadId ?? 'none'})`
    );
    this.emitUpdate();
    return this.getConfig();
  }

  addMessage(msg: ChatMessage): boolean {
    if (this.messages.some((m) => m.id === msg.id)) {
      return false;
    }
    this.messages.push(msg);
    if (this.messages.length > MAX_MESSAGES) {
      this.messages = this.messages.slice(-MAX_MESSAGES);
    }
    this.emitUpdate();
    return true;
  }

  clearMessages(): void {
    this.messages = [];
    this.emitUpdate();
  }

  addDraft(draft: DraftReply): void {
    this.drafts.unshift(draft);
    if (this.drafts.length > MAX_DRAFTS) {
      this.drafts = this.drafts.slice(0, MAX_DRAFTS);
    }
    this.emitUpdate();
  }

  updateDraft(id: string, patch: Partial<DraftReply>): DraftReply | undefined {
    const draft = this.drafts.find((d) => d.id === id);
    if (!draft) return undefined;
    Object.assign(draft, patch);
    this.emitUpdate();
    return draft;
  }

  addLog(level: LogEntry['level'], message: string): void {
    const entry: LogEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      level,
      message,
      timestamp: Date.now(),
    };
    this.logs.unshift(entry);
    if (this.logs.length > MAX_LOGS) {
      this.logs = this.logs.slice(0, MAX_LOGS);
    }
    this.emitUpdate();
  }

  private emitUpdate(): void {
    this.emit('state', this.getPublicState());
  }
}
