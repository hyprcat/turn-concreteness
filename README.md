# turn-concreteness

See how many **dollars, tokens, and turns** your Claude Code or Codex CLI agent burns on retries, repeated commands, and panic loops. Zero dependencies, zero LLM calls.

Computes **Strict Turn Concreteness Rate (TCR)**, **Causal Blast Radius**, **API-equivalent dollar waste**, an **`S`–`F` grade**, and exports a shareable dark SVG/PNG card from your local `~/.claude/projects` and `~/.codex/sessions` JSONL logs.

Full math, empirical 79,687-turn corpus, and desktop harness benchmarks: **[hypr.cat/blog/concreteness-of-a-turn/](https://hypr.cat/blog/concreteness-of-a-turn/)**

## Run it in 2 seconds

```bash
# Audit your last 25 sessions (titles redacted by default, safe to screenshot)
npx turn-concreteness

# Audit your ENTIRE Claude Code / Codex history
npx turn-concreteness --all

# Export a shareable dark SVG/PNG card for X / HN / Reddit
npx turn-concreteness --card

# Single card for your latest session
npx turn-concreteness --latest

# Show raw session titles (redacted by default)
npx turn-concreteness --titles

# Analyze one specific session file or emit JSON
npx turn-concreteness /path/to/session.jsonl
npx turn-concreteness --json
```

## What it measures

1. **Strict Turn Concreteness Rate (TCR):** fraction of acted turns that actually moved the task forward across a deterministic 10-class waste cascade (`error_retry`, `parse_debug_loop`, `same_state_thrash`, `over_research`, `split_transaction`, `widget_thrash`, `verify_waste`, `anxiety_verify`, `backtrack`, `silent_noop`).
2. **Causal Blast Radius:** how many downstream panic, retry, and backtrack turns a single bad turn detonated.
3. **API-Equivalent Dollar Waste & $1/\text{TCR}^2$ Token Tax:** exact per-bucket token accounting (`input`, `cache_write`, `cache_read`, `output`) mapped to standard model rates so you see what percentage of your spend went to wasted turns.
4. **Grades (`S` to `F`):** `S` ($\ge 85\%$), `A` ($75\text{–}84\%$), `B` ($60\text{–}74\%$), `C` ($45\text{–}59\%$), `D` ($30\text{–}44\%$), `F` ($<30\%$).

## Privacy

100% local. Zero network requests, zero telemetry, zero LLM calls. Session titles are redacted by default so terminal output and `--card` exports are safe to post publicly.

## License

MIT
