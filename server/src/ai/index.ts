import type { AIProviderName } from '../types.js';
import { ClaudeProvider } from './claude.js';
import { GeminiProvider } from './gemini.js';
import type { AIProvider } from './types.js';

export function createAIProvider(
  providerName: AIProviderName,
  keys: { geminiApiKey: string; anthropicApiKey: string }
): AIProvider {
  if (providerName === 'claude') {
    return new ClaudeProvider(keys.anthropicApiKey);
  }
  return new GeminiProvider(keys.geminiApiKey);
}

export type { AIProvider, GenerateReplyParams } from './types.js';
