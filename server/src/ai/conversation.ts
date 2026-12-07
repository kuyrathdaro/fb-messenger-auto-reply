import type { ChatMessage } from '../types.js';

export interface NormalizedTurn {
  role: 'user' | 'assistant';
  text: string;
}

/**
 * Converts chat history into alternating user/assistant turns,
 * ensuring the sequence starts with 'user' and ends with the latest incoming message.
 */
export function buildNormalizedTurns(
  history: ChatMessage[],
  latestIncomingText: string
): NormalizedTurn[] {
  const recent = history.slice(-20);
  const turns: NormalizedTurn[] = [];

  for (const msg of recent) {
    const text = msg.text.trim();
    if (!text) continue;

    const role: 'user' | 'assistant' = msg.sender === 'incoming' ? 'user' : 'assistant';
    const last = turns[turns.length - 1];
    if (last && last.role === role) {
      last.text = `${last.text}\n${text}`;
    } else {
      turns.push({ role, text });
    }
  }

  // Claude requires the first turn to be 'user'
  while (turns.length > 0 && turns[0].role !== 'user') {
    turns.shift();
  }

  const trimmedLatest = latestIncomingText.trim();
  if (trimmedLatest) {
    const last = turns[turns.length - 1];
    if (last && last.role === 'user') {
      if (!last.text.includes(trimmedLatest)) {
        last.text = `${last.text}\n${trimmedLatest}`;
      }
    } else {
      turns.push({ role: 'user', text: trimmedLatest });
    }
  }

  if (turns.length === 0) {
    turns.push({ role: 'user', text: trimmedLatest || 'Hello' });
  }

  return turns;
}
