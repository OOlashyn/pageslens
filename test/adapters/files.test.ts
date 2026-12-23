import { describe, expect, it } from 'vite-plus/test';
import { readAhead, type FileSource } from '../../src/adapters/files.js';

function source(read: FileSource['read']): FileSource {
  return { root: '/site', label: 'site', list: () => Promise.resolve([]), read };
}

describe('readAhead', () => {
  it('reads each file once, a limited number at a time', async () => {
    const reads: string[] = [];
    let open = 0;
    let most = 0;
    const slow = source(async (file) => {
      reads.push(file);
      most = Math.max(most, ++open);
      await new Promise((resolve) => setTimeout(resolve, 1));
      open--;
      return `text of ${file}`;
    });
    const files = Array.from({ length: 100 }, (_, i) => `${i}.yml`);
    const ready = await readAhead(slow, [...files, '0.yml']);
    expect(most).toBe(32);
    expect(await ready.read('42.yml')).toBe('text of 42.yml');
    expect(reads.toSorted()).toEqual(files.toSorted());
  });

  it('reads any other file when asked for it', async () => {
    const ready = await readAhead(
      source((file) => Promise.resolve(file)),
      [],
    );
    expect(await ready.read('other.yml')).toBe('other.yml');
  });

  it('fails when a file can not be read', async () => {
    const broken = source(() => Promise.reject(new Error('EACCES')));
    await expect(readAhead(broken, ['a.yml', 'b.yml'])).rejects.toThrow('EACCES');
  });
});
