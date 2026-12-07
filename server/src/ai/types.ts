import type { AIProviderName, ChatMessage } from '../types.js';

export interface GenerateReplyParams {
  history: ChatMessage[];
  latestIncomingText: string;
  systemPrompt: string;
  model: string;
}

export interface AIProvider {
  readonly name: AIProviderName;
  generateReply(params: GenerateReplyParams): Promise<string>;
}
