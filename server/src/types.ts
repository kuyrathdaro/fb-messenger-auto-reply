export type AIProviderName = 'gemini' | 'claude';
export type ReplyMode = 'approval' | 'auto';
export type BrowserChannel = 'chrome' | 'chromium';
export type AgentStatus =
  | 'idle'
  | 'starting'
  | 'waiting_for_login'
  | 'watching'
  | 'paused_thread_mismatch'
  | 'error';

export interface ChatMessage {
  id: string;
  sender: 'incoming' | 'outgoing';
  author: string;
  text: string;
  timestamp: number;
}

export interface DraftReply {
  id: string;
  triggerMessageIds: string[];
  incomingText: string;
  constructedReply: string;
  provider: AIProviderName;
  model: string;
  status: 'pending' | 'sending' | 'sent' | 'discarded' | 'failed';
  createdAt: number;
  error?: string;
}

export interface LogEntry {
  id: string;
  level: 'info' | 'warn' | 'error' | 'success';
  message: string;
  timestamp: number;
}

export interface AgentConfig {
  targetChatUrl: string;
  lockedThreadId: string | null;
  aiProvider: AIProviderName;
  geminiModel: string;
  claudeModel: string;
  systemPrompt: string;
  replyMode: ReplyMode;
  debounceMs: number;
  headless: boolean;
  includeAiNote: boolean;
  aiNoteText: string;
  browserChannel: BrowserChannel;
}

export interface AgentPublicState {
  status: AgentStatus;
  statusDetail: string;
  config: AgentConfig;
  hasGeminiKey: boolean;
  hasClaudeKey: boolean;
  messages: ChatMessage[];
  drafts: DraftReply[];
  logs: LogEntry[];
  currentBrowserUrl: string | null;
}
