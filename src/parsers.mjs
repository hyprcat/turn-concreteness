import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';

/**
 * Normalize Claude Code (~/.claude/projects) and Codex CLI (~/.codex/sessions)
 * JSONL logs into a uniform sequence of acted turns. Zero dependencies.
 */

const ERR_TEXT_RE = /(?:^|\n)\s*(?:error\b|err:|exception:|traceback|command failed|exit code [1-9]|exited with code [1-9]|ENOENT|EACCES|syntaxerror|typeerror|failed to apply|patch failed|no match found|old_string not found)/i;

function flattenContent(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((c) => {
        if (typeof c === 'string') return c;
        if (c && typeof c === 'object') return String(c.text ?? c.content ?? '');
        return '';
      })
      .join('\n');
  }
  return '';
}

function extractTarget(name, input) {
  if (!input || typeof input !== 'object') return '';
  const fp = input.file_path ?? input.path ?? input.notebook_path ?? input.pattern ?? input.url;
  if (typeof fp === 'string' && fp) return fp;
  const cmd = input.command ?? input.cmd;
  if (typeof cmd === 'string' && cmd) return cmd.trim().slice(0, 140);
  const q = input.query;
  if (typeof q === 'string' && q) return q.slice(0, 100);
  return name;
}

export function parseClaudeSession(filePath) {
  const lines = readFileSync(filePath, 'utf8').split('\n');
  const resultsById = new Map();
  const assistantGroups = [];
  let title = '';

  for (const line of lines) {
    if (!line.trim()) continue;
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      continue;
    }
    if (row.type === 'custom-title' && typeof row.customTitle === 'string') {
      title = row.customTitle;
    }
    if (row.type === 'user' && row.message) {
      const content = row.message.content;
      if (!title && typeof content === 'string' && content.trim() && !content.startsWith('<')) {
        title = content.trim().split('\n')[0].slice(0, 64);
      }
      if (Array.isArray(content)) {
        for (const item of content) {
          if (item && item.type === 'tool_result' && item.tool_use_id) {
            const txt = flattenContent(item.content);
            resultsById.set(item.tool_use_id, {
              isErrorFlag: Boolean(item.is_error),
              output: txt.slice(0, 4000),
            });
          }
        }
      }
    }
    if (row.type === 'assistant' && row.message && Array.isArray(row.message.content)) {
      const calls = row.message.content.filter((c) => c && c.type === 'tool_use');
      if (calls.length === 0) continue;
      const u = row.message.usage ?? {};
      const inputTokens = Number(u.input_tokens ?? 0) + Number(u.cache_creation_input_tokens ?? 0) + Number(u.cache_read_input_tokens ?? 0);
      const outputTokens = Number(u.output_tokens ?? 0);
      const msgId = row.message.id ?? `${assistantGroups.length}`;
      const prev = assistantGroups[assistantGroups.length - 1];
      if (prev && prev.msgId === msgId) {
        prev.calls.push(...calls);
        prev.inputTokens = Math.max(prev.inputTokens, inputTokens);
        prev.outputTokens = Math.max(prev.outputTokens, outputTokens);
      } else {
        assistantGroups.push({ msgId, calls, inputTokens, outputTokens });
      }
    }
  }

  const SHELL_NAME_RE = /^(?:Bash|exec_command|shell|shell_command|run_command)$/i;
  const turns = assistantGroups.map((g, idx) => {
    const tools = g.calls.map((c) => {
      const name = String(c.name ?? 'tool');
      const res = resultsById.get(c.id) ?? { isErrorFlag: false, output: '' };
      const isError = res.isErrorFlag || (SHELL_NAME_RE.test(name) && ERR_TEXT_RE.test(res.output));
      return {
        name,
        input: c.input && typeof c.input === 'object' ? c.input : {},
        target: extractTarget(name, c.input),
        isError,
        output: res.output,
      };
    });
    const ok = tools.every((t) => !t.isError);
    const output = tools.map((t) => t.output).join('\n').trim();
    return {
      turn: idx + 1,
      ok,
      tools,
      output,
      inputTokens: g.inputTokens,
      outputTokens: g.outputTokens,
    };
  });

  return {
    source: 'claude-code',
    id: basename(filePath, '.jsonl'),
    filePath,
    title: title || basename(filePath, '.jsonl').slice(0, 24),
    turns,
  };
}

