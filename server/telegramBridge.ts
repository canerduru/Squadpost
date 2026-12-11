import type { BrandDb } from './db.ts';
import type { BrandProfile, ContentPack, FormatSelection, PostAngle } from '../src/types/content.ts';
import { evaluatePackGuardrails } from '../src/utils/contentGuardrails.ts';

export interface TelegramStatus {
  configured: boolean;
  allowedChatConfigured: boolean;
  running: boolean;
}

export interface TelegramUserMessage {
  message_id: number;
  chat: { id: number };
  text?: string;
  voice?: { file_id: string; mime_type?: string; duration?: number };
  audio?: { file_id: string; mime_type?: string; file_name?: string };
}

export interface TelegramCallbackQuery {
  id: string;
  data?: string;
  message?: {
    message_id: number;
    chat: { id: number };
  };
}

export interface TelegramUpdate {
  update_id: number;
  message?: TelegramUserMessage;
  callback_query?: TelegramCallbackQuery;
}

export type GeneratePackHandler = (params: {
  brand: BrandProfile;
  formats: FormatSelection;
  textInput?: string;
  audioInput?: { base64Data: string; mimeType: string; fileName?: string };
}) => Promise<{
  title: string;
  sourceSummary?: string;
  xPost?: ContentPack['xPost'];
  carousel?: ContentPack['carousel'];
  reels?: ContentPack['reels'];
  angle?: PostAngle;
  quality?: ContentPack['quality'];
}>;

export interface TelegramBridge {
  getStatus(): TelegramStatus;
  handleUpdate(update: TelegramUpdate): Promise<void>;
  start(): void;
  stop(): void;
}

function parseAllowedChatIds(raw: string | undefined): Set<string> {
  if (!raw) return new Set();
  return new Set(
    raw
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
  );
}

