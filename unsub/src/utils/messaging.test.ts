import { describe, it, expect, vi } from 'vitest';
import { validateMessage, onMessage } from './messaging';

describe('validateMessage', () => {
  it('returns typed message for valid SCAN_START', () => {
    const result = validateMessage({ type: 'SCAN_START', payload: { tabId: 1 } });
    expect(result).toEqual({ type: 'SCAN_START', payload: { tabId: 1 } });
  });

  it('returns typed message for valid BATCH_START', () => {
    const result = validateMessage({ type: 'BATCH_START', payload: { senderIds: ['a'] } });
    expect(result).toEqual({ type: 'BATCH_START', payload: { senderIds: ['a'] } });
  });

  it('returns null for null input', () => {
    expect(validateMessage(null)).toBeNull();
  });

  it('returns null for undefined input', () => {
    expect(validateMessage(undefined)).toBeNull();
  });

  it('returns null for string input', () => {
    expect(validateMessage('not an object')).toBeNull();
  });

  it('returns null for number input', () => {
    expect(validateMessage(42)).toBeNull();
  });

  it('returns null for object without type field', () => {
    expect(validateMessage({ payload: {} })).toBeNull();
  });

  it('returns null for non-string type', () => {
    expect(validateMessage({ type: 42, payload: {} })).toBeNull();
  });

  it('returns null for unknown message type', () => {
    expect(validateMessage({ type: 'EVIL_INJECTION', payload: {} })).toBeNull();
  });

  it('returns null for empty string type', () => {
    expect(validateMessage({ type: '', payload: {} })).toBeNull();
  });

  it('accepts all valid message types', () => {
    const validTypes = [
      'SCAN_START', 'SCAN_RESULTS', 'SCAN_ERROR',
      'BATCH_START', 'BATCH_PAUSE', 'BATCH_CANCEL', 'BATCH_RESUME',
      'UNSUB_ATTEMPT', 'UNSUB_RESULT',
      'PROGRESS_UPDATE',
      'USER_ACTION', 'USER_CONFIRM', 'USER_BLOCK_SENDER',
      'PAGE_RESULT', 'PAGE_SCREENSHOT',
      'STORAGE_WARNING',
    ];
    for (const type of validTypes) {
      const result = validateMessage({ type, payload: {} });
      expect(result, `should accept type "${type}"`).not.toBeNull();
      expect(result?.type).toBe(type);
    }
  });
});

describe('onMessage', () => {
  it('registers a listener on browser.runtime.onMessage', () => {
    const addListenerSpy = vi.spyOn(browser.runtime.onMessage, 'addListener');
    const handler = vi.fn();
    onMessage('SCAN_START', handler);
    expect(addListenerSpy).toHaveBeenCalled();
    addListenerSpy.mockRestore();
  });
});
