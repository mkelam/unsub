/**
 * Typed message passing helpers for communication between
 * content scripts, service worker, and extension UI.
 */

import type { MessageType, MessagePayloads, ExtensionMessage } from '../types/messages';
import { log } from './logger';

const VALID_TYPES = new Set<string>([
  'SCAN_START', 'SCAN_RESULTS', 'SCAN_ERROR',
  'BATCH_START', 'BATCH_PAUSE', 'BATCH_CANCEL', 'BATCH_RESUME',
  'UNSUB_ATTEMPT', 'UNSUB_RESULT',
  'PROGRESS_UPDATE',
  'USER_ACTION', 'USER_CONFIRM', 'USER_BLOCK_SENDER',
  'PAGE_RESULT', 'PAGE_SCREENSHOT',
  'STORAGE_WARNING',
  'EXTRACT_IK',
]);

/**
 * Validate that an unknown value is a well-formed ExtensionMessage.
 * Returns the typed message or null if invalid.
 */
export function validateMessage(raw: unknown): ExtensionMessage | null {
  if (raw == null || typeof raw !== 'object') return null;

  const candidate = raw as Record<string, unknown>;
  if (typeof candidate['type'] !== 'string') return null;
  if (!VALID_TYPES.has(candidate['type'])) return null;

  return { type: candidate['type'] as MessageType, payload: candidate['payload'] } as ExtensionMessage;
}

/**
 * Send a typed message to the service worker (from content script or popup).
 * Returns the response from the message handler.
 */
export async function sendMessage<T extends MessageType>(
  type: T,
  payload: MessagePayloads[T],
): Promise<unknown> {
  const message: ExtensionMessage<T> = { type, payload };
  try {
    return await browser.runtime.sendMessage(message);
  } catch (error) {
    // "Receiving end does not exist" is expected when popup is closed
    const msg = error instanceof Error ? error.message : '';
    if (msg.includes('Receiving end does not exist')) {
      log.debug(`No listener for "${type}" (popup likely closed)`, 'messaging');
    } else {
      log.error(`Failed to send message "${type}"`, 'messaging', error);
    }
    throw error;
  }
}

/**
 * Register a typed message handler in the service worker.
 * Validates message shape before dispatching to handler.
 */
export function onMessage<T extends MessageType>(
  type: T,
  handler: (
    payload: MessagePayloads[T],
    sender: browser.runtime.MessageSender,
  ) => Promise<unknown> | void,
): void {
  browser.runtime.onMessage.addListener(
    (raw: unknown, sender: browser.runtime.MessageSender, sendResponse: (response?: unknown) => void) => {
      const msg = validateMessage(raw);
      if (!msg || msg.type !== type) return false;

      const result = handler(msg.payload as MessagePayloads[T], sender);

      if (result instanceof Promise) {
        result
          .then((response) => sendResponse(response))
          .catch((error) => {
            log.error(`Error handling message "${type}"`, 'messaging', error);
            sendResponse({ error: String(error) });
          });
        return true; // keep channel open for async response
      }

      return false;
    },
  );
}

/**
 * Send a message to a specific tab's content script.
 */
export async function sendMessageToTab<T extends MessageType>(
  tabId: number,
  type: T,
  payload: MessagePayloads[T],
): Promise<unknown> {
  const message: ExtensionMessage<T> = { type, payload };
  try {
    return await browser.tabs.sendMessage(tabId, message);
  } catch (error) {
    log.error(`Failed to send message to tab ${tabId}`, 'messaging', error);
    throw error;
  }
}