export function createTelegramBridge(options: {
  db: BrandDb;
  generatePack: GeneratePackHandler;
  token?: string;
  allowedChatIdsRaw?: string;
  fetchImpl?: typeof fetch;
}): TelegramBridge {
  const token = (options.token ?? process.env.TELEGRAM_BOT_TOKEN ?? '').trim();
  const allowedChatIds = parseAllowedChatIds(
    options.allowedChatIdsRaw ?? process.env.TELEGRAM_ALLOWED_CHAT_ID,
  );
  const fetchImpl = options.fetchImpl ?? fetch;
  const apiBase = token ? `https://api.telegram.org/bot${token}` : '';
  const fileBase = token ? `https://api.telegram.org/file/bot${token}` : '';

  let running = false;
  let offset = 0;
  let abortController: AbortController | null = null;

  async function callTelegramApi<T = unknown>(
    method: string,
    body?: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<T> {
    const response = await fetchImpl(`${apiBase}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body ?? {}),
      signal,
    });
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(`Telegram ${method} failed (${response.status}): ${errText.slice(0, 180)}`);
    }
    const json = (await response.json()) as { ok: boolean; result?: T; description?: string };
    if (!json.ok) {
      throw new Error(`Telegram ${method} error: ${json.description ?? 'unknown'}`);
    }
    return json.result as T;
  }

  async function sendMessage(
    chatId: number,
    text: string,
    inlineKeyboard?: Array<Array<{ text: string; callback_data: string }>>,
  ): Promise<void> {
    await callTelegramApi('sendMessage', {
      chat_id: chatId,
      text,
      ...(inlineKeyboard
        ? { reply_markup: { inline_keyboard: inlineKeyboard } }
        : {}),
    });
  }

  async function downloadTelegramFile(
    fileId: string,
  ): Promise<{ base64Data: string; filePath: string }> {
    const fileInfo = await callTelegramApi<{ file_path?: string }>('getFile', {
      file_id: fileId,
    });
    if (!fileInfo?.file_path) {
      throw new Error('Telegram getFile did not return a file_path.');
    }
    const downloadRes = await fetchImpl(`${fileBase}/${fileInfo.file_path}`);
    if (!downloadRes.ok) {
      throw new Error(`Telegram file download failed (${downloadRes.status})`);
    }
    const buffer = Buffer.from(await downloadRes.arrayBuffer());
    return {
      base64Data: buffer.toString('base64'),
      filePath: fileInfo.file_path,
    };
  }

  function isChatAuthorized(chatId: number): boolean {
    if (allowedChatIds.size === 0) return false;
    return allowedChatIds.has(String(chatId));
  }

  function resolveActiveBrand(): BrandProfile | null {
    const brands = options.db.listBrands();
    if (brands.length === 0) return null;
    const activeId = options.db.getActiveBrandId();
    return brands.find((b) => b.id === activeId) ?? brands[0];
  }

  async function handleCommand(chatId: number, rawText: string): Promise<void> {
    const [cmd, ...rest] = rawText.trim().split(/\s+/);
    const command = cmd.toLowerCase();
    const arg = rest.join(' ').trim();

    if (command === '/start' || command === '/help') {
      const active = resolveActiveBrand();
      await sendMessage(
        chatId,
        [
          'Squadpost Local Telegram Bridge',
          `Active brand: ${active ? `${active.name} (${active.outputLanguage})` : 'None'}`,
          '',
          'Commands:',
          '/brands — List brands',
          '/brand <number|id> — Switch active brand',
          '/queue — Review latest draft packs',
          '',
          'Send any text note or voice note to generate a new draft pack.',
        ].join('\n'),
      );
      return;
    }

    if (command === '/brands') {
      const brands = options.db.listBrands();
      const activeId = options.db.getActiveBrandId();
      const lines = brands.map(
        (b, idx) =>
          `${idx + 1}. ${b.id === activeId ? '● ' : ''}${b.name} [${b.outputLanguage}] (${b.id})`,
      );
      await sendMessage(
        chatId,
        lines.length > 0
          ? `Brands:\n${lines.join('\n')}\n\nUse /brand <number> to switch.`
          : 'No brands configured.',
      );
      return;
    }

    if (command === '/brand') {
      const brands = options.db.listBrands();
      const numericIndex = Number(arg);
      const matched =
        Number.isInteger(numericIndex) && numericIndex >= 1 && numericIndex <= brands.length
          ? brands[numericIndex - 1]
          : brands.find(
              (b) =>
                b.id.toLowerCase() === arg.toLowerCase() ||
                b.name.toLowerCase().includes(arg.toLowerCase()),
            );

      if (!arg || !matched) {
        await sendMessage(chatId, 'Brand not found. Use /brands to see available brands.');
        return;
      }

      options.db.setActiveBrandId(matched.id);
      await sendMessage(
        chatId,
        `Active brand switched to: ${matched.name} [${matched.outputLanguage}]`,
      );
      return;
    }

    if (command === '/queue') {
      const drafts = options.db.listPacks({ status: 'draft' }).slice(0, 5);
      if (drafts.length === 0) {
        await sendMessage(chatId, 'No draft packs waiting in the queue.');
        return;
      }

      for (const pack of drafts) {
        const brand = options.db.getBrand(pack.brandId);
        const preview = pack.xPost?.mainPost
          ? `\nX: ${pack.xPost.mainPost.slice(0, 140)}`
          : '';
        await sendMessage(
          chatId,
          `[${brand?.name ?? pack.brandId}] ${pack.title}${preview}`,
          [
            [
              { text: 'Approve', callback_data: `approve:${pack.id}` },
              { text: 'Reject', callback_data: `reject:${pack.id}` },
            ],
          ],
        );
      }
      return;
    }

    await sendMessage(chatId, 'Unknown command. Send /help for available commands.');
  }

  async function handleContentInput(message: TelegramUserMessage): Promise<void> {
    const chatId = message.chat.id;
    const brand = resolveActiveBrand();
    if (!brand) {
      await sendMessage(chatId, 'No brand profiles found in Squadpost.');
      return;
    }

    const formats: FormatSelection = { xPost: true, carousel: true, reels: true };
    const isAudio = Boolean(message.voice || message.audio);

    try {
      let audioInput: { base64Data: string; mimeType: string; fileName?: string } | undefined;
      if (message.voice) {
        const downloaded = await downloadTelegramFile(message.voice.file_id);
        audioInput = {
          base64Data: downloaded.base64Data,
          mimeType: message.voice.mime_type || 'audio/ogg',
          fileName: downloaded.filePath.split('/').pop() || 'voice-note.ogg',
        };
      } else if (message.audio) {
        const downloaded = await downloadTelegramFile(message.audio.file_id);
        audioInput = {
          base64Data: downloaded.base64Data,
          mimeType: message.audio.mime_type || 'audio/mpeg',
          fileName: message.audio.file_name || downloaded.filePath.split('/').pop() || 'audio.mp3',
        };
      }

      const textInput = (message.text ?? '').trim();
      const generated = await options.generatePack({
        brand,
        formats,
        textInput: textInput || undefined,
        audioInput,
      });

      const now = new Date().toISOString();
      const pack: ContentPack = {
        id: `pack-tg-${Date.now()}`,
        brandId: brand.id,
        title: generated.title || 'Telegram Draft Pack',
        sourceType: isAudio ? 'audio' : 'text',
        sourceInput: textInput || generated.sourceSummary || 'Telegram voice note',
        sourceAudioName: audioInput?.fileName,
        status: 'draft',
        createdAt: now,
        updatedAt: now,
        formats,
        xPost: generated.xPost,
        carousel: generated.carousel,
        reels: generated.reels,
        angle: generated.angle,
        quality: generated.quality,
      };

      const saved = options.db.savePack(pack);
      const guardrails = evaluatePackGuardrails(saved, brand.forbiddenWords);
      const guardrailLine =
        guardrails.forbiddenMatches.length === 0 &&
        !guardrails.hasLinkInMainXPost &&
        !guardrails.isXOverLimit
          ? 'Guardrails: Clean'
          : `Guardrails: ${guardrails.forbiddenMatches.length} forbidden, link=${guardrails.hasLinkInMainXPost ? 'YES' : 'NO'}, xChars=${guardrails.xCharCount}/270`;

      const summary = [
        `Draft saved for ${brand.name} [${brand.outputLanguage}]`,
        `Title: ${saved.title}`,
        saved.xPost ? `X: ${saved.xPost.mainPost}` : null,
        saved.carousel ? `Carousel: ${saved.carousel.slides.length} slides` : null,
        saved.reels ? `Reels: ${saved.reels.scenes.length} scenes` : null,
        guardrailLine,
      ]
        .filter(Boolean)
        .join('\n');

      await sendMessage(chatId, summary, [
        [
          { text: 'Approve', callback_data: `approve:${saved.id}` },
          { text: 'Reject', callback_data: `reject:${saved.id}` },
        ],
      ]);
    } catch (err) {
      await sendMessage(
        chatId,
        `Draft generation failed: ${err instanceof Error ? err.message : 'Unexpected error'}`,
      );
    }
  }

  async function handleCallback(query: TelegramCallbackQuery): Promise<void> {
    const chatId = query.message?.chat.id;
    if (!chatId || !isChatAuthorized(chatId)) return;

    const data = query.data ?? '';
    const [action, packId] = data.split(':');
    if (!packId || (action !== 'approve' && action !== 'reject')) {
      await callTelegramApi('answerCallbackQuery', {
        callback_query_id: query.id,
        text: 'Unsupported action.',
      });
      return;
    }

    const nextStatus = action === 'approve' ? 'approved' : 'rejected';
    const updated = options.db.updatePackStatus(packId, nextStatus);
    const label = updated
      ? `${updated.title} -> ${nextStatus.toUpperCase()}`
      : 'Content pack not found.';

    await callTelegramApi('answerCallbackQuery', {
      callback_query_id: query.id,
      text: label.slice(0, 180),
    });

    if (updated) {
      await sendMessage(chatId, `Updated: ${updated.title} [${nextStatus.toUpperCase()}]`);
    }
  }

  async function handleUpdate(update: TelegramUpdate): Promise<void> {
    if (update.callback_query) {
      await handleCallback(update.callback_query);
      return;
    }

    const message = update.message;
    if (!message) return;

    // Strict fail-closed single-founder authorization
    if (!isChatAuthorized(message.chat.id)) {
      return;
    }

    if (message.text && message.text.trim().startsWith('/')) {
      await handleCommand(message.chat.id, message.text);
      return;
    }

    if (message.text || message.voice || message.audio) {
      await handleContentInput(message);
    }
  }

  async function pollLoop(): Promise<void> {
    let backoffMs = 1500;
    while (running) {
      abortController = new AbortController();
      try {
        const updates = await callTelegramApi<TelegramUpdate[]>(
          'getUpdates',
          {
            offset,
            timeout: 25,
            allowed_updates: ['message', 'callback_query'],
          },
          abortController.signal,
        );
        backoffMs = 1500;
        for (const update of updates ?? []) {
          offset = Math.max(offset, update.update_id + 1);
          await handleUpdate(update);
        }
      } catch (err) {
        if (!running) break;
        const message = err instanceof Error ? err.message : String(err);
        if (!message.includes('aborted')) {
          console.warn(`[Squadpost Telegram] Polling error: ${message}`);
        }
        await new Promise((resolve) => setTimeout(resolve, backoffMs));
        backoffMs = Math.min(15_000, backoffMs * 2);
      }
    }
  }

  return {
    getStatus(): TelegramStatus {
      return {
        configured: Boolean(token),
        allowedChatConfigured: allowedChatIds.size > 0,
        running,
      };
    },

    handleUpdate,

    start(): void {
      if (!token) return;
      if (allowedChatIds.size === 0) {
        console.warn(
          '[Squadpost Telegram] TELEGRAM_BOT_TOKEN is set, but TELEGRAM_ALLOWED_CHAT_ID is empty. Bridge stays disabled for safety.',
        );
        return;
      }
      if (running) return;
      running = true;
      console.log('[Squadpost Telegram] Lightweight long-polling bridge active.');
      void pollLoop();
    },

    stop(): void {
      running = false;
      abortController?.abort();
      abortController = null;
    },
  };
}
