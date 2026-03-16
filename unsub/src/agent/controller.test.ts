import { describe, it, expect } from 'vitest';
import { AgentController } from './controller';

describe('AgentController', () => {
  it('starts in IDLE state', () => {
    const controller = new AgentController();
    expect(controller.state).toBe('IDLE');
  });

  it('transitions from IDLE to SCANNING', () => {
    const controller = new AgentController();
    controller.transition('SCANNING');
    expect(controller.state).toBe('SCANNING');
  });

  it('transitions from SCANNING to AWAITING_REVIEW', () => {
    const controller = new AgentController();
    controller.transition('SCANNING');
    controller.transition('AWAITING_REVIEW');
    expect(controller.state).toBe('AWAITING_REVIEW');
  });

  it('throws on invalid transition', () => {
    const controller = new AgentController();
    expect(() => controller.transition('PROCESSING')).toThrow(
      'Invalid state transition: IDLE → PROCESSING',
    );
  });

  it('starts a batch and tracks progress', () => {
    const controller = new AgentController();
    controller.transition('SCANNING');
    controller.transition('AWAITING_REVIEW');
    controller.startBatch(['sender-1', 'sender-2', 'sender-3']);

    expect(controller.state).toBe('PROCESSING');
    expect(controller.batchProgress?.total).toBe(3);
    expect(controller.batchProgress?.currentIndex).toBe(0);
    expect(controller.batchProgress?.currentSenderId).toBe('sender-1');
  });

  it('records results and advances through batch', () => {
    const controller = new AgentController();
    controller.transition('SCANNING');
    controller.transition('AWAITING_REVIEW');
    controller.startBatch(['sender-1', 'sender-2']);

    controller.recordResult({
      senderId: 'sender-1',
      path: 'A',
      outcome: 'verified_success',
      method: 'RFC 8058 POST',
      summary: 'Unsubscribed via RFC 8058',
      domSnapshot: null,
      screenshotDataUrl: null,
      pauseReason: null,
      timestamp: Date.now(),
      durationMs: 500,
    });

    expect(controller.batchProgress?.currentIndex).toBe(1);
    expect(controller.batchProgress?.currentSenderId).toBe('sender-2');
  });

  it('transitions to RESULTS when batch completes', () => {
    const controller = new AgentController();
    controller.transition('SCANNING');
    controller.transition('AWAITING_REVIEW');
    controller.startBatch(['sender-1']);

    controller.recordResult({
      senderId: 'sender-1',
      path: 'A',
      outcome: 'verified_success',
      method: 'RFC 8058 POST',
      summary: 'Done',
      domSnapshot: null,
      screenshotDataUrl: null,
      pauseReason: null,
      timestamp: Date.now(),
      durationMs: 500,
    });

    expect(controller.state).toBe('RESULTS');
  });

  it('pauses for user and resumes', () => {
    const controller = new AgentController();
    controller.transition('SCANNING');
    controller.transition('AWAITING_REVIEW');
    controller.startBatch(['sender-1', 'sender-2']);

    controller.pauseForUser('sender-1', 'captcha', null, 'https://example.com/unsub');
    expect(controller.state).toBe('PAUSED_FOR_USER');
    expect(controller.pauseContext?.reason).toBe('captcha');

    controller.resume();
    expect(controller.state).toBe('PROCESSING');
    expect(controller.pauseContext).toBeNull();
  });

  it('cancels batch with partial results', () => {
    const controller = new AgentController();
    controller.transition('SCANNING');
    controller.transition('AWAITING_REVIEW');
    controller.startBatch(['sender-1', 'sender-2', 'sender-3']);

    controller.cancel();
    expect(controller.state).toBe('RESULTS');
  });

  it('resets to IDLE', () => {
    const controller = new AgentController();
    controller.transition('SCANNING');
    controller.transition('AWAITING_REVIEW');
    controller.startBatch(['sender-1']);
    controller.reset();

    expect(controller.state).toBe('IDLE');
    expect(controller.batchProgress).toBeNull();
  });

  it('serializes and restores state', () => {
    const controller = new AgentController();
    controller.transition('SCANNING');
    controller.transition('AWAITING_REVIEW');
    controller.startBatch(['sender-1', 'sender-2']);

    const serialized = controller.serialize();

    const restored = new AgentController();
    restored.restore(serialized);

    expect(restored.state).toBe('PROCESSING');
    expect(restored.batchProgress?.total).toBe(2);
    expect(restored.batchProgress?.currentSenderId).toBe('sender-1');
  });
});
