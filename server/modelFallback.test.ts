import test from 'node:test';
import assert from 'node:assert/strict';
import { installModelFallback, isGeminiCreditsDepleted, isGeminiTimeout, isRetryableGeminiError } from './modelFallback.ts';

const apiError = (status: number, message = 'boom') => Object.assign(new Error(message), { status });

test('isRetryableGeminiError: quota and overload errors are retryable', () => {
  assert.equal(isRetryableGeminiError(apiError(429)), true);
  assert.equal(isRetryableGeminiError(apiError(503)), true);
  assert.equal(isRetryableGeminiError(new Error('got status: RESOURCE_EXHAUSTED')), true);
  assert.equal(isRetryableGeminiError(new Error('status: UNAVAILABLE')), true);
  assert.equal(isRetryableGeminiError(new Error('The model is overloaded. Please try again later.')), true);
});

test('used-up prepaid credits (402) are not retried on the fallback model: billing is per project', () => {
  const depleted = apiError(402, '{"error":{"code":402,"message":"Your prepayment credits are depleted.","status":"RESOURCE_EXHAUSTED"}}');
  assert.equal(isGeminiCreditsDepleted(depleted), true);
  assert.equal(isGeminiCreditsDepleted(new Error('{"error":{"code":402,"message":"Your prepayment credits are depleted."}}')), true);
  assert.equal(isGeminiCreditsDepleted(apiError(429, 'RESOURCE_EXHAUSTED')), false);
  assert.equal(isRetryableGeminiError(depleted), false);
});

test('isRetryableGeminiError: request, auth and unknown errors are not retryable', () => {
  assert.equal(isRetryableGeminiError(apiError(400)), false);
  assert.equal(isRetryableGeminiError(apiError(403, 'PERMISSION_DENIED')), false);
  assert.equal(isRetryableGeminiError(apiError(404, 'model not found')), false);
  assert.equal(isRetryableGeminiError(new Error('API_KEY_INVALID')), false);
  assert.equal(isRetryableGeminiError('RESOURCE_EXHAUSTED'), false);
  assert.equal(isRetryableGeminiError(undefined), false);
});

type Params = { model: string; contents?: unknown; config?: unknown };

function fakeAi(behaviour: (model: string) => unknown) {
  const calls: Params[] = [];
  const ai = {
    models: {
      generateContent: async (params: Params) => {
        calls.push(params);
        const result = behaviour(params.model);
        if (result instanceof Error) throw result;
        return result;
      },
    },
  };
  return { ai, calls };
}

const FALLBACKS = { 'gemini-3.5-flash': 'gemini-3.8-flash', 'gemini-3.5-flash-lite': 'gemini-3.1-flash-lite' };

for (const status of [429, 503]) {
  test(`installModelFallback retries once on the fallback model after ${status}`, async () => {
    const logs: string[] = [];
    const { ai, calls } = fakeAi((model) => (model === 'gemini-3.5-flash' ? apiError(status) : { text: 'ok' }));
    installModelFallback(ai, FALLBACKS, (m) => logs.push(m));
    const params = { model: 'gemini-3.5-flash', contents: 'hi', config: { temperature: 0.4 } };

    assert.deepEqual(await ai.models.generateContent(params), { text: 'ok' });
    assert.deepEqual(calls, [params, { ...params, model: 'gemini-3.8-flash' }]);
    assert.equal(logs.length, 2);
    assert.match(logs[0], /gemini-3\.5-flash.*gemini-3\.8-flash/);
  });
}

test('installModelFallback does not fall back on a non-retryable error', async () => {
  const { ai, calls } = fakeAi(() => apiError(400, 'bad request'));
  installModelFallback(ai, FALLBACKS, () => {});
  await assert.rejects(ai.models.generateContent({ model: 'gemini-3.5-flash' }), /bad request/);
  assert.equal(calls.length, 1);
});

