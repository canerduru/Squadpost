import test from 'node:test';
import assert from 'node:assert/strict';
import { isRetryableGeminiError } from './modelFallback.ts';

const apiError = (status: number, message = 'boom') => Object.assign(new Error(message), { status });

test('isRetryableGeminiError: quota and overload errors are retryable', () => {
  assert.equal(isRetryableGeminiError(apiError(429)), true);
  assert.equal(isRetryableGeminiError(apiError(503)), true);
  assert.equal(isRetryableGeminiError(new Error('got status: RESOURCE_EXHAUSTED')), true);
  assert.equal(isRetryableGeminiError(new Error('status: UNAVAILABLE')), true);
  assert.equal(isRetryableGeminiError(new Error('The model is overloaded. Please try again later.')), true);
});

test('isRetryableGeminiError: request, auth and unknown errors are not retryable', () => {
  assert.equal(isRetryableGeminiError(apiError(400)), false);
  assert.equal(isRetryableGeminiError(apiError(403, 'PERMISSION_DENIED')), false);
  assert.equal(isRetryableGeminiError(apiError(404, 'model not found')), false);
  assert.equal(isRetryableGeminiError(new Error('API_KEY_INVALID')), false);
  assert.equal(isRetryableGeminiError('RESOURCE_EXHAUSTED'), false);
  assert.equal(isRetryableGeminiError(undefined), false);
});
