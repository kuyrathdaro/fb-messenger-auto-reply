import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { extractThreadId } from './threadLock.js';
import type { AgentConfig } from './types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const EnvSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  TARGET_CHAT_URL: z.string().default(''),
  AI_PROVIDER: z.enum(['gemini', 'claude']).default('gemini'),
  GEMINI_API_KEY: z.string().default(''),
  GEMINI_MODEL: z.string().default('gemini-3.5-flash-lite'),
  ANTHROPIC_API_KEY: z.string().default(''),
  CLAUDE_MODEL: z.string().default('claude-3-5-sonnet-latest'),
  REPLY_MODE: z.enum(['approval', 'auto']).default('approval'),
  SYSTEM_PROMPT: z
    .string()
    .default(
      'You are a helpful, friendly, and concise personal assistant replying on Facebook Messenger. Match the user language and tone naturally.'
    ),
  DEBOUNCE_MS: z.coerce.number().int().min(300).max(15000).default(1800),
  HEADLESS: z
    .string()
    .default('false')
    .transform((v) => v.toLowerCase() === 'true'),
  INCLUDE_AI_NOTE: z
    .string()
    .default('false')
    .transform((v) => v.toLowerCase() === 'true'),
  AI_NOTE_TEXT: z.string().default('[AI-generated response]'),
  BROWSER_CHANNEL: z.enum(['chrome', 'chromium']).default('chrome'),
});

const env = EnvSchema.parse(process.env);

export const serverPort = env.PORT;

export const secrets = {
  geminiApiKey: env.GEMINI_API_KEY,
  anthropicApiKey: env.ANTHROPIC_API_KEY,
};

export function createInitialConfig(): AgentConfig {
  const targetChatUrl = env.TARGET_CHAT_URL.trim();
  return {
    targetChatUrl,
    lockedThreadId: extractThreadId(targetChatUrl),
    aiProvider: env.AI_PROVIDER,
    geminiModel: env.GEMINI_MODEL,
    claudeModel: env.CLAUDE_MODEL,
    systemPrompt: env.SYSTEM_PROMPT,
    replyMode: env.REPLY_MODE,
    debounceMs: env.DEBOUNCE_MS,
    headless: env.HEADLESS,
    includeAiNote: env.INCLUDE_AI_NOTE,
    aiNoteText: env.AI_NOTE_TEXT,
    browserChannel: env.BROWSER_CHANNEL,
  };
}

export const ConfigUpdateSchema = z.object({
  targetChatUrl: z.string().optional(),
  aiProvider: z.enum(['gemini', 'claude']).optional(),
  geminiModel: z.string().min(1).optional(),
  claudeModel: z.string().min(1).optional(),
  systemPrompt: z.string().min(1).optional(),
  replyMode: z.enum(['approval', 'auto']).optional(),
  debounceMs: z.number().int().min(300).max(15000).optional(),
  headless: z.boolean().optional(),
  includeAiNote: z.boolean().optional(),
  aiNoteText: z.string().optional(),
  browserChannel: z.enum(['chrome', 'chromium']).optional(),
  geminiApiKey: z.string().optional(),
  anthropicApiKey: z.string().optional(),
});
