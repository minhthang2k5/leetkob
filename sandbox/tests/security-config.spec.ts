import { describe, expect, it } from 'vitest';
import { DEFAULT_LIMITS } from '../src';
import {
  COMPILATION_BUDGET,
  containerArguments,
  dockerCommand,
  dockerExecutable
} from '../src/docker';
import { isAbsolute } from 'node:path';

describe('sandbox launch policy', () => {
  it('uses an absolute Docker executable even when PATH has no Docker', async () => {
    const saved = process.env.PATH;
    process.env.PATH = '';
    try {
      expect(isAbsolute(dockerExecutable())).toBe(true);
      expect(await dockerCommand(['version', '--format', '{{.Server.Version}}'])).toMatch(
        /^\d+\.\d+/
      );
    } finally {
      if (saved === undefined) delete process.env.PATH;
      else process.env.PATH = saved;
    }
  });
  it.each(['compile', 'run'] as const)('isolates the %s phase', (mode) => {
    const args = containerArguments('test-container', DEFAULT_LIMITS, mode);
    for (const [flag, value] of [
      ['--network', 'none'],
      ['--user', '1000:1000'],
      ['--memory', '256m'],
      ['--memory-swap', '256m'],
      ['--pids-limit', '16'],
      ['--cap-drop', 'ALL'],
      ['--security-opt', 'no-new-privileges'],
      ['--log-driver', 'none']
    ])
      expect(args[args.indexOf(flag) + 1]).toBe(value);
    expect(args).toContain('--read-only');
    for (const forbidden of [
      '-v',
      '--volume',
      '--mount',
      '--privileged',
      '-e',
      '--env',
      '--env-file'
    ]) {
      expect(args).not.toContain(forbidden);
    }
    expect(args.join(' ')).not.toContain('docker.sock');
    expect(args[args.indexOf('--tmpfs') + 1]).toContain(
      '/work:rw,exec,nosuid,nodev,size=64m'
    );
  });

  it('keeps compile at 256 MB and 64 processes even when lab run limits are tighter', () => {
    const labLimits = { ...DEFAULT_LIMITS, cpuSeconds: 5, wallSeconds: 15, memoryMb: 64 };
    const compileArgs = containerArguments(
      'compile-c',
      { ...labLimits, ...COMPILATION_BUDGET },
      'compile'
    );
    const runArgs = containerArguments('run-c', labLimits, 'run');

    expect(compileArgs[compileArgs.indexOf('--memory') + 1]).toBe('256m');
    expect(compileArgs[compileArgs.indexOf('--memory-swap') + 1]).toBe('256m');
    expect(compileArgs[compileArgs.indexOf('--pids-limit') + 1]).toBe('64');
    expect(runArgs[runArgs.indexOf('--memory') + 1]).toBe('64m');
    expect(runArgs[runArgs.indexOf('--memory-swap') + 1]).toBe('64m');
    expect(runArgs[runArgs.indexOf('--pids-limit') + 1]).toBe('16');
  });
});
