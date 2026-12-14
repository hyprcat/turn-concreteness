/**
 * Deterministic 10-class Turn Concreteness & Causal Blast-Radius analyzer.
 * Implements Algorithm 1 from https://hypr.cat/blog/concreteness-of-a-turn/
 */

export const WASTE_CLASSES = [
  'error_retry',
  'silent_noop',
  'backtrack',
  'same_state_thrash',
  'anxiety_verify',
  'verify_waste',
  'parse_debug_loop',
  'split_transaction',
  'widget_thrash',
  'over_research',
];

const WRITE_TOOL_RE = /^(?:Edit|Write|MultiEdit|NotebookEdit|apply_patch|write_file|edit_file|replace_file)/i;
const READ_TOOL_RE = /^(?:Read|Grep|Glob|LS|WebFetch|WebSearch|read_file|list_dir|grep_search|find_by_name)/i;
const LEDGER_TOOL_RE = /^(?:TodoWrite|TodoRead|TaskCreate|TaskUpdate|TaskList|update_plan)/i;
const SHELL_TOOL_RE = /^(?:Bash|exec_command|shell|shell_command|run_command)/i;

const SHELL_WRITE_RE = /\b(?:git\s+(?:commit|push|add|apply|merge|rebase)|npm\s+(?:install|uninstall|publish)|pip\s+install|rm\s|mv\s|cp\s|mkdir\s|touch\s|sed\s+-i|tee\s)|[^2]>\s*\S/;
const SHELL_ANXIETY_RE = /^\s*(?:git\s+(?:status|diff(?:\s+--stat)?|log\s+-n\s*[1-5]|branch)|ls(?:\s+-[la]+)?|pwd|cat\s+\S+)\s*$/;
const SHELL_REVERT_RE = /\bgit\s+(?:checkout\s+--|restore\s|reset\s+--hard|revert\s)/;
const SHELL_PARSE_RE = /\b(?:jq|awk|sed|cut|grep|rg|python3?\s+-c|node\s+-e)\b/;

function isWriteTurn(t) {
  return t.tools.some((tc) => {
    if (WRITE_TOOL_RE.test(tc.name)) return true;
    if (SHELL_TOOL_RE.test(tc.name) && SHELL_WRITE_RE.test(String(tc.input?.command ?? tc.input?.cmd ?? ''))) return true;
    return false;
  });
}

function isLedgerOnly(t) {
  return t.tools.length > 0 && t.tools.every((tc) => LEDGER_TOOL_RE.test(tc.name));
}

function isReadOnly(t) {
  if (isWriteTurn(t) || isLedgerOnly(t)) return false;
  return t.tools.every((tc) => READ_TOOL_RE.test(tc.name) || SHELL_TOOL_RE.test(tc.name));
}

function touchedFiles(t) {
  const files = new Set();
  for (const tc of t.tools) {
    const fp = tc.input?.file_path ?? tc.input?.path ?? tc.input?.notebook_path;
    if (typeof fp === 'string' && fp) files.add(fp);
  }
  return files;
}

function turnSignature(t) {
  return t.tools
    .map((tc) => `${tc.name}:${tc.target}:${tc.input?.offset ?? ''}:${tc.input?.limit ?? ''}`)
    .join('|');
}

function primaryDomain(t) {
  const files = [...touchedFiles(t)];
  if (files.length) return files[0];
  return t.tools[0]?.name ?? 'unknown';
}

function isSplitTransaction(prev, cur) {
  if (!prev || !cur.ok) return false;
  // 1. Partial read slice followed by reading the exact same file again
  const prevReads = prev.tools.filter((x) => /^Read|read_file$/i.test(x.name));
  const curReads = cur.tools.filter((x) => /^Read|read_file$/i.test(x.name));
  if (prevReads.length && curReads.length && !isWriteTurn(cur)) {
    const prevSliced = prevReads.some((x) => x.input?.limit || x.input?.offset || x.input?.EndLine);
    if (prevSliced) {
      const prevSet = new Set(prevReads.map((x) => x.target));
      if (curReads.some((x) => prevSet.has(x.target))) return true;
    }
  }
  // 2. Consecutive small edits to the exact same file with zero checks in between
  if (
    prev.tools.length === 1 &&
    cur.tools.length === 1 &&
    WRITE_TOOL_RE.test(prev.tools[0].name) &&
    WRITE_TOOL_RE.test(cur.tools[0].name) &&
    prev.tools[0].target &&
    prev.tools[0].target === cur.tools[0].target
  ) {
    return true;
  }
  return false;
}

