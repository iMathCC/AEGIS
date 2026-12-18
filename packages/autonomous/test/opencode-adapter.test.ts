import { describe, expect, it } from 'vitest';
import { buildOpenCodeArgs, runOpenCode } from '../src/opencode-adapter.js';

describe('opencode-adapter', () => {
  it('monta args com formato json e auto', () => {
    const args = buildOpenCodeArgs({
      cwd: '.',
      prompt: 'hello',
      timeoutMs: 1000,
      model: 'opencode/big-pickle',
    });
    expect(args).toContain('run');
    expect(args).toContain('--format');
    expect(args).toContain('json');
    expect(args).toContain('--auto');
    expect(args).toContain('--model');
    expect(args).toContain('opencode/big-pickle');
    expect(args[args.length - 1]).toBe('hello');
  });

  it('captura saída json e session id', async () => {
    const res = await runOpenCode({
      cwd: process.cwd(),
      prompt: 'ignored',
      timeoutMs: 10_000,
      command: process.execPath,
      args: [
        '-e',
        "console.log(JSON.stringify({type:'text',sessionID:'ses_test',part:{type:'text',text:'OK'}}))",
      ],
    });
    expect(res.ok).toBe(true);
    expect(res.sessionId).toBe('ses_test');
    expect(res.text).toBe('OK');
  });

  it('retorna falha com exit code', async () => {
    const res = await runOpenCode({
      cwd: process.cwd(),
      prompt: 'ignored',
      timeoutMs: 10_000,
      command: process.execPath,
      args: ['-e', 'process.exit(2)'],
    });
    expect(res.ok).toBe(false);
    expect(res.exitCode).toBe(2);
  });

  it('respeita timeout', async () => {
    const res = await runOpenCode({
      cwd: process.cwd(),
      prompt: 'ignored',
      timeoutMs: 200,
      command: process.execPath,
      args: ['-e', 'setTimeout(()=>{}, 5000)'],
    });
    expect(res.ok).toBe(false);
    expect(res.timedOut).toBe(true);
  });
});
