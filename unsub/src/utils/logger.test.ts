import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { log, setLogLevel } from './logger';

describe('logger', () => {
  const spies = {
    debug: vi.spyOn(console, 'debug').mockImplementation(() => {}),
    info: vi.spyOn(console, 'info').mockImplementation(() => {}),
    warn: vi.spyOn(console, 'warn').mockImplementation(() => {}),
    error: vi.spyOn(console, 'error').mockImplementation(() => {}),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    setLogLevel('debug'); // show all levels by default in tests
  });

  afterEach(() => {
    setLogLevel('info'); // restore default
  });

  it('logs debug messages with [Unsub] prefix', () => {
    log.debug('test message', 'test-ctx');
    expect(spies.debug).toHaveBeenCalledWith('[Unsub][test-ctx]', 'test message');
  });

  it('logs info messages', () => {
    log.info('info msg');
    expect(spies.info).toHaveBeenCalledWith('[Unsub]', 'info msg');
  });

  it('logs warn messages', () => {
    log.warn('warn msg', 'ctx');
    expect(spies.warn).toHaveBeenCalledWith('[Unsub][ctx]', 'warn msg');
  });

  it('logs error messages with extra args', () => {
    const err = new Error('boom');
    log.error('error msg', 'ctx', err);
    expect(spies.error).toHaveBeenCalledWith('[Unsub][ctx]', 'error msg', err);
  });

  it('respects log level filtering', () => {
    setLogLevel('warn');
    log.debug('should not appear');
    log.info('should not appear');
    log.warn('should appear');
    log.error('should appear');

    expect(spies.debug).not.toHaveBeenCalled();
    expect(spies.info).not.toHaveBeenCalled();
    expect(spies.warn).toHaveBeenCalledOnce();
    expect(spies.error).toHaveBeenCalledOnce();
  });

  it('error level only shows errors', () => {
    setLogLevel('error');
    log.debug('no');
    log.info('no');
    log.warn('no');
    log.error('yes');

    expect(spies.debug).not.toHaveBeenCalled();
    expect(spies.info).not.toHaveBeenCalled();
    expect(spies.warn).not.toHaveBeenCalled();
    expect(spies.error).toHaveBeenCalledOnce();
  });
});
