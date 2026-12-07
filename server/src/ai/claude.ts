import Anthropic from '@anthropic-ai/sdk';
import { buildNormalizedTurns } from './conversation.js';
import type { AIProvider, GenerateReplyParams } from './types.js';

export class ClaudeProvider implements AIProvider {
  readonly name = 'claude' as const;
  private readonly apiKey: string;

  constructor(apiKey: string) {
    this.apiKey = apiKey;
  }

  async generateReply(params: GenerateReplyParams): Promise<string> {
    if (!this.apiKey) {
      throw new Error('ANTHROPIC_API_KEY is not configured.');
    }

    const client = new Anthropic({ apiKey: this.apiKey });
    const turns = buildNormalizedTurns(params.history, params.latestIncomingText);

    const response = await client.messages.create({
      model: params.model,
      max_tokens: 600,
      system: params.systemPrompt,
      messages: turns.map((turn) => ({
        role: turn.role,
        content: turn.text,
      })),
    });

    const textBlock = response.content.find((block) => block.type === 'text');
    const text = textBlock && 'text' in textBlock ? textBlock.text.trim() : '';
    if (!text) {
      throw new Error('Claude returned an empty response.');
    }
    return text;
  }
}
