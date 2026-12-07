import assert from 'node:assert/strict';
import test from 'node:test';
import { buildNormalizedTurns } from './conversation.js';
import type { ChatMessage } from '../types.js';

test('buildNormalizedTurns merges consecutive same-role messages and starts with user', () => {
  const history: ChatMessage[] = [
    { id: '1', sender: 'outgoing', author: 'You', text: 'Old assistant msg', timestamp: 1 },
    { id: '2', sender: 'incoming', author: 'Contact', text: 'Hey', timestamp: 2 },
    { id: '3', sender: 'incoming', author: 'Contact', text: 'Are you there?', timestamp: 3 },
    { id: '4', sender: 'outgoing', author: 'You', text: 'Yes!', timestamp: 4 },
  ];

  const turns = buildNormalizedTurns(history, 'Can you help me?');
  assert.deepEqual(turns, [
    { role: 'user', text: 'Hey\nAre you there?' },
    { role: 'assistant', text: 'Yes!' },
    { role: 'user', text: 'Can you help me?' },
  ]);
});
