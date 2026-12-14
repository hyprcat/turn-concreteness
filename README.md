# turn-concreteness

Deterministic, zero-dependency CLI that scores **Strict Turn Concreteness Rate (TCR)**, **Causal Blast Radius**, and the **$1/\text{TCR}^2$ quadratic token tax** directly on your local **Claude Code** (`~/.claude/projects`) and **Codex CLI** (`~/.codex/sessions`) logs. Zero LLM calls.

Read the formal math, scaling laws, and 10 waste classes: **[Concreteness of a turn](https://hypr.cat/blog/concreteness-of-a-turn/)**

## Run it on your own sessions

```sh
npx github:hyprcat/turn-concreteness
```

Single screenshot-ready card for your latest session:

```sh
npx github:hyprcat/turn-concreteness --latest
```

Analyze your last 25 sessions or a specific `.jsonl` file:

```sh
npx github:hyprcat/turn-concreteness --last 25
npx github:hyprcat/turn-concreteness /path/to/session.jsonl
npx github:hyprcat/turn-concreteness --json
```

## What it measures

1. **Strict TCR** — fraction of acted tool turns that survive all 10 deterministic waste checks (`error_retry`, `silent_noop`, `backtrack`, `same_state_thrash`, `anxiety_verify`, `verify_waste`, `parse_debug_loop`, `split_transaction`, `widget_thrash`, `over_research`).
2. **Causal Blast Radius** — maximum number of downstream repair/polling/backtrack turns causally detonated by a single root fault.
3. **$1/\text{TCR}^2$ Quadratic Token Tax** — because append-only agent contexts grow every turn, low concreteness multiplies cumulative input tokens quadratically rather than linearly.
4. **Logged Input Waste** — actual input tokens spent on non-concrete turns when usage records are present.
