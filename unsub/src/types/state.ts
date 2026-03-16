/**
 * Agent controller state machine types.
 */

/** All possible agent states */
export type AgentState =
  | 'IDLE'
  | 'SCANNING'
  | 'AWAITING_REVIEW'
  | 'PROCESSING'
  | 'PAUSED_FOR_USER'
  | 'RESULTS'
  | 'SCAN_ERROR';

/** Unsubscribe execution path */
export type UnsubPath = 'A' | 'B' | 'C';

/** Outcome classification for a single unsubscribe attempt */
export type OutcomeStatus =
  | 'verified_success'
  | 'likely_success'
  | 'needs_user_confirmation'
  | 'failed'
  | 'skipped';

/** Reason the agent paused for user input */
export type PauseReason =
  | 'captcha'
  | 'login_wall'
  | 'payment_page'
  | 'account_closure'
  | 'complex_preference_center'
  | 'non_english'
  | 'confirm_email'
  | 'ambiguous';

/** A single sender/subscription record detected during scanning */
export interface SenderRecord {
  id: string;
  senderName: string;
  senderEmail: string;
  senderDomain: string;
  messageCount: number;
  listUnsubscribeUrl: string | null;
  hasRfc8058: boolean;
  bodyUnsubLink: string | null;
  detectedPath: UnsubPath;
  confidenceScore: number;
  detectionSignals: string[];
}

/** A group of sender records clustered by domain/list */
export interface SenderGroup {
  domain: string;
  displayName: string;
  totalMessages: number;
  senders: SenderRecord[];
}

/** Result of a single unsubscribe attempt */
export interface AttemptResult {
  senderId: string;
  path: UnsubPath;
  outcome: OutcomeStatus;
  method: string;
  summary: string;
  domSnapshot: string | null;
  screenshotDataUrl: string | null;
  pauseReason: PauseReason | null;
  timestamp: number;
  durationMs: number;
}

/** Batch processing progress */
export interface BatchProgress {
  currentIndex: number;
  total: number;
  currentSenderId: string | null;
  results: AttemptResult[];
  startedAt: number;
}

/** Persisted state for service worker recovery */
export interface PersistedState {
  state: AgentState;
  batchProgress: BatchProgress | null;
  pendingSenderIds: string[];
  pauseContext: {
    senderId: string;
    reason: PauseReason;
    screenshotDataUrl: string | null;
    pageUrl: string | null;
  } | null;
}
