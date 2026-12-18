import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';

import type { OpenCodeCostInfo } from './types.ts';

export interface OpenCodeRunRequest {
  cwd: string;
  prompt: string;
  model?: string;
  sessionId?: string;
  continueLast?: boolean;
  title?: string;
  timeoutMs: number;
  command?: string;
  args?: string[];
  env?: NodeJS.ProcessEnv;
}

export interface OpenCodeRunResult {
  ok: boolean;
  exitCode: number | null;
  sessionId?: string;
  model?: string;
  text: string;
  events: unknown[];
  stderr: string;
  timedOut: boolean;
  error?: string;
  cost: OpenCodeCostInfo;
}

function unknownCost(note: string): OpenCodeCostInfo {
  return { measured: false, note };
}

function extractCost(events: unknown[]): OpenCodeCostInfo {
  let total: number | undefined;
  let inputTokens: number | undefined;
  let outputTokens: number | undefined;
  for (const raw of events) {
    if (!raw || typeof raw !== 'object') continue;
    const evt = raw as Record<string, unknown>;
    const part = evt.part as Record<string, unknown> | undefined;
    const sources = [evt, part].filter(Boolean) as Record<string, unknown>[];
    for (const src of sources) {
      const cost = src.cost;
      if (typeof cost === 'number' && Number.isFinite(cost)) total = cost;
      if (cost && typeof cost === 'object') {
        const c = cost as Record<string, unknown>;
        if (typeof c.total === 'number') total = c.total;
        if (typeof c.input === 'number') inputTokens = c.input;
        if (typeof c.output === 'number') outputTokens = c.output;
      }
      const tokens = src.tokens;
      if (tokens && typeof tokens === 'object') {
        const t = tokens as Record<string, unknown>;
        if (typeof t.input === 'number') inputTokens = t.input;
        if (typeof t.output === 'number') outputTokens = t.output;
      }
    }
  }
  if (total !== undefined || inputTokens !== undefined || outputTokens !== undefined) {
    return {
      measured: total !== undefined,
      total,
      inputTokens,
      outputTokens,
      currency: total !== undefined ? 'USD' : undefined,
      source: 'opencode-json',
      note:
        total === undefined
          ? 'Tokens observados; custo monetário não informado pelo adapter.'
          : undefined,
    };
  }
  return unknownCost('Custo/consumo não informado pelo OpenCode neste formato de evento.');
}

export function buildOpenCodeArgs(req: OpenCodeRunRequest): string[] {
  const args = ['run', '--format', 'json', '--auto'];
  if (req.model) args.push('--model', req.model);
  if (req.sessionId) args.push('--session', req.sessionId);
  else if (req.continueLast) args.push('--continue');
  if (req.title) args.push('--title', req.title);
  args.push(req.prompt);
  return args;
}

export async function runOpenCode(req: OpenCodeRunRequest): Promise<OpenCodeRunResult> {
  const command = req.command ?? 'opencode';
  const args = req.args ?? buildOpenCodeArgs(req);
  mkdirSync(req.cwd, { recursive: true });

  return await new Promise<OpenCodeRunResult>((resolve) => {
    const child = spawn(command, args, {
      cwd: req.cwd,
      env: { ...process.env, ...req.env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const events: unknown[] = [];
    let sessionId: string | undefined;
    let model: string | undefined = req.model;
    let text = '';

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGTERM');
      setTimeout(() => child.kill('SIGKILL'), 5000).unref();
    }, req.timeoutMs);

    const ingest = (line: string) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      try {
        const evt = JSON.parse(trimmed) as Record<string, unknown>;
        events.push(evt);
        if (typeof evt.sessionID === 'string') sessionId = evt.sessionID;
        if (typeof evt.model === 'string') model = evt.model;
        const part = evt.part as Record<string, unknown> | undefined;
        if (evt.type === 'text' && typeof part?.text === 'string') text = part.text;
      } catch {
        // ignore non-json lines
      }
    };

    child.stdout.on('data', (chunk: Buffer | string) => {
      stdout += String(chunk);
      const lines = stdout.split(/\r?\n/);
      stdout = lines.pop() ?? '';
      for (const line of lines) ingest(line);
    });
    child.stderr.on('data', (chunk: Buffer | string) => {
      stderr += String(chunk);
      if (stderr.length > 20_000) stderr = stderr.slice(-20_000);
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      resolve({
        ok: false,
        exitCode: null,
        sessionId,
        model,
        text,
        events,
        stderr,
        timedOut,
        error: error.message,
        cost: extractCost(events),
      });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      const leftover = stdout.trim();
      if (leftover) ingest(leftover);
      const ok = code === 0 && !timedOut;
      resolve({
        ok,
        exitCode: code,
        sessionId,
        model,
        text,
        events,
        stderr,
        timedOut,
        error: timedOut
          ? `Timeout após ${req.timeoutMs}ms`
          : code === 0
            ? undefined
            : `Exit code ${String(code)}`,
        cost: extractCost(events),
      });
    });
  });
}
