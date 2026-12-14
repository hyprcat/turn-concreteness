#!/usr/bin/env node
import { existsSync, statSync } from 'node:fs';
import { discoverSessions, parseSessionFile } from '../src/parsers.mjs';
import { analyzeSession } from '../src/analyze.mjs';
import { renderCard, renderSummary } from '../src/render.mjs';
import { writeShareCard } from '../src/card.mjs';

const args = process.argv.slice(2);
if (args.includes('-h') || args.includes('--help')) {
  console.log(`turn-concreteness — Strict Turn Concreteness Rate (TCR), Blast Radius & API-equiv waste for Claude Code and Codex logs

Usage:
  npx turn-concreteness                 Audit your last 25 sessions (auto-discovered)
  npx turn-concreteness --all           Audit your ENTIRE Claude Code / Codex history
  npx turn-concreteness --latest        Show single card for your latest session
  npx turn-concreteness --last 50       Analyze your last 50 sessions
  npx turn-concreteness --card          Export a shareable dark SVG/PNG card for X/HN
  npx turn-concreteness --titles        Unredact session titles (redacted by default)
  npx turn-concreteness <file.jsonl>    Analyze one specific session JSONL file
  npx turn-concreteness --json          Emit raw JSON report

Math & definitions: https://hypr.cat/blog/concreteness-of-a-turn/`);
  process.exit(0);
}

const jsonOut = args.includes('--json');
const latestOnly = args.includes('--latest');
const showTitles = args.includes('--titles');
const scanAll = args.includes('--all');
const cardIdx = args.indexOf('--card');
const wantCard = cardIdx >= 0;
const cardArg = wantCard && args[cardIdx + 1] && !args[cardIdx + 1].startsWith('-') ? args[cardIdx + 1] : null;
const lastIdx = args.indexOf('--last');
const limit = scanAll ? 0 : lastIdx >= 0 ? Math.max(1, Number(args[lastIdx + 1] ?? 25)) : latestOnly ? 10 : 25;

const skipIdxs = new Set();
if (lastIdx >= 0) skipIdxs.add(lastIdx + 1);
if (cardArg) skipIdxs.add(cardIdx + 1);
const positional = args.filter((a, i) => !a.startsWith('-') && !skipIdxs.has(i));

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

const selected = reports.length === 1 || latestOnly ? [reports.find((r) => r.turns >= 5) ?? reports[0]] : reports;

if (jsonOut) {
  console.log(JSON.stringify(selected.length === 1 ? selected[0] : selected, null, 2));
  process.exit(0);
}

if (selected.length === 1) {
  console.log(renderCard(selected[0], showTitles));
} else {
  console.log(renderSummary(selected, showTitles));
}

if (wantCard) {
  const { svgPath, pngPath } = writeShareCard(selected, cardArg || 'turn-concreteness-card');
  console.log(`  Share card saved: ${pngPath ?? svgPath}${pngPath ? ` (and ${svgPath})` : ''}\n`);
}
