import { GoogleGenAI } from '@google/genai';
import { buildNormalizedTurns } from './conversation.js';
import type { AIProvider, GenerateReplyParams } from './types.js';

export class GeminiProvider implements AIProvider {
  readonly name = 'gemini' as const;
  private readonly apiKey: string;

  constructor(apiKey: string) {
    this.apiKey = apiKey;
  }

  async generateReply(params: GenerateReplyParams): Promise<string> {
    if (!this.apiKey) {
      throw new Error('GEMINI_API_KEY is not configured.');
    }

    const ai = new GoogleGenAI({ apiKey: this.apiKey });
    const turns = buildNormalizedTurns(params.history, params.latestIncomingText);

    const contents = turns.map((turn) => ({
      role: turn.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: turn.text }],
    }));

    const response = await ai.models.generateContent({
      model: params.model,
      contents,
      config: {
        systemInstruction: params.systemPrompt,
        temperature: 0.7,
        maxOutputTokens: 600,
      },
    });

    const text = response.text?.trim();
    if (!text) {
      throw new Error('Gemini returned an empty response.');
    }
    return text;
  }
}
