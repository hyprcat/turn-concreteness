#!/usr/bin/env node
import { existsSync, statSync } from 'node:fs';
import { discoverSessions, parseSessionFile } from '../src/parsers.mjs';
import { analyzeSession } from '../src/analyze.mjs';
import { renderCard, renderSummary } from '../src/render.mjs';

const args = process.argv.slice(2);
if (args.includes('-h') || args.includes('--help')) {
  console.log(`turn-concreteness — Strict Turn Concreteness Rate (TCR) & Blast Radius for Claude Code and Codex logs

Usage:
  npx turn-concreteness                 Analyze your last 10 sessions (auto-discovered)
  npx turn-concreteness --latest        Show single screenshot-ready card for your latest session
  npx turn-concreteness --last 25       Analyze your last 25 sessions
  npx turn-concreteness <file.jsonl>    Analyze one specific session JSONL file
  npx turn-concreteness --json          Emit raw JSON report

Math & definitions: https://hypr.cat/blog/concreteness-of-a-turn/`);
  process.exit(0);
}

const jsonOut = args.includes('--json');
const latestOnly = args.includes('--latest');
const showTitles = args.includes('--titles');
const lastIdx = args.indexOf('--last');
const limit = lastIdx >= 0 ? Math.max(1, Number(args[lastIdx + 1] ?? 10)) : latestOnly ? 10 : 10;
const positional = args.filter((a, i) => !a.startsWith('-') && (lastIdx < 0 || i !== lastIdx + 1));

let files = [];
if (positional.length > 0) {
  for (const p of positional) {
    if (!existsSync(p)) {
      console.error(`File not found: ${p}`);
      process.exit(1);
    }
    if (statSync(p).isFile()) files.push(p);
  }
} else {
  files = discoverSessions(limit);
}

if (files.length === 0) {
  console.error('No Claude Code (~/.claude/projects) or Codex (~/.codex/sessions) JSONL logs found.');
  console.error('Pass a path directly: npx turn-concreteness /path/to/session.jsonl');
  process.exit(1);
}

const reports = files
  .map((f) => {
    try {
      return analyzeSession(parseSessionFile(f));
    } catch {
      return null;
    }
  })
  .filter((r) => r && r.turns > 0);

if (reports.length === 0) {
  console.error('No acted tool turns found in the selected session logs.');
  process.exit(1);
}

if (jsonOut) {
  console.log(JSON.stringify(reports.length === 1 || latestOnly ? reports[0] : reports, null, 2));
  process.exit(0);
}

if (reports.length === 1 || latestOnly) {
  const picked = reports.find((r) => r.turns >= 5) ?? reports[0];
  console.log(renderCard(picked, showTitles));
} else {
  console.log(renderSummary(reports, showTitles));
}
