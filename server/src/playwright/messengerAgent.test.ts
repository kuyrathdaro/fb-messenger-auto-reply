import assert from 'node:assert/strict';
import test from 'node:test';
import { formatReplyWithAiNote } from './messengerAgent.js';

test('formatReplyWithAiNote prepends AI note when enabled and not duplicated', () => {
  assert.equal(
    formatReplyWithAiNote('Sure, I can help!', true, '[AI-generated response]'),
    '[AI-generated response]\nSure, I can help!'
  );
  assert.equal(
    formatReplyWithAiNote('[AI-generated response]\nAlready noted', true, '[AI-generated response]'),
    '[AI-generated response]\nAlready noted'
  );
  assert.equal(
    formatReplyWithAiNote('Plain reply', false, '[AI-generated response]'),
    'Plain reply'
  );
});
