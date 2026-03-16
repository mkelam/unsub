/**
 * All extension message types — single source of truth.
 * Every message between content scripts, service worker, and UI goes through these types.
 */

export type MessageType =
  | 'SCAN_START'
  | 'SCAN_RESULTS'
  | 'SCAN_ERROR'
  | 'EXPORT_SCAN'
  | 'BATCH_START'
  | 'BATCH_PAUSE'
  | 'BATCH_CANCEL'
  | 'BATCH_RESUME'
  | 'UNSUB_ATTEMPT'
  | 'UNSUB_RESULT'
  | 'PROGRESS_UPDATE'
  | 'USER_ACTION'
  | 'USER_CONFIRM'
  | 'USER_BLOCK_SENDER'
  | 'PAGE_RESULT'
  | 'PAGE_SCREENSHOT'
  | 'STORAGE_WARNING'
  | 'EXTRACT_IK';

import type { SenderGroup, AttemptResult, BatchProgress, AgentState } from './state';

/** Payload definitions for each message type */
export interface MessagePayloads {
  SCAN_START: undefined;
  SCAN_RESULTS: { groups: SenderGroup[] };
  SCAN_ERROR: { error: string; recoverable: boolean };
  EXPORT_SCAN: undefined;
  BATCH_START: { senderIds: string[] };
  BATCH_PAUSE: undefined;
  BATCH_CANCEL: undefined;
  BATCH_RESUME: undefined;
  UNSUB_ATTEMPT: { senderId: string; path: 'A' | 'B' | 'C' };
  UNSUB_RESULT: { senderId: string; result: AttemptResult };
  PROGRESS_UPDATE: { progress: BatchProgress; state: AgentState };
  USER_ACTION: { action: 'unsubscribe' | 'reduce_frequency' | 'block'; senderId: string };
  USER_CONFIRM: { senderId: string; confirmed: boolean };
  USER_BLOCK_SENDER: { senderDomain: string };
  PAGE_RESULT: { senderId: string; html: string; url: string };
  PAGE_SCREENSHOT: { senderId: string; dataUrl: string };
  STORAGE_WARNING: { usagePercent: number; message: string };
  EXTRACT_IK: undefined;
}

/** A typed message envelope */
export interface ExtensionMessage<T extends MessageType = MessageType> {
  type: T;
  payload: MessagePayloads[T];
}
