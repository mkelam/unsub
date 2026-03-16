/**
 * Structured logging utility with levels.
 * All extension logging goes through this module for consistent formatting
 * and the ability to control verbosity.
 */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LOG_LEVELS: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
};

const PREFIX = '[Unsub]';

// TEMPORARY: Enable debug logging to trace URL extraction issues
let currentLevel: LogLevel = 'debug';

export function setLogLevel(level: LogLevel): void {
  currentLevel = level;
}

function shouldLog(level: LogLevel): boolean {
  return LOG_LEVELS[level] >= LOG_LEVELS[currentLevel];
}

function formatContext(context?: string): string {
  return context ? `${PREFIX}[${context}]` : PREFIX;
}

export const log = {
  debug(message: string, context?: string, ...args: unknown[]): void {
    if (shouldLog('debug')) {
      // eslint-disable-next-line no-console
      console.debug(formatContext(context), message, ...args);
    }
  },

  info(message: string, context?: string, ...args: unknown[]): void {
    if (shouldLog('info')) {
      // eslint-disable-next-line no-console
      console.info(formatContext(context), message, ...args);
    }
  },

  warn(message: string, context?: string, ...args: unknown[]): void {
    if (shouldLog('warn')) {
      console.warn(formatContext(context), message, ...args);
    }
  },

  error(message: string, context?: string, ...args: unknown[]): void {
    if (shouldLog('error')) {
      console.error(formatContext(context), message, ...args);
    }
  },
};
