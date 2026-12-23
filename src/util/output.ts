import type { EventEmitter } from 'node:events';

/**
 * Handles errors writing to stdout or stderr. Without a listener, Node.js stops with a stack trace
 * and exit code 1. When the reader has gone (`pageslens lint | head`), the rest of the output isn't
 * wanted, so that's no error; anything else, such as a full disk, goes to `onFailure`.
 */
export function guardOutput(stream: EventEmitter, onFailure: (error: Error) => void): void {
  stream.on('error', (error: NodeJS.ErrnoException) => {
    if (error.code !== 'EPIPE') onFailure(error);
  });
}