function isAnxietyVerify(turns, idx, writtenFiles) {
  const cur = turns[idx];
  if (isWriteTurn(cur) || cur.tools.length === 0) return false;
  // Solo git status / ls / diff right after a write
  if (
    cur.tools.length === 1 &&
    SHELL_TOOL_RE.test(cur.tools[0].name) &&
    SHELL_ANXIETY_RE.test(String(cur.tools[0].input?.command ?? cur.tools[0].input?.cmd ?? ''))
  ) {
    const prev = turns[idx - 1];
    if (prev && isWriteTurn(prev)) return true;
  }
  // Re-reading a file the agent literally just wrote in the previous 2 turns
  if (cur.tools.every((tc) => /^Read|read_file$/i.test(tc.name))) {
    for (const tc of cur.tools) {
      const lastWriteTurn = writtenFiles.get(tc.target);
      if (lastWriteTurn && cur.turn - lastWriteTurn <= 2 && turns[idx - 1]?.ok) return true;
    }
  }
  return false;
}

function isWidgetThrash(turns, idx) {
  const cur = turns[idx];
  if (isWriteTurn(cur)) return null;
  const dom = primaryDomain(cur);
  let streak = 0;
  let root = cur.turn;
  for (let j = idx - 1; j >= 0 && j >= idx - 5; j--) {
    if (primaryDomain(turns[j]) !== dom || isWriteTurn(turns[j])) break;
    streak++;
    root = turns[j].turn;
  }
  const hasRecentErr = turns.slice(Math.max(0, idx - 5), idx).some((p) => !p.ok);
  return streak >= 2 && hasRecentErr ? root : null;
}

function classifyTurn(turns, idx, writtenFiles, readStreak, lastWriteIdx, seenSigs) {
  const cur = turns[idx];
  const prev = turns[idx - 1];

  // 1. error_retry
  if (!cur.ok) return { kind: 'error_retry', root: cur.turn };
  if (prev && !prev.ok) return { kind: 'error_retry', root: prev.turn };

  // 2. silent_noop
  if (isLedgerOnly(cur) || (!isWriteTurn(cur) && cur.output === '' && cur.tools.every((tc) => SHELL_TOOL_RE.test(tc.name)))) {
    return { kind: 'silent_noop', root: cur.turn };
  }

  // 3. backtrack (explicit git revert/restore after a write)
  if (
    cur.tools.some((tc) => SHELL_TOOL_RE.test(tc.name) && SHELL_REVERT_RE.test(String(tc.input?.command ?? tc.input?.cmd ?? ''))) &&
    lastWriteIdx >= 0
  ) {
    return { kind: 'backtrack', root: turns[lastWriteIdx].turn };
  }

  // 4. same_state_thrash (exact repeated command/read with no write since)
  const sig = turnSignature(cur);
  const prevSigTurn = seenSigs.get(sig);
  if (prevSigTurn !== undefined && prevSigTurn > (lastWriteIdx >= 0 ? turns[lastWriteIdx].turn : 0)) {
    return { kind: 'same_state_thrash', root: prevSigTurn };
  }

  // 5. anxiety_verify
  if (isAnxietyVerify(turns, idx, writtenFiles)) {
    return { kind: 'anxiety_verify', root: prev?.turn ?? cur.turn };
  }

  // 6. verify_waste (final turn is pure read/status after last write already landed)
  if (idx === turns.length - 1 && lastWriteIdx >= 0 && lastWriteIdx < idx && isReadOnly(cur)) {
    const cmd = String(cur.tools[0]?.input?.command ?? cur.tools[0]?.input?.cmd ?? '');
    const isTestOrBuild = /\b(?:test|check|build|lint|tsc|pytest|cargo\s+test|go\s+test|vitest|jest)\b/i.test(cmd);
    if (!isTestOrBuild) return { kind: 'verify_waste', root: turns[lastWriteIdx].turn };
  }

  // 7. parse_debug_loop
  if (
    prev &&
    !isWriteTurn(cur) &&
    !isWriteTurn(prev) &&
    cur.tools.every((tc) => SHELL_TOOL_RE.test(tc.name) && SHELL_PARSE_RE.test(String(tc.input?.command ?? tc.input?.cmd ?? ''))) &&
    prev.tools.every((tc) => SHELL_TOOL_RE.test(tc.name) && SHELL_PARSE_RE.test(String(tc.input?.command ?? tc.input?.cmd ?? '')))
  ) {
    return { kind: 'parse_debug_loop', root: prev.turn };
  }

  // 8. split_transaction
  if (isSplitTransaction(prev, cur)) {
    return { kind: 'split_transaction', root: prev.turn };
  }

  // 9. widget_thrash
  const thrashRoot = isWidgetThrash(turns, idx);
  if (thrashRoot !== null) return { kind: 'widget_thrash', root: thrashRoot };

  // 10. over_research (>= 6 consecutive pure-read/search turns without acting)
  if (isReadOnly(cur) && readStreak >= 6) {
    return { kind: 'over_research', root: turns[idx - 5]?.turn ?? prev?.turn ?? cur.turn };
  }

  return null;
}

