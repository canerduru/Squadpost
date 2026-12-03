import test from 'node:test';
import assert from 'node:assert/strict';
import { createBrandDb } from './db.ts';
import { createTelegramBridge } from './telegramBridge.ts';

test('Telegram bridge strictly ignores unauthorized chat IDs (fail-closed)', async () => {
  const db = createBrandDb(':memory:');
  let sentCount = 0;

  const mockFetch = (async () => {
    sentCount += 1;
    return new Response(JSON.stringify({ ok: true, result: {} }), { status: 200 });
  }) as typeof fetch;

  const bridge = createTelegramBridge({
    db,
    generatePack: async () => {
      throw new Error('Should not be called for unauthorized chat');
    },
    token: 'test-bot-token',
    allowedChatIdsRaw: '123456',
    fetchImpl: mockFetch,
  });

  try {
    await bridge.handleUpdate({
      update_id: 1,
      message: {
        message_id: 10,
        chat: { id: 999999 },
        text: '/brands',
      },
    });
    assert.equal(sentCount, 0);
  } finally {
    db.close();
  }
});

test('Telegram bridge switches brands, generates draft from voice note, and approves via callback', async () => {
  const db = createBrandDb(':memory:');
  const apiCalls: Array<{ url: string; body?: Record<string, unknown> }> = [];
  let receivedAudioMime = '';

  const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('/getFile')) {
      return new Response(
        JSON.stringify({ ok: true, result: { file_path: 'voice/note_01.ogg' } }),
        { status: 200 },
      );
    }
    if (url.includes('/file/bot')) {
      return new Response(Buffer.from('fake-ogg-bytes'), { status: 200 });
    }
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
    apiCalls.push({ url, body });
    return new Response(JSON.stringify({ ok: true, result: {} }), { status: 200 });
  }) as typeof fetch;

  const bridge = createTelegramBridge({
    db,
    generatePack: async ({ audioInput }) => {
      receivedAudioMime = audioInput?.mimeType ?? '';
      return {
        title: 'Voice Note Draft Pack',
        sourceSummary: 'Voice summary',
        xPost: {
          mainPost: 'Local-first shipping beats over-engineered pipelines every week.',
          thread: [],
          bioOrReplyNote: 'Link in bio',
        },
      };
    },
    token: 'test-bot-token',
    allowedChatIdsRaw: '777001',
    fetchImpl: mockFetch,
  });

  try {
    // 1. Switch active brand to #2
    await bridge.handleUpdate({
      update_id: 1,
      message: { message_id: 1, chat: { id: 777001 }, text: '/brand 2' },
    });
    const brands = db.listBrands();
    assert.equal(db.getActiveBrandId(), brands[1].id);

    // 2. Send voice note -> generates & persists draft pack for brand #2
    const initialPackCount = db.listPacks().length;
    await bridge.handleUpdate({
      update_id: 2,
      message: {
        message_id: 2,
        chat: { id: 777001 },
        voice: { file_id: 'voice_abc', mime_type: 'audio/ogg', duration: 12 },
      },
    });
    assert.equal(receivedAudioMime, 'audio/ogg');
    const packs = db.listPacks();
    assert.equal(packs.length, initialPackCount + 1);
    const created = packs.find((p) => p.title === 'Voice Note Draft Pack');
    assert.ok(created);
    assert.equal(created.brandId, brands[1].id);
    assert.equal(created.status, 'draft');

    // 3. Approve via inline button callback
    await bridge.handleUpdate({
      update_id: 3,
      callback_query: {
        id: 'cb-001',
        data: `approve:${created.id}`,
        message: { message_id: 3, chat: { id: 777001 } },
      },
    });
    assert.equal(db.getPack(created.id)?.status, 'approved');
    assert.equal(apiCalls.some((c) => c.url.includes('/answerCallbackQuery')), true);
  } finally {
    db.close();
  }
});
