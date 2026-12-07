import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type BrowserContext, type Page } from 'playwright';
import { createAIProvider } from '../ai/index.js';
import { secrets } from '../config.js';
import { StateStore } from '../store/stateStore.js';
import { isAuthOrCheckpointUrl, isLockedThreadUrl } from '../threadLock.js';
import type { ChatMessage, DraftReply } from '../types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROFILE_DIR = path.resolve(__dirname, '../../../.playwright-profile');

interface DomExtractedMessage {
  rowId: string;
  sender: 'incoming' | 'outgoing';
  author: string;
  text: string;
}

export function formatReplyWithAiNote(
  reply: string,
  includeAiNote: boolean,
  aiNoteText: string
): string {
  const trimmedReply = reply.trim();
  if (!includeAiNote) return trimmedReply;
  const note = aiNoteText.trim();
  if (!note) return trimmedReply;
  if (trimmedReply.startsWith(note)) return trimmedReply;
  return `${note}\n${trimmedReply}`;
}

export class MessengerAgent {
  private readonly store: StateStore;
  private context: BrowserContext | null = null;
  private page: Page | null = null;
  private running = false;
  private observerInstalled = false;
  private pollTimer: NodeJS.Timeout | null = null;
  private debounceTimer: NodeJS.Timeout | null = null;

  private baselineSeeded = false;
  private seenFingerprints = new Set<string>();
  private recentlySentTexts = new Map<string, number>();
  private pendingIncomingQueue: ChatMessage[] = [];
  private isGenerating = false;

  constructor(store: StateStore) {
    this.store = store;
  }

  async start(): Promise<void> {
    if (this.running) {
      this.store.addLog('warn', 'Agent is already running.');
      return;
    }

    const config = this.store.getConfig();
    if (!config.targetChatUrl || !config.lockedThreadId) {
      throw new Error(
        'Please set a valid Target Messenger Chat URL (e.g. https://www.messenger.com/t/123456789) before starting.'
      );
    }

    this.running = true;
    this.baselineSeeded = false;
    this.seenFingerprints.clear();
    this.pendingIncomingQueue = [];
    this.store.clearMessages();
    this.store.setStatus('starting', 'Launching Playwright Chromium with persistent profile...');
    this.store.addLog('info', `Starting agent locked to thread ID: ${config.lockedThreadId}`);

    try {
      this.context = await chromium.launchPersistentContext(PROFILE_DIR, {
        ...(config.browserChannel === 'chrome' ? { channel: 'chrome' } : {}),
        headless: config.headless,
        viewport: null,
        args: ['--start-maximized', '--disable-blink-features=AutomationControlled'],
      });

      this.page = this.context.pages()[0] ?? (await this.context.newPage());
      this.page.setDefaultTimeout(20000);

      await this.page.exposeFunction('__onMessengerDomMessages', (items: DomExtractedMessage[]) => {
        void this.handleExtractedMessages(items);
      });

      this.page.on('framenavigated', (frame) => {
        if (frame === this.page?.mainFrame()) {
          void this.onMainFrameNavigated(frame.url());
        }
      });

      this.context.on('close', () => {
        if (this.running) {
          this.store.addLog('warn', 'Browser window was closed.');
          void this.stop();
        }
      });

      await this.page.goto(config.targetChatUrl, { waitUntil: 'domcontentloaded' });
      await this.onMainFrameNavigated(this.page.url());

      this.pollTimer = setInterval(() => {
        void this.pollTick();
      }, 2500);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.store.setStatus('error', `Failed to start Playwright: ${msg}`);
      this.store.addLog('error', `Start failed: ${msg}`);
      await this.stop();
      throw err;
    }
  }

  async stop(): Promise<void> {
    this.running = false;
    this.observerInstalled = false;

    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }

    if (this.context) {
      try {
        await this.context.close();
      } catch {
        // Ignore close errors if browser already exited
      }
      this.context = null;
      this.page = null;
    }

