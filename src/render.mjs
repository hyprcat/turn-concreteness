const C = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  red: '\x1b[38;5;203m',
  amber: '\x1b[38;5;221m',
  green: '\x1b[38;5;78m',
  cyan: '\x1b[38;5;117m',
  white: '\x1b[38;5;255m',
  gray: '\x1b[38;5;244m',
};

function fmtNum(n) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

function tcrColor(tcr) {
  if (tcr >= 75) return C.green;
  if (tcr >= 50) return C.amber;
  return C.red;
}

function progressBar(pct, width = 24) {
  const filled = Math.round((Math.max(0, Math.min(100, pct)) / 100) * width);
  return `${tcrColor(pct)}${'█'.repeat(filled)}${C.gray}${'░'.repeat(width - filled)}${C.reset}`;
}

export function renderCard(report, showTitles = false) {
  const col = tcrColor(report.tcr);
  const topWaste = Object.entries(report.repairs)
    .filter(([, arr]) => arr.length > 0)
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, 5);

  const label = showTitles ? report.title.slice(0, 54) : `session ${report.id.slice(0, 8)} (titles redacted — pass --titles to show)`;
  const lines = [];
  const hr = `${C.gray}${'─'.repeat(58)}${C.reset}`;
  lines.push('');
  lines.push(hr);
  lines.push(`${C.bold}${C.white}  turn concreteness report${C.reset}  ${C.dim}(${report.source})${C.reset}`);
  lines.push(`  ${C.dim}${label}${C.reset}`);
  lines.push(hr);
  lines.push(
    `  Strict TCR        ${col}${C.bold}${report.tcr.toFixed(1)}%${C.reset}  ${progressBar(report.tcr, 20)}  ${C.dim}(${report.concreteTurns}/${report.turns} turns)${C.reset}`,
  );
  lines.push(
    `  Max Blast Radius  ${report.maxBlastRadius >= 5 ? C.red : C.amber}${C.bold}${report.maxBlastRadius} ${report.maxBlastRadius === 1 ? 'turn' : 'turns'}${C.reset}${report.maxBlastTurn ? `  ${C.dim}(root: turn ${report.maxBlastTurn})${C.reset}` : ''}`,
  );
  lines.push(
    `  1/TCR² Token Tax  ${col}${C.bold}${report.quadraticTax.toFixed(1)}x${C.reset}  ${C.dim}theoretical cumulative input blowup${C.reset}`,
  );
  if (report.totalInputTokens > 0) {
    const pctTok = Math.round((report.wastedInputTokens / report.totalInputTokens) * 100);
    lines.push(
      `  Logged Input      ${C.white}${fmtNum(report.wastedInputTokens)}${C.reset} wasted of ${fmtNum(report.totalInputTokens)} total ${C.dim}(${pctTok}%)${C.reset}`,
    );
  }
  lines.push(hr);
  if (topWaste.length === 0) {
    lines.push(`  ${C.green}0 wasted turns — transactionally closed.${C.reset}`);
  } else {
    lines.push(`  ${C.dim}Waste breakdown:${C.reset}`);
    const maxCnt = topWaste[0][1].length;
    for (const [kind, arr] of topWaste) {
      const barW = Math.max(1, Math.round((arr.length / maxCnt) * 16));
      lines.push(
        `    ${C.white}${kind.padEnd(19)}${C.reset} ${C.red}${'▇'.repeat(barW).padEnd(16)}${C.reset}  ${C.bold}${String(arr.length).padStart(2)}${C.reset} ${C.dim}${arr.length === 1 ? 'turn' : 'turns'}${C.reset}`,
      );
    }
  }
  lines.push(hr);
  lines.push(`  ${C.dim}math & definitions: https://hypr.cat/blog/concreteness-of-a-turn/${C.reset}`);
  lines.push('');
  return lines.join('\n');
}

export function renderSummary(reports, showTitles = false) {
  const valid = reports.filter((r) => r.turns >= 3);
  if (!valid.length) return renderCard(reports[0], showTitles);
  const totalTurns = valid.reduce((s, r) => s + r.turns, 0);
  const totalConcrete = valid.reduce((s, r) => s + r.concreteTurns, 0);
  const aggTcr = totalTurns ? Math.round((totalConcrete / totalTurns) * 1000) / 10 : 100;
  const maxBlast = Math.max(...valid.map((r) => r.maxBlastRadius));
  const aggWaste = {};
  for (const r of valid) {
    for (const [k, arr] of Object.entries(r.repairs)) {
      if (arr.length) aggWaste[k] = (aggWaste[k] ?? 0) + arr.length;
    }
  }
  const topWaste = Object.entries(aggWaste).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const hr = `${C.gray}${'─'.repeat(64)}${C.reset}`;
  const col = tcrColor(aggTcr);
  const tax = aggTcr > 5 ? (1 / ((aggTcr / 100) ** 2)).toFixed(1) : '400+';

  const lines = [
    '',
    hr,
    `${C.bold}${C.white}  turn concreteness · last ${valid.length} sessions${C.reset}  ${C.dim}(${totalTurns} acted turns)${C.reset}`,
    hr,
    `  Aggregate Strict TCR   ${col}${C.bold}${aggTcr.toFixed(1)}%${C.reset}  ${progressBar(aggTcr, 20)}  ${C.dim}(${totalConcrete}/${totalTurns})${C.reset}`,
    `  Worst Blast Radius     ${maxBlast >= 5 ? C.red : C.amber}${C.bold}${maxBlast} turns${C.reset}  ${C.dim}from a single root fault${C.reset}`,
    `  1/TCR² Token Tax       ${col}${C.bold}${tax}x${C.reset}  ${C.dim}cumulative input multiplier${C.reset}`,
    hr,
    `  ${C.dim}Recent sessions${showTitles ? '' : ' (safe to screenshot · --titles to unredact)'}:${C.reset}`,
  ];
  for (let i = 0; i < Math.min(8, valid.length); i++) {
    const r = valid[i];
    const rc = tcrColor(r.tcr);
    const label = (showTitles ? r.title.slice(0, 28) : `${r.source} #${i + 1} (${r.id.slice(0, 6)})`).padEnd(28);
    lines.push(
      `    ${C.white}${label}${C.reset}  ${rc}${`${r.tcr.toFixed(0)}%`.padStart(4)}${C.reset}  ${C.dim}${String(r.turns).padStart(3)}t  blast:${String(r.maxBlastRadius).padStart(2)}${C.reset}`,
    );
  }
  if (topWaste.length) {
    lines.push(hr);
    lines.push(`  ${C.dim}Top waste classes:${C.reset}`);
    const maxCnt = topWaste[0][1];
    for (const [k, cnt] of topWaste) {
      const barW = Math.max(1, Math.round((cnt / maxCnt) * 18));
      lines.push(`    ${C.white}${k.padEnd(19)}${C.reset} ${C.red}${'▇'.repeat(barW).padEnd(18)}${C.reset} ${C.bold}${String(cnt).padStart(3)}${C.reset}`);
    }
  }
  lines.push(hr);
  lines.push(`  ${C.dim}math & definitions: https://hypr.cat/blog/concreteness-of-a-turn/${C.reset}`);
  lines.push('');
  return lines.join('\n');
}
