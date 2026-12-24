import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vite-plus/test';
import { guardOutput } from '../../src/util/output.js';

describe('guardOutput', () => {
  const failures = (code: string) => {
    const stream = new EventEmitter();
    const seen: Error[] = [];
    guardOutput(stream, (error) => seen.push(error));
    const error = Object.assign(new Error(code), { code });
    stream.emit('error', error);
    return { seen, error };
  };

  it('ignores a reader that has gone', () => {
    expect(failures('EPIPE').seen).toEqual([]);
  });

  it('reports any other error', () => {
    const { seen, error } = failures('ENOSPC');
    expect(seen).toEqual([error]);
  });
});