export function parseCodexSession(filePath) {
  const lines = readFileSync(filePath, 'utf8').split('\n');
  const calls = [];
  const resultsById = new Map();
  let title = '';

  for (const line of lines) {
    if (!line.trim()) continue;
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      continue;
    }
    const p = row.payload ?? row;
    if (!p || typeof p !== 'object') continue;
    if (p.type === 'message' && p.role === 'user' && !title) {
      const txt = flattenContent(p.content).trim();
      if (txt) title = txt.split('\n')[0].slice(0, 64);
    }
    if (p.type === 'function_call' || p.type === 'custom_tool_call') {
      let parsedInput = {};
      if (typeof p.arguments === 'string') {
        try {
          parsedInput = JSON.parse(p.arguments);
        } catch {
          parsedInput = { command: p.arguments };
        }
      } else if (typeof p.input === 'string') {
        parsedInput = { patch: p.input };
      }
      calls.push({
        id: p.call_id ?? String(calls.length),
        name: String(p.name ?? 'shell'),
        input: parsedInput,
      });
    }
    if (p.type === 'function_call_output' || p.type === 'custom_tool_call_output') {
      const txt = typeof p.output === 'string' ? p.output : JSON.stringify(p.output ?? '');
      const exitFail = /exit code:\s*[1-9]|"exit_code"\s*:\s*[1-9]/i.test(txt);
      resultsById.set(p.call_id, {
        isError: exitFail || ERR_TEXT_RE.test(txt),
        output: txt.slice(0, 4000),
      });
    }
  }

  const turns = calls.map((c, idx) => {
    const res = resultsById.get(c.id) ?? { isError: false, output: '' };
    return {
      turn: idx + 1,
      ok: !res.isError,
      tools: [
        {
          name: c.name,
          input: c.input,
          target: extractTarget(c.name, c.input),
          isError: res.isError,
          output: res.output,
        },
      ],
      output: res.output,
      inputTokens: 0,
      outputTokens: 0,
    };
  });

  return {
    source: 'codex',
    id: basename(filePath, '.jsonl'),
    filePath,
    title: title || basename(filePath, '.jsonl').slice(0, 24),
    turns,
  };
}

export function parseSessionFile(filePath) {
  const head = readFileSync(filePath, 'utf8').slice(0, 8000);
  if (head.includes('"function_call"') || head.includes('"response_item"') || head.includes('"session_meta"')) {
    return parseCodexSession(filePath);
  }
  return parseClaudeSession(filePath);
}

function walkJsonl(dir, out = [], maxDepth = 4, depth = 0) {
  if (depth > maxDepth || !existsSync(dir)) return out;
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const full = join(dir, e.name);
    if (e.isDirectory()) {
      walkJsonl(full, out, maxDepth, depth + 1);
    } else if (e.isFile() && e.name.endsWith('.jsonl')) {
      try {
        const st = statSync(full);
        if (st.size > 512) out.push({ path: full, mtime: st.mtimeMs });
      } catch {}
    }
  }
  return out;
}

export function discoverSessions(limit = 10) {
  const home = homedir();
  const candidates = [
    ...walkJsonl(join(home, '.claude', 'projects'), [], 3),
    ...walkJsonl(join(home, '.codex', 'sessions'), [], 4),
  ];
  candidates.sort((a, b) => b.mtime - a.mtime);
  return candidates.slice(0, limit).map((c) => c.path);
}
