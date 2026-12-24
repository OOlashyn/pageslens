import { cp, readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vite-plus/test';
import { ExitCode, run } from '../src/cli.js';
import { RULES } from '../src/lint/rules/index.js';
import pkg from '../package.json' with { type: 'json' };
import { cli, tempDir } from './helpers.js';

describe('cli', () => {
  it('prints the version', async () => {
    expect(await cli('--version')).toEqual({ code: ExitCode.Ok, out: `${pkg.version}\n`, err: '' });
  });

  it('returns the usage exit code for an unknown command', async () => {
    expect((await cli('nope')).code).toBe(ExitCode.Usage);
  });
});

describe('cli working folder', () => {
  it('takes relative paths from the given folder, and shows paths relative to it', async () => {
    const inFixtures = async (...argv: string[]) => {
      let out = '';
      const io = { out: (text: string) => (out += text), err: (text: string) => (out += text) };
      return { code: await run(argv, io, resolve('test/fixtures')), out };
    };
    const linted = await inFixtures('lint', 'ecoflux');
    expect(linted.code).toBe(ExitCode.Findings);
    expect(linted.out).toMatch(/^EcoFlux \(ecoflux\/\.powerpages-site\)\n/);

    const tested = await inFixtures('test', 'ecoflux', '--policy', 'policies/ecoflux.policy.yaml');
    expect(tested.code).toBe(ExitCode.Ok);
    expect(tested.out).toContain('policy policies/ecoflux.policy.yaml');

    const diffed = await inFixtures('diff', 'ecoflux', 'ecoflux');
    expect(diffed.out).toContain('No access changes in ecoflux/.powerpages-site');

    const aligned = await inFixtures('align', 'ecoflux', 'solution-ecoflux');
    expect(aligned.code, aligned.out).toBe(ExitCode.Ok);

    const out = join(await tempDir(), 'docs');
    const shown = relative(resolve('test/fixtures'), out).replaceAll('\\', '/');
    expect((await inFixtures('docs', 'ecoflux', '--out', out)).out).toContain(`to ${shown}:`);
  });
});

describe('cli without a current folder', () => {
  it('exits 2 when a command needs it, and still runs those that do not', async () => {
    const cwd = vi.spyOn(process, 'cwd').mockImplementation(() => {
      throw new Error('ENOENT: uv_cwd');
    });
    try {
      const io = { out: () => {}, err: () => {} };
      expect(await run(['--version'], io)).toBe(ExitCode.Ok);
      expect(await run(['explain'], io)).toBe(ExitCode.Ok);
      expect(await run(['lint', '/site'], io)).toBe(ExitCode.Usage);
    } finally {
      cwd.mockRestore();
    }
  });
});

describe('cli empty options', () => {
  const inFolder = async (cwd: string, ...argv: string[]) => {
    let text = '';
    const add = (part: string) => (text += part);
    return { code: await run(argv, { out: add, err: add }, cwd), text };
  };

  it('finds the nearest config and policy, as when they are not given', async () => {
    const cwd = await tempDir();
    const site = resolve('test/fixtures/ecoflux');
    await cp(site, join(cwd, 'site'), { recursive: true });
    await cp('test/fixtures/policies/ecoflux.policy.yaml', join(cwd, 'pageslens.policy.yaml'));
    await writeFile(join(cwd, 'pageslens.config.yaml'), 'rules: {}\n');
    const solution = resolve('test/fixtures/solution-ecoflux');
    for (const [args, option] of [
      [['lint', 'site'], '--config'],
      [['align', 'site', solution], '--config'],
      [['test', 'site'], '--policy'],
    ] as const) {
      const empty = await inFolder(cwd, ...args, option, '');
      expect(empty, args[0]).toEqual(await inFolder(cwd, ...args));
      expect(empty.code, empty.text).not.toBe(ExitCode.Usage);
    }
  });

  it('refuses an empty --out and writes nothing', async () => {
    const cwd = await tempDir();
    const result = await inFolder(cwd, 'docs', resolve('test/fixtures/ecoflux'), '--out', '');
    expect(result).toEqual({ code: ExitCode.Usage, text: 'error: --out needs a folder\n' });
    expect(await readdir(cwd)).toEqual([]);
  });
});

describe('cli unexpected errors', () => {
  const failing = async () => {
    let err = '';
    const io = {
      out: () => {
        throw new Error('boom');
      },
      err: (text: string) => (err += text),
    };
    return { code: await run(['explain'], io), err };
  };

  it('exits 2, never 1, and says how to get the stack trace', async () => {
    vi.stubEnv('PAGESLENS_DEBUG', '');
    expect(await failing()).toEqual({
      code: ExitCode.Usage,
      err: 'error: unexpected error: boom\n(set PAGESLENS_DEBUG=1 for the stack trace)\n',
    });
    vi.unstubAllEnvs();
  });

  it('prints the stack trace with PAGESLENS_DEBUG', async () => {
    vi.stubEnv('PAGESLENS_DEBUG', '1');
    const { code, err } = await failing();
    expect(code).toBe(ExitCode.Usage);
    expect(err).toMatch(/^error: unexpected error: Error: boom\n +at /);
    vi.unstubAllEnvs();
  });
});

describe('cli help', () => {
  it('ends the top-level help with the docs site', async () => {
    const result = await cli('--help');
    expect(result.code).toBe(ExitCode.Ok);
    expect(result.out).toMatch(/\nDocs: https:\/\/pageslens\.olashyn\.dev\n$/);
  });

  it('shows examples and the docs page for diff', async () => {
    const result = await cli('diff', '--help');
    expect(result.code).toBe(ExitCode.Ok);
    expect(result.out).toContain(
      '\nExamples:\n  pageslens diff origin/main HEAD --merge-base --site path/to/site\n',
    );
    expect(result.out).toMatch(/\nDocs: https:\/\/pageslens\.olashyn\.dev\/commands\/diff\/\n$/);
  });

  it('shows examples for align, and the same help through the help command', async () => {
    const result = await cli('help', 'align');
    expect(result.out).toContain('\nExamples:\n  pageslens align path/to/site path/to/solution\n');
    expect(result.out).toBe((await cli('align', '--help')).out);
  });

  it('shows the docs page without examples for lint', async () => {
    const result = await cli('lint', '--help');
    expect(result.out).not.toContain('Examples:');
    expect(result.out).toContain('Docs: https://pageslens.olashyn.dev/commands/lint/');
  });

  it("names the command's help after a usage error", async () => {
    const result = await cli('diff', 'origin/main');
    expect(result.code).toBe(ExitCode.Usage);
    expect(result.err).toBe(
      `error: missing required argument 'head'\n(run "pageslens diff --help" for usage)\n`,
    );
  });

  it('suggests the closest option, then names the help', async () => {
    const result = await cli('lint', '--formt', 'json');
    expect(result.code).toBe(ExitCode.Usage);
    expect(result.err).toBe(
      `error: unknown option '--formt'\n(Did you mean --format?)\n(run "pageslens lint --help" for usage)\n`,
    );
  });

  it('names the top-level help after an unknown command', async () => {
    const result = await cli('lnt');
    expect(result.err).toBe(
      `error: unknown command 'lnt'\n(Did you mean lint?)\n(run "pageslens --help" for usage)\n`,
    );
  });
});

describe('cli docs', () => {
  it('creates the folder, writes the pages and says where', async () => {
    const out = join(await tempDir(), 'docs', 'site');
    const result = await cli('docs', 'test/fixtures/ecoflux', '--out', out);
    expect(result.code).toBe(ExitCode.Ok);
    expect(result.out).toMatch(/^Wrote 3 pages to .*: index\.md, access-matrix\.md, webapi\.md\n$/);
    expect(await readFile(join(out, 'index.md'), 'utf8')).toMatch(/^# EcoFlux\n/);
  });

  it('exits 2 when the pages can not be written', async () => {
    const file = join(await tempDir(), 'docs');
    await writeFile(file, '');
    const result = await cli('docs', 'test/fixtures/ecoflux', '--out', file);
    expect(result.code).toBe(ExitCode.Usage);
    expect(result.err.startsWith(`error: can't write the docs to ${file}: EEXIST`)).toBe(true);
  });

  it('requires --out', async () => {
    const result = await cli('docs', 'test/fixtures/ecoflux');
    expect(result.code).toBe(ExitCode.Usage);
    expect(result.err).toMatch(/required option '--out <dir>'/);
  });
});

describe('cli lint', () => {
  it('exits 1 when there are errors', async () => {
    const result = await cli('lint', 'test/fixtures/broken');
    expect(result.code).toBe(ExitCode.Findings);
    expect(result.out).toContain('8 errors, 6 warnings, 1 info');
  });

  it('exits 0 when only warnings are left, naming the config file for an unused ignore', async () => {
    const config = join(await tempDir(), 'pageslens.config.yaml');
    await writeFile(
      config,
      'rules:\n  scope-relationship-missing: warning\nignore:\n  - files: [gone.yml]\n',
    );
    const result = await cli('lint', 'test/fixtures/ecoflux', '--config', config);
    expect(result.code).toBe(ExitCode.Ok);
    const shown = relative(process.cwd(), config).replaceAll('\\', '/');
    expect(result.out).toContain(`${shown}\n  warning  Ignore entry 1: file "gone.yml"`);
    expect(result.out).toContain('0 errors, 5 warnings, 0 info, 1 unused ignore');
  });

  it('writes JSON with --format json', async () => {
    const result = await cli('lint', 'test/fixtures/ecoflux', '--format', 'json');
    const output = JSON.parse(result.out);
    expect(output.site.path).toBe('test/fixtures/ecoflux/.powerpages-site');
    expect(output.findings).toHaveLength(5);
  });

  it('rejects an unknown format', async () => {
    const result = await cli('lint', 'test/fixtures/ecoflux', '--format', 'xml');
    expect(result.code).toBe(ExitCode.Usage);
    expect(result.err).toMatch(/Allowed choices are text, json/);
  });

  it('exits 2 with the problems when the site can not be read', async () => {
    const result = await cli('lint', 'test/fixtures');
    expect(result.code).toBe(ExitCode.Usage);
    expect(result.err).toMatch(
      /^error: No \.powerpages-site folder, website\.yml or unpacked solution/,
    );
  });

  it('exits 2 on a bad config', async () => {
    const result = await cli('lint', 'test/fixtures/ecoflux', '--config', 'missing.yaml');
    expect(result.code).toBe(ExitCode.Usage);
    expect(result.err).toMatch(/^error: Can't read config file/);
  });
});

describe('cli test', () => {
  const policy = (name: string) => `test/fixtures/policies/${name}.policy.yaml`;

  it('exits 0 when every statement passes', async () => {
    const result = await cli('test', 'test/fixtures/ecoflux', '--policy', policy('ecoflux'));
    expect(result.code).toBe(ExitCode.Ok);
    expect(result.out).toContain('12 passed, 0 failed');
  });

  it('exits 1 when a statement fails, and writes JSON with --format json', async () => {
    const result = await cli(
      'test',
      'test/fixtures/broken',
      '--policy',
      policy('broken'),
      '--format',
      'json',
    );
    expect(result.code).toBe(ExitCode.Findings);
    expect(JSON.parse(result.out).summary).toEqual({ passed: 12, failed: 12 });
  });

  it('exits 2 without a policy file, and on a policy error', async () => {
    const missing = await cli('test', 'test/fixtures/broken');
    expect(missing.code).toBe(ExitCode.Usage);
    expect(missing.err).toMatch(/^error: the policy can't be used\n {2}No pageslens\.policy\.yaml/);

    const file = join(await tempDir(), 'pageslens.policy.yaml');
    await writeFile(file, 'access:\n  - role "Nobody Here" can read contact\n');
    const result = await cli('test', 'test/fixtures/broken', '--policy', file);
    expect(result.code).toBe(ExitCode.Usage);
    expect(result.err).toMatch(/unknown role "Nobody Here"/);
  });
});

describe('cli explain', () => {
  it('prints the page of every rule from the folder the package ships', async () => {
    for (const { id } of RULES) {
      const result = await cli('explain', id);
      expect(result, id).toEqual({
        code: ExitCode.Ok,
        out: await readFile(`rules/${id}.md`, 'utf8'),
        err: '',
      });
      expect(result.out.startsWith(`# ${id}\n`), id).toBe(true);
    }
    expect(pkg.files).toContain('rules');
  });

  it('lists every rule, sorted, with its default severity and what it catches', async () => {
    const result = await cli('explain');
    expect(result.code).toBe(ExitCode.Ok);
    const lines = result.out.split('\n');
    const ids = lines.slice(0, RULES.length).map((line) => line.split(' ')[0]);
    expect(ids).toEqual(RULES.map((rule) => rule.id).sort());
    expect(lines[0]).toMatch(/^global-write-anonymous +warning +Global scope create/);
    expect(
      result.out.endsWith(
        '\n\nRun pageslens explain <rule> for why it matters and how to fix it.\n',
      ),
    ).toBe(true);
  });

  it('exits 2 for an unknown rule, with the closest one', async () => {
    const result = await cli('explain', 'role-unusd');
    expect(result).toEqual({
      code: ExitCode.Usage,
      out: '',
      err: 'error: unknown rule "role-unusd" (did you mean "role-unused"?); run pageslens explain for the list\n',
    });
    expect((await cli('explain', 'nothing-like-it')).err).toBe(
      'error: unknown rule "nothing-like-it"; run pageslens explain for the list\n',
    );
  });
});