test('installModelFallback leaves models without a fallback alone', async () => {
  const { ai, calls } = fakeAi(() => apiError(429, 'image quota'));
  installModelFallback(ai, FALLBACKS, () => {});
  await assert.rejects(ai.models.generateContent({ model: 'gemini-3.1-flash-image' }), /image quota/);
  assert.equal(calls.length, 1);
});

test('installModelFallback surfaces the fallback error when the fallback also fails', async () => {
  const { ai, calls } = fakeAi((model) => apiError(429, `${model} exhausted`));
  installModelFallback(ai, FALLBACKS, () => {});
  await assert.rejects(ai.models.generateContent({ model: 'gemini-3.5-flash-lite' }), /gemini-3\.1-flash-lite exhausted/);
  assert.equal(calls.length, 2);
});

test('installModelFallback makes a single call on success and logs only the token line', async () => {
  const logs: string[] = [];
  const { ai, calls } = fakeAi(() => ({ text: 'ok' }));
  installModelFallback(ai, FALLBACKS, (m) => logs.push(m));
  await ai.models.generateContent({ model: 'gemini-3.5-flash' });
  assert.equal(calls.length, 1);
  assert.deepEqual(logs, ['[gemini] gemini-3.5-flash tokens in=0 out=0 thinking=0 total=0']);
});

test('installModelFallback logs the model and token counts from usageMetadata', async () => {
  const logs: string[] = [];
  const usageMetadata = { promptTokenCount: 1234, candidatesTokenCount: 567, thoughtsTokenCount: 890, totalTokenCount: 2691 };
  const { ai } = fakeAi(() => ({ text: 'secret answer', usageMetadata }));
  installModelFallback(ai, FALLBACKS, (m) => logs.push(m));
  await ai.models.generateContent({ model: 'gemini-3.5-flash', contents: 'secret prompt' });
  assert.deepEqual(logs, ['[gemini] gemini-3.5-flash tokens in=1234 out=567 thinking=890 total=2691']);
});

test('installModelFallback logs zeros for the counts usageMetadata leaves out', async () => {
  const logs: string[] = [];
  const { ai } = fakeAi(() => ({ usageMetadata: { promptTokenCount: 10, totalTokenCount: 10 } }));
  installModelFallback(ai, FALLBACKS, (m) => logs.push(m));
  await ai.models.generateContent({ model: 'gemini-3.5-flash-lite' });
  assert.deepEqual(logs, ['[gemini] gemini-3.5-flash-lite tokens in=10 out=0 thinking=0 total=10']);
});

test('installModelFallback logs the fallback model when the fallback call succeeds', async () => {
  const logs: string[] = [];
  const { ai } = fakeAi((model) =>
    model === 'gemini-3.5-flash' ? apiError(503) : { usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 6, thoughtsTokenCount: 7, totalTokenCount: 18 } },
  );
  installModelFallback(ai, FALLBACKS, (m) => logs.push(m));
  await ai.models.generateContent({ model: 'gemini-3.5-flash' });
  assert.equal(logs.length, 2);
  assert.match(logs[0], /retrying with gemini-3\.8-flash/);
  assert.equal(logs[1], '[gemini] gemini-3.8-flash tokens in=5 out=6 thinking=7 total=18');
});

test('installModelFallback skips a fallback that equals the primary model', async () => {
  const { ai, calls } = fakeAi(() => apiError(429));
  installModelFallback(ai, { 'gemini-3.5-flash': 'gemini-3.5-flash' }, () => {});
  await assert.rejects(ai.models.generateContent({ model: 'gemini-3.5-flash' }));
  assert.equal(calls.length, 1);
});

test('isGeminiTimeout recognises the SDK abort raised by httpOptions.timeout', () => {
  const abort = new Error('This operation was aborted');
  abort.name = 'AbortError';
  assert.equal(isGeminiTimeout(abort), true);
  assert.equal(isGeminiTimeout(new DOMException('The operation was aborted.', 'TimeoutError')), true);
  assert.equal(isGeminiTimeout(new Error('RESOURCE_EXHAUSTED')), false);
  assert.equal(isGeminiTimeout('aborted'), false);
});
