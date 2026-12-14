import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { aggregateReports } from './render.mjs';

function fmtNum(n) {
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

function fmtUsd(n) {
  if (n >= 1000) return `$${Math.round(n).toLocaleString('en-US')}`;
  if (n >= 10) return `$${n.toFixed(1)}`;
  return `$${n.toFixed(2)}`;
}

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function accentFor(tcr) {
  if (tcr >= 75) return '#34d399';
  if (tcr >= 50) return '#fbbf24';
  return '#f87171';
}

export function buildCardSvg(reports) {
  const agg = aggregateReports(reports);
  const accent = accentFor(agg.aggTcr);
  const pctWasteTok = agg.totalInputTokens > 0 ? Math.round((agg.wastedInputTokens / agg.totalInputTokens) * 100) : 0;
  const pctWasteUsd = agg.totalCostUsd > 0 ? Math.round((agg.wastedCostUsd / agg.totalCostUsd) * 100) : 0;
  const barW = Math.round((Math.max(0, Math.min(100, agg.aggTcr)) / 100) * 520);

  const top3 = agg.topWaste.slice(0, 3);
  const maxW = top3[0]?.[1] || 1;
  const wasteRows = top3
    .map(([k, cnt], i) => {
      const y = 398 + i * 32;
      const w = Math.max(8, Math.round((cnt / maxW) * 280));
      return `
  <text x="72" y="${y}" fill="#ece9e6" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="16">${esc(k)}</text>
  <rect x="290" y="${y - 14}" width="280" height="16" rx="2" fill="#253445"/>
  <rect x="290" y="${y - 14}" width="${w}" height="16" rx="2" fill="#f87171"/>
  <text x="586" y="${y}" fill="#9aa5b1" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="16">${cnt.toLocaleString('en-US')} turns</text>`;
    })
    .join('');

  const costStat =
    agg.totalCostUsd > 0
      ? `${fmtUsd(agg.wastedCostUsd)} <tspan fill="#9aa5b1" font-size="17">(${pctWasteUsd}% of ${fmtUsd(agg.totalCostUsd)})</tspan>`
      : `${pctWasteTok}% <tspan fill="#9aa5b1" font-size="17">of turns wasted</tspan>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630" width="1200" height="630">
  <rect width="1200" height="630" fill="#1b2733"/>
  <rect x="36" y="36" width="1128" height="558" rx="4" fill="none" stroke="#344658" stroke-width="1.5"/>

  <text x="72" y="92" fill="#9aa5b1" font-family="-apple-system, BlinkMacSystemFont, Helvetica, Arial, sans-serif" font-size="20">turn concreteness audit · ${agg.sessions} sessions · ${agg.totalTurns.toLocaleString('en-US')} turns</text>

  <!-- Giant Grade badge -->
  <rect x="936" y="72" width="188" height="176" rx="6" fill="none" stroke="${accent}" stroke-width="2.5"/>
  <text x="1030" y="108" fill="#9aa5b1" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="16" text-anchor="middle">GRADE</text>
  <text x="1030" y="212" fill="${accent}" font-family="-apple-system, BlinkMacSystemFont, Helvetica, Arial, sans-serif" font-size="112" font-weight="700" text-anchor="middle">${esc(agg.grade)}</text>

  <!-- Strict TCR headline -->
  <text x="72" y="176" fill="${accent}" font-family="-apple-system, BlinkMacSystemFont, Helvetica, Arial, sans-serif" font-size="76" font-weight="700">${agg.aggTcr.toFixed(1)}%</text>
  <text x="328" y="172" fill="#9aa5b1" font-family="-apple-system, BlinkMacSystemFont, Helvetica, Arial, sans-serif" font-size="24">strict turn concreteness</text>

  <!-- Progress bar -->
  <rect x="72" y="200" width="520" height="14" rx="2" fill="#253445"/>
  <rect x="72" y="200" width="${barW}" height="14" rx="2" fill="${accent}"/>
  <text x="610" y="212" fill="#9aa5b1" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="16">${agg.totalConcrete.toLocaleString('en-US')} / ${agg.totalTurns.toLocaleString('en-US')} concrete</text>

  <text x="72" y="252" fill="#ece9e6" font-family="-apple-system, BlinkMacSystemFont, Helvetica, Arial, sans-serif" font-size="22">${esc(agg.verdict)}</text>

  <line x1="72" y1="278" x2="1124" y2="278" stroke="#344658" stroke-width="1"/>

  <!-- 3 KPI blocks -->
  <text x="72" y="310" fill="#9aa5b1" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="15">BURNED ON WASTE (API-EQUIV)</text>
  <text x="72" y="344" fill="#f87171" font-family="-apple-system, BlinkMacSystemFont, Helvetica, Arial, sans-serif" font-size="30" font-weight="600">${costStat}</text>

  <text x="510" y="310" fill="#9aa5b1" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="15">WORST BLAST RADIUS</text>
  <text x="510" y="344" fill="#f87171" font-family="-apple-system, BlinkMacSystemFont, Helvetica, Arial, sans-serif" font-size="30" font-weight="600">${agg.maxBlast} turns <tspan fill="#9aa5b1" font-size="17">from 1 slip</tspan></text>

  <text x="860" y="310" fill="#9aa5b1" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="15">WASTED INPUT TOKENS</text>
  <text x="860" y="344" fill="#ece9e6" font-family="-apple-system, BlinkMacSystemFont, Helvetica, Arial, sans-serif" font-size="30" font-weight="600">${fmtNum(agg.wastedInputTokens)} <tspan fill="#9aa5b1" font-size="17">(${pctWasteTok}%)</tspan></text>

  <line x1="72" y1="366" x2="1124" y2="366" stroke="#344658" stroke-width="1"/>
  ${wasteRows}

  <line x1="72" y1="518" x2="1124" y2="518" stroke="#344658" stroke-width="1"/>
  <text x="72" y="558" fill="#34d399" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="20">npx turn-concreteness</text>
  <text x="1124" y="558" fill="#9aa5b1" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="18" text-anchor="end">hypr.cat/blog/concreteness-of-a-turn/</text>
</svg>`;
}

export function writeShareCard(reports, outBase = 'turn-concreteness-card') {
  const svg = buildCardSvg(reports);
  const svgPath = resolve(outBase.endsWith('.svg') ? outBase : `${outBase.replace(/\.png$/, '')}.svg`);
  const pngPath = svgPath.replace(/\.svg$/, '.png');
  writeFileSync(svgPath, svg, 'utf8');

  // Best-effort zero-dep PNG rasterization when rsvg-convert is installed.
  let pngWritten = null;
  try {
    execFileSync('rsvg-convert', ['-w', '1600', svgPath, '-o', pngPath], { stdio: 'ignore' });
    pngWritten = pngPath;
  } catch {
    // Fallback: SVG alone works everywhere with zero dependencies.
  }
  return { svgPath, pngPath: pngWritten };
}
