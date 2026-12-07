import { GoogleGenAI } from '@google/genai';
import cors from 'cors';
import express from 'express';
import http from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { z } from 'zod';
import { createAIProvider } from './ai/index.js';
import { ConfigUpdateSchema, secrets, serverPort } from './config.js';
import { MessengerAgent, formatReplyWithAiNote } from './playwright/messengerAgent.js';
import { StateStore } from './store/stateStore.js';

const app = express();
app.use(cors());
app.use(express.json());

const store = new StateStore();
const agent = new MessengerAgent(store);

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, status: store.getPublicState().status });
});

app.get('/api/state', (_req, res) => {
  res.json(store.getPublicState());
});

app.post('/api/config', (req, res) => {
  const parsed = ConfigUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const updated = store.updateConfig(parsed.data);
  res.json({ config: updated });
});

app.post('/api/agent/start', async (_req, res) => {
  try {
    await agent.start();
    res.json({ ok: true, state: store.getPublicState() });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to start agent';
    res.status(400).json({ error: message });
  }
});

app.post('/api/agent/stop', async (_req, res) => {
  await agent.stop();
  res.json({ ok: true, state: store.getPublicState() });
});

const SendDraftSchema = z.object({
  text: z.string().min(1).optional(),
});

app.post('/api/drafts/:id/send', async (req, res) => {
  const parsed = SendDraftSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  try {
    const draft = await agent.sendDraft(req.params.id, parsed.data.text);
    res.json({ ok: true, draft });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to send draft';
    res.status(400).json({ error: message });
  }
});

app.post('/api/drafts/:id/discard', (req, res) => {
  try {
    const draft = agent.discardDraft(req.params.id);
    res.json({ ok: true, draft });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to discard draft';
    res.status(404).json({ error: message });
  }
});

app.get('/api/models/gemini', async (_req, res) => {
  if (!secrets.geminiApiKey) {
    res.status(400).json({ error: 'GEMINI_API_KEY is not configured.' });
    return;
  }

  try {
    const ai = new GoogleGenAI({ apiKey: secrets.geminiApiKey });
    const pager = await ai.models.list();
    const models: string[] = [];
    for await (const model of pager) {
      if (model.name) {
        const cleanName = model.name.replace(/^models\//, '');
        if (cleanName.includes('gemini')) {
          models.push(cleanName);
        }
      }
    }
    res.json({ ok: true, models });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to list Gemini models';
    res.status(400).json({ error: message });
  }
});

const TestAISchema = z.object({
  prompt: z.string().min(1),
});

app.post('/api/test-ai', async (req, res) => {
  const parsed = TestAISchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const config = store.getConfig();
  const model = config.aiProvider === 'claude' ? config.claudeModel : config.geminiModel;

  try {
    const provider = createAIProvider(config.aiProvider, secrets);
    const rawReply = await provider.generateReply({
      history: store.getMessages(),
      latestIncomingText: parsed.data.prompt,
      systemPrompt: config.systemPrompt,
      model,
    });
    const reply = formatReplyWithAiNote(rawReply, config.includeAiNote, config.aiNoteText);
    res.json({ ok: true, provider: config.aiProvider, model, reply });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'AI test failed';
    res.status(400).json({ error: message });
  }
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

function broadcastState(): void {
  const payload = JSON.stringify({ type: 'state', data: store.getPublicState() });
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  }
}

store.on('state', broadcastState);

wss.on('connection', (ws) => {
  ws.send(JSON.stringify({ type: 'state', data: store.getPublicState() }));
});

server.listen(serverPort, () => {
  console.log(`FB Messenger AI Agent server listening on http://localhost:${serverPort}`);
});

const shutdown = async () => {
  await agent.stop();
  server.close(() => process.exit(0));
};

process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
