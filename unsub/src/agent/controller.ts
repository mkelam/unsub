/**
 * Agent controller — finite state machine orchestrator.
 * Runs in the service worker. Manages scan → review → batch → results flow.
 */

import type {
  AgentState,
  BatchProgress,
  PersistedState,
  AttemptResult,
  PauseReason,
} from '../types/state';

/** Valid state transitions */
const VALID_TRANSITIONS: Record<AgentState, AgentState[]> = {
  IDLE: ['SCANNING'],
  SCANNING: ['AWAITING_REVIEW', 'SCAN_ERROR'],
  SCAN_ERROR: ['IDLE', 'SCANNING'],
  AWAITING_REVIEW: ['PROCESSING', 'IDLE', 'SCANNING'],
  PROCESSING: ['PAUSED_FOR_USER', 'RESULTS'],
  PAUSED_FOR_USER: ['PROCESSING', 'RESULTS'],
  RESULTS: ['IDLE', 'SCANNING'],
};

export class AgentController {
  private _state: AgentState = 'IDLE';
  private _batchProgress: BatchProgress | null = null;
  private _pendingSenderIds: string[] = [];
  private _pauseContext: PersistedState['pauseContext'] = null;

  get state(): AgentState {
    return this._state;
  }

  get batchProgress(): BatchProgress | null {
    return this._batchProgress;
  }

  get pauseContext(): PersistedState['pauseContext'] {
    return this._pauseContext;
  }

  /**
   * Transition to a new state. Throws if the transition is invalid.
   */
  transition(to: AgentState): void {
    const allowed = VALID_TRANSITIONS[this._state];
    if (!allowed?.includes(to)) {
      throw new Error(`Invalid state transition: ${this._state} → ${to}`);
    }
    this._state = to;
  }

  /**
   * Start a new batch processing run.
   */
  startBatch(senderIds: string[]): void {
    this.transition('PROCESSING');
    this._pendingSenderIds = [...senderIds];
    this._batchProgress = {
      currentIndex: 0,
      total: senderIds.length,
      currentSenderId: senderIds[0] ?? null,
      results: [],
      startedAt: Date.now(),
    };
  }

  /**
   * Record the result of the current sender and advance to the next.
   */
  recordResult(result: AttemptResult): void {
    if (!this._batchProgress) return;

    this._batchProgress.results.push(result);
    this._batchProgress.currentIndex++;

    const nextId = this._pendingSenderIds[this._batchProgress.currentIndex];
    this._batchProgress.currentSenderId = nextId ?? null;

    // If all done, transition to RESULTS
    if (this._batchProgress.currentIndex >= this._batchProgress.total) {
      this.transition('RESULTS');
    }
  }

  /**
   * Pause the batch for user input.
   */
  pauseForUser(senderId: string, reason: PauseReason, screenshotDataUrl: string | null, pageUrl: string | null): void {
    this.transition('PAUSED_FOR_USER');
    this._pauseContext = { senderId, reason, screenshotDataUrl, pageUrl };
  }

  /**
   * Resume after user handles the paused item.
   */
  resume(): void {
    this.transition('PROCESSING');
    this._pauseContext = null;
  }

  /**
   * Cancel the batch, keeping partial results.
   */
  cancel(): void {
    this.transition('RESULTS');
    this._pauseContext = null;
  }

  /**
   * Reset to idle state.
   */
  reset(): void {
    this._state = 'IDLE';
    this._batchProgress = null;
    this._pendingSenderIds = [];
    this._pauseContext = null;
  }

  /**
   * Serialize state for persistence in chrome.storage.session.
   */
  serialize(): PersistedState {
    return {
      state: this._state,
      batchProgress: this._batchProgress,
      pendingSenderIds: this._pendingSenderIds,
      pauseContext: this._pauseContext,
    };
  }

  /**
   * Restore state from chrome.storage.session after service worker restart.
   */
  restore(persisted: PersistedState): void {
    this._state = persisted.state;
    this._batchProgress = persisted.batchProgress;
    this._pendingSenderIds = persisted.pendingSenderIds;
    this._pauseContext = persisted.pauseContext;
  }
}