    this.store.setCurrentBrowserUrl(null);
    this.store.setStatus('idle', 'Agent stopped.');
    this.store.addLog('info', 'Playwright agent stopped.');
  }

  async sendDraft(draftId: string, editedText?: string): Promise<DraftReply> {
    const draft = this.store.getDraft(draftId);
    if (!draft) {
      throw new Error('Draft not found.');
    }

    const textToSend = (editedText ?? draft.constructedReply).trim();
    if (!textToSend) {
      throw new Error('Reply text cannot be empty.');
    }

    this.store.updateDraft(draftId, {
      constructedReply: textToSend,
      status: 'sending',
      error: undefined,
    });

    try {
      await this.sendTextToLockedChat(textToSend);
      const updated = this.store.updateDraft(draftId, { status: 'sent' });
      return updated!;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.store.updateDraft(draftId, { status: 'failed', error: msg });
      throw err;
    }
  }

  discardDraft(draftId: string): DraftReply {
    const updated = this.store.updateDraft(draftId, { status: 'discarded' });
    if (!updated) {
      throw new Error('Draft not found.');
    }
    this.store.addLog('info', `Discarded draft ${draftId}.`);
    return updated;
  }

  private assertLockedThread(): string {
    if (!this.page || !this.running) {
      throw new Error('Playwright browser is not running.');
    }

    const config = this.store.getConfig();
    const currentUrl = this.page.url();
    if (!isLockedThreadUrl(currentUrl, config.lockedThreadId)) {
      throw new Error(
        `Strict thread lock blocked action: browser URL (${currentUrl}) does not match locked thread (${config.lockedThreadId}).`
      );
    }

    return currentUrl;
  }

  private async onMainFrameNavigated(url: string): Promise<void> {
    if (!this.running) return;
    this.store.setCurrentBrowserUrl(url);

    const config = this.store.getConfig();
    if (isLockedThreadUrl(url, config.lockedThreadId)) {
      this.store.setStatus(
        'watching',
        `Strictly locked & watching thread ${config.lockedThreadId}`
      );
      this.store.addLog('success', `Attached to locked Messenger thread: ${config.lockedThreadId}`);
      await this.ensureDomObserver();
      return;
    }

    if (isAuthOrCheckpointUrl(url)) {
      this.observerInstalled = false;
      this.store.setStatus(
        'waiting_for_login',
        'Please log in to Facebook/Messenger in the opened Chromium window.'
      );
      this.store.addLog('warn', 'Waiting for Messenger login / checkpoint completion...');
      return;
    }

    this.observerInstalled = false;
    this.store.setStatus(
      'paused_thread_mismatch',
      `Paused: Browser navigated away from locked thread (${config.lockedThreadId}).`
    );
    this.store.addLog(
      'warn',
      `Strict thread lock paused agent because URL changed to: ${url}`
    );
  }

  private async pollTick(): Promise<void> {
    if (!this.running || !this.page) return;

    const currentUrl = this.page.url();
    this.store.setCurrentBrowserUrl(currentUrl);

    const config = this.store.getConfig();
    if (!isLockedThreadUrl(currentUrl, config.lockedThreadId)) {
      return;
    }

    if (!this.observerInstalled) {
      await this.ensureDomObserver();
    }

    try {
      const items = await this.scrapeVisibleMessages();
      await this.handleExtractedMessages(items);
    } catch {
      // Transient navigation/DOM updates are expected
    }
  }

  private async ensureDomObserver(): Promise<void> {
    if (!this.page || this.observerInstalled) return;

    try {
      await this.page.evaluate(() => {
        const w = window as unknown as {
          __fbAgentObserverInstalled?: boolean;
          __fbAgentRowCounter?: number;
          __onMessengerDomMessages?: (items: DomExtractedMessage[]) => void;
          __scrapeMessengerDom?: () => DomExtractedMessage[];
        };

        const scrape = (): DomExtractedMessage[] => {
          const main = document.querySelector('[role="main"]') ?? document.body;
          let rows = Array.from(
            main.querySelectorAll('[role="row"], [data-testid="message-container"]')
          );
          if (rows.length === 0) {
            rows = Array.from(main.querySelectorAll('[role="gridcell"]'));
          }

          const results: DomExtractedMessage[] = [];
          for (const row of rows.slice(-40)) {
            const textNodes = Array.from(row.querySelectorAll('div[dir="auto"], span[dir="auto"]'));
            const texts = textNodes
              .map((el) => (el.textContent ?? '').trim())
              .filter((t) => t.length > 0);

            if (texts.length === 0) continue;

            // Deduplicate nested dir="auto" elements by keeping the longest/unique leaf texts
            const uniqueTexts: string[] = [];
            for (const t of texts) {
              if (!uniqueTexts.some((existing) => existing.includes(t) && existing !== t)) {
                if (!uniqueTexts.includes(t)) uniqueTexts.push(t);
              }
            }
            const combinedText = uniqueTexts.join('\n').trim();
            if (!combinedText) continue;

            let rowId = row.getAttribute('data-fb-agent-row-id');
            if (!rowId) {
              w.__fbAgentRowCounter = (w.__fbAgentRowCounter ?? 0) + 1;
              rowId = `row-${w.__fbAgentRowCounter}`;
              row.setAttribute('data-fb-agent-row-id', rowId);
            }

            const rowText = (row.textContent ?? '').toLowerCase();
            const ariaLabel = (row.getAttribute('aria-label') ?? '').toLowerCase();
            const isOutgoing =
              ariaLabel.includes('you sent') ||
              rowText.startsWith('you sent') ||
              Boolean(row.querySelector('[aria-label*="You sent" i]'));

            results.push({
              rowId,
              sender: isOutgoing ? 'outgoing' : 'incoming',
              author: isOutgoing ? 'You' : 'Contact',
              text: combinedText,
            });
          }
          return results;
        };

        w.__scrapeMessengerDom = scrape;

        if (!w.__fbAgentObserverInstalled) {
          w.__fbAgentObserverInstalled = true;
          let timer: number | undefined;
          const observer = new MutationObserver(() => {
            if (timer) window.clearTimeout(timer);
            timer = window.setTimeout(() => {
              if (w.__onMessengerDomMessages) {
                w.__onMessengerDomMessages(scrape());
              }
            }, 350);
          });

          observer.observe(document.body, {
            childList: true,
            subtree: true,
          });
        }
      });

      this.observerInstalled = true;
      const initialItems = await this.scrapeVisibleMessages();
      await this.handleExtractedMessages(initialItems);
    } catch {
      this.observerInstalled = false;
    }
  }

  private async scrapeVisibleMessages(): Promise<DomExtractedMessage[]> {
    if (!this.page) return [];
    return this.page.evaluate(() => {
      const w = window as unknown as {
        __scrapeMessengerDom?: () => DomExtractedMessage[];
      };
      return w.__scrapeMessengerDom ? w.__scrapeMessengerDom() : [];
    });
  }

  private async handleExtractedMessages(items: DomExtractedMessage[]): Promise<void> {
    if (!this.running || items.length === 0) return;

    try {
      this.assertLockedThread();
    } catch {
      return;
    }

    const now = Date.now();
    // Prune expired sent-text fingerprints (> 2 minutes)
    for (const [key, ts] of this.recentlySentTexts.entries()) {
      if (now - ts > 120_000) {
        this.recentlySentTexts.delete(key);
      }
    }

    if (!this.baselineSeeded) {
      for (const item of items) {
        const hash = this.hashFingerprint(`${item.rowId}:${item.sender}:${item.text}`);
        this.seenFingerprints.add(hash);
        this.store.addMessage({
          id: hash,
          sender: item.sender,
          author: item.author,
          text: item.text,
          timestamp: now,
        });
      }
      this.baselineSeeded = true;
      this.store.addLog('info', `Loaded ${items.length} existing messages from locked chat.`);
      return;
    }

    const newlyArrivedIncoming: ChatMessage[] = [];

    for (const item of items) {
      const normalizedText = item.text.trim();
      const isRecentlySentByUs = this.recentlySentTexts.has(normalizedText);
      const effectiveSender: 'incoming' | 'outgoing' = isRecentlySentByUs ? 'outgoing' : item.sender;
      const hash = this.hashFingerprint(`${item.rowId}:${effectiveSender}:${normalizedText}`);

      if (this.seenFingerprints.has(hash)) continue;
      this.seenFingerprints.add(hash);

      const chatMsg: ChatMessage = {
        id: hash,
        sender: effectiveSender,
        author: effectiveSender === 'outgoing' ? 'You' : item.author,
        text: normalizedText,
        timestamp: Date.now(),
      };

      this.store.addMessage(chatMsg);

      if (effectiveSender === 'incoming') {
        newlyArrivedIncoming.push(chatMsg);
      }
    }

    if (newlyArrivedIncoming.length > 0) {
      this.pendingIncomingQueue.push(...newlyArrivedIncoming);
      this.scheduleDebouncedResponse();
    }
  }

  private scheduleDebouncedResponse(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }
    const { debounceMs } = this.store.getConfig();
    this.debounceTimer = setTimeout(() => {
      void this.processPendingIncoming();
    }, debounceMs);
  }

  private async processPendingIncoming(): Promise<void> {
    if (!this.running || this.isGenerating || this.pendingIncomingQueue.length === 0) {
      return;
    }

    try {
      this.assertLockedThread();
    } catch (err) {
      this.store.addLog('warn', err instanceof Error ? err.message : String(err));
      return;
    }

    const batch = this.pendingIncomingQueue.splice(0, this.pendingIncomingQueue.length);
    const combinedIncomingText = batch.map((m) => m.text).join('\n');
    const config = this.store.getConfig();
    const model = config.aiProvider === 'claude' ? config.claudeModel : config.geminiModel;

    this.isGenerating = true;
    this.store.addLog(
      'info',
      `Constructing ${config.aiProvider.toUpperCase()} reply for ${batch.length} new message(s)...`
    );

    try {
      const provider = createAIProvider(config.aiProvider, secrets);
      const rawReply = await provider.generateReply({
        history: this.store.getMessages(),
        latestIncomingText: combinedIncomingText,
        systemPrompt: config.systemPrompt,
        model,
      });
      const constructedReply = formatReplyWithAiNote(
        rawReply,
        config.includeAiNote,
        config.aiNoteText
      );

      const draft: DraftReply = {
        id: `draft-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        triggerMessageIds: batch.map((m) => m.id),
        incomingText: combinedIncomingText,
        constructedReply,
        provider: config.aiProvider,
        model,
        status: config.replyMode === 'auto' ? 'sending' : 'pending',
        createdAt: Date.now(),
      };

      this.store.addDraft(draft);

      if (config.replyMode === 'auto') {
        await this.sendTextToLockedChat(constructedReply);
        this.store.updateDraft(draft.id, { status: 'sent' });
      } else {
        this.store.addLog('success', `Draft ready for approval (${draft.id}).`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.store.addLog('error', `AI response generation failed: ${msg}`);
    } finally {
      this.isGenerating = false;
      if (this.pendingIncomingQueue.length > 0) {
        this.scheduleDebouncedResponse();
      }
    }
  }

  private async sendTextToLockedChat(text: string): Promise<void> {
    this.assertLockedThread();
    if (!this.page) {
      throw new Error('Browser page is not available.');
    }

    const composer = this.page
      .locator(
        '[role="main"] div[role="textbox"][contenteditable="true"], div[role="textbox"][contenteditable="true"]'
      )
      .last();

    await composer.waitFor({ state: 'visible', timeout: 10000 });
    await composer.click();

    // Re-check strict thread lock immediately before typing/sending
    this.assertLockedThread();

    const trimmed = text.trim();
    this.recentlySentTexts.set(trimmed, Date.now());
    this.seenFingerprints.add(this.hashFingerprint(`outgoing:${trimmed}`));

    const lines = trimmed.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].length > 0) {
        await this.page.keyboard.type(lines[i], { delay: 18 });
      }
      if (i < lines.length - 1) {
        await this.page.keyboard.press('Shift+Enter');
      }
    }

    await this.page.keyboard.press('Enter');

    this.store.addMessage({
      id: this.hashFingerprint(`outgoing:${trimmed}:${Date.now()}`),
      sender: 'outgoing',
      author: 'You (AI)',
      text: trimmed,
      timestamp: Date.now(),
    });
    this.store.addLog('success', 'Sent reply to locked Messenger chat.');
  }

  private hashFingerprint(input: string): string {
    return crypto.createHash('sha1').update(input).digest('hex').slice(0, 16);
  }
}