export function analyzeSession(session) {
  const turns = session.turns;
  const repairs = Object.fromEntries(WASTE_CLASSES.map((k) => [k, []]));
  const fanout = new Map();
  const writtenFiles = new Map();
  const seenSigs = new Map();

  let activeRoot = null;
  let lastWriteIdx = -1;
  let readStreak = 0;

  for (let i = 0; i < turns.length; i++) {
    const t = turns[i];
    if (isReadOnly(t)) readStreak++;
    else readStreak = 0;

    const hit = classifyTurn(turns, i, writtenFiles, readStreak, lastWriteIdx, seenSigs);
    if (hit) {
      repairs[hit.kind].push(t.turn);
      const chain = hit.kind !== 'error_retry' && hit.kind !== 'split_transaction' && hit.kind !== 'silent_noop';
      const root = activeRoot !== null && chain ? activeRoot : hit.root;
      activeRoot = root;
      fanout.set(root, (fanout.get(root) ?? 0) + 1);
    } else {
      activeRoot = null;
      if (isWriteTurn(t)) {
        lastWriteIdx = i;
        for (const f of touchedFiles(t)) writtenFiles.set(f, t.turn);
      }
    }
    seenSigs.set(turnSignature(t), t.turn);
  }

  const nonConcrete = new Set(Object.values(repairs).flat());
  const concreteTurns = Math.max(0, turns.length - nonConcrete.size);
  const tcr = turns.length ? concreteTurns / turns.length : 1;

  let maxBlastRadius = 0;
  let maxBlastTurn = null;
  for (const [root, cnt] of fanout) {
    if (cnt > maxBlastRadius) {
      maxBlastRadius = cnt;
      maxBlastTurn = root;
    }
  }

  const totalInputTokens = turns.reduce((s, t) => s + (t.inputTokens || 0), 0);
  const wastedInputTokens = turns.reduce((s, t) => s + (nonConcrete.has(t.turn) ? (t.inputTokens || 0) : 0), 0);
  const quadraticTax = tcr > 0.05 ? 1 / (tcr * tcr) : 1 / (0.05 * 0.05);

  const turnCostUsd = (t) => {
    const m = String(t.model ?? '').toLowerCase();
    // Standard API rates ($ per 1M tokens): [freshInput, cacheWrite, cacheRead, output]
    let rates = [3, 3.75, 0.3, 15]; // default Sonnet
    if (m.includes('opus-4-5') || m.includes('opus-4-6')) rates = [5, 6.25, 0.5, 25];
    else if (m.includes('opus')) rates = [15, 18.75, 1.5, 75];
    else if (m.includes('haiku')) rates = [1, 1.25, 0.1, 5];
    const fresh = t.freshInput ?? t.inputTokens ?? 0;
    const cw = t.cacheWrite ?? 0;
    const cr = t.cacheRead ?? 0;
    const out = t.outputTokens ?? 0;
    return (fresh * rates[0] + cw * rates[1] + cr * rates[2] + out * rates[3]) / 1_000_000;
  };

  const totalCostUsd = turns.reduce((s, t) => s + turnCostUsd(t), 0);
  const wastedCostUsd = turns.reduce((s, t) => s + (nonConcrete.has(t.turn) ? turnCostUsd(t) : 0), 0);
  const tcrPct = Math.round(tcr * 1000) / 10;

  return {
    source: session.source,
    id: session.id,
    title: session.title,
    turns: turns.length,
    concreteTurns,
    wastedTurns: nonConcrete.size,
    tcr: tcrPct,
    grade: gradeForTcr(tcrPct).grade,
    maxBlastRadius,
    maxBlastTurn,
    quadraticTax: Math.round(quadraticTax * 10) / 10,
    totalInputTokens,
    wastedInputTokens,
    totalCostUsd: Math.round(totalCostUsd * 100) / 100,
    wastedCostUsd: Math.round(wastedCostUsd * 100) / 100,
    repairs,
  };
}

export function gradeForTcr(tcrPct) {
  if (tcrPct >= 85) return { grade: 'S', verdict: 'surgical. transactionally closed.' };
  if (tcrPct >= 75) return { grade: 'A', verdict: 'tight harness. minimal repair debt.' };
  if (tcrPct >= 60) return { grade: 'B', verdict: 'passable, still leaking turns to friction.' };
  if (tcrPct >= 45) return { grade: 'C', verdict: 'half your agent\'s life is retries and hesitation.' };
  if (tcrPct >= 30) return { grade: 'D', verdict: 'certified panic loop factory.' };
  return { grade: 'F', verdict: 'burning tokens like a bonfire. delete half your harness.' };
}
