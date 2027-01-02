#!/usr/bin/env bash
# Builds the sample project the site demos are recorded in.
# Usage: setup-demo-project.sh <hexle-repo> <demo-dir>
set -e
REPO=$(cd "$1" && pwd); DEMO=$2; CLI=$REPO/dist/server/cli/index.js
rm -rf "$DEMO" "$DEMO-worktrees"; mkdir -p "$DEMO/bin" "$DEMO/home" "$DEMO/.xdg"
cd "$DEMO"; DEMO=$(pwd); git init -q -b main; git config user.email demo@example.com; git config user.name demo
echo "# search-service" > README.md; git add .; git commit -qm init
mkdir -p "$DEMO/.xdg/hexle"
printf '%s\n' '{"onboardingComplete":true}' > "$DEMO/.xdg/hexle/config.json"
XDG_CONFIG_HOME=$DEMO/.xdg node "$CLI" init --openspec > /dev/null 2>&1
cp "$REPO"/jots/jot-workflow.md jots/
cp "$REPO"/jots/diagrams/jot-flow.* jots/diagrams/
sed -e 's#Claude /hexle-attach#Claude /hexle-plan#; s#jots/ + diagrams/#token bucket#; s#write the story#request in#' jots/diagrams/jot-flow.svg > jots/diagrams/rate-limiter.svg
sed -e 's#Claude /hexle-attach#Claude /hexle-plan#g; s#jots/ + diagrams/#token bucket#g; s#write the story#request in#g' jots/diagrams/jot-flow.excalidraw > jots/diagrams/rate-limiter.excalidraw
cat > jots/cache-ttl.md <<'MD'
---
title: Picking a cache TTL for search results
plans: [add-search-cache]
visibility: public
---

Search results go stale when the index refreshes, roughly every $\lambda^{-1} = 15$ minutes. If we cache for $t$ minutes, the chance an entry is still fresh is

$$
P(\text{fresh}) = e^{-\lambda t}
$$

so a 5 minute TTL keeps about 72% of hits fresh. See [[jot-workflow]] for how we review this.

- Start with 5 minutes
- Measure hit rate for a week
- Revisit if freshness complaints come in
MD
cat > jots/api-rate-limiter.md <<'MD'
---
title: API rate limiter with a much longer title that needs to wrap onto a second line
plans: [add-per-key-rate-limiting, add-request-logging]
visibility: public
---

We keep getting hammered by a single noisy tenant. Proposal: a **token bucket per API key**, refilled at $r$ tokens/sec with burst capacity $b$.

$$
\text{allowed}(t) = \min\big(b,\; \text{tokens}_{t-1} + r\,\Delta t\big) \ge 1
$$

![rate-limiter](./diagrams/rate-limiter.svg)

- Store buckets in Redis with a Lua script so check + decrement is atomic
- Return `429` with `Retry-After`
- Per-plan limits: free = 5 r/s, pro = 100 r/s
MD
cat > jots/offline-sync.md <<'MD'
---
title: Offline-first sync idea
plans: [add-op-log]
visibility: public
---

What if the client kept an append-only op log and synced with a CRDT on reconnect? Conflicts on text fields become merges instead of last-write-wins.

The rate limit still applies on replay, see [[api-rate-limiter]]. Background in [[jot-workflow|why we keep jots short]], and maybe [[conflict-ui]] later.

The merge cost is roughly $O(n \log n)$ per reconnect, where $n$ is the number of queued ops.

MD
cat > jots/cache-freshness.md <<'MD'
---
title: Checking cache freshness in this project
visibility: public
---

Search results go stale when the index refreshes, about every 15 minutes. `freshness.py` estimates how many cache hits are still fresh after a TTL.

Run the block from the project root. `AGENTS.md` says to use `python3`.

```python
from freshness import hit_freshness

print(f"{hit_freshness(5, 15):.0%} of hits still fresh at a 5 minute TTL")
```

The next block has a typo. The error belongs on the call, not in setup:

```python
from freshness import hit_freshness

print(hit_freshnes(5, 15))
```
MD
mkchange() { # dir title source tasks
  mkdir -p "$1"; printf '# %s\n\n> Source jot: jots/%s.md\n\n## Why\n%s\n\n## What Changes\n- %s\n' "$2" "$3" "$5" "$6" > "$1/proposal.md"; printf '%b' "$4" > "$1/tasks.md"; }
mkchange openspec/changes/add-search-cache "Add a search result cache" cache-ttl "## 1. Cache\n- [x] 1.1 Add an in-memory LRU keyed by normalised query\n- [x] 1.2 Expire entries after 5 minutes\n- [ ] 1.3 Record hit and miss counts\n\n## 2. Rollout\n- [ ] 2.1 Add hit rate to the dashboard\n- [ ] 2.2 Review freshness after a week\n" "Search is the slowest page; most queries repeat within minutes." "Cache search results for 5 minutes, keyed by normalised query"
mkchange openspec/changes/add-per-key-rate-limiting "Add per-key API rate limiting" api-rate-limiter "## 1. Limiter core\n- [x] 1.1 Write the Lua token-bucket script\n- [x] 1.2 Add a Redis client wrapper with script caching\n- [x] 1.3 Unit-test refill maths against the jot's formula\n\n## 2. Gateway integration\n- [ ] 2.1 Add rate-limit middleware keyed by API key\n- [ ] 2.2 Return 429 with Retry-After\n- [ ] 2.3 Load per-plan limits from config\n\n## 3. Rollout\n- [ ] 3.1 Shadow mode: log would-be rejections for a week\n- [ ] 3.2 Enable enforcement for free tier\n" "One noisy tenant can starve everyone else." "Token bucket per API key in Redis"
mkchange openspec/changes/add-op-log "Offline-first sync with an op log" offline-sync "## 1. Op log\n- [ ] 1.1 Append-only op log on the client\n- [ ] 1.2 CRDT merge on reconnect\n" "Edits made offline are lost on conflict." "Client op log merged with a CRDT"
mkchange openspec/changes/archive/2026-12-08-add-request-logging "Add structured request logging" api-rate-limiter "## 1. Logging\n- [x] 1.1 Log API key, route and status as JSON\n- [x] 1.2 Require an API key on every request\n" "We need to see who is calling what before we limit it." "Structured request logs with API key"
mkdir -p openspec/changes/archive/2026-12-08-add-request-logging/specs/api-auth openspec/specs/api-auth
printf '## ADDED Requirements\n### Requirement: API keys\nEvery request MUST carry a valid API key.\n\n#### Scenario: Missing key\n- **WHEN** a request has no API key\n- **THEN** it is rejected with 401\n' > openspec/changes/archive/2026-12-08-add-request-logging/specs/api-auth/spec.md
printf '# API authentication\n\n## Purpose\nWho may call the API.\n\n## Requirements\n### Requirement: API keys\nEvery request MUST carry a valid API key.\n\n#### Scenario: Missing key\n- **WHEN** a request has no API key\n- **THEN** it is rejected with 401\n' > openspec/specs/api-auth/spec.md
for c in add-search-cache add-per-key-rate-limiting; do mkdir -p openspec/changes/$c/specs/search; printf '## ADDED Requirements\n### Requirement: %s\nThe system SHALL do it.\n\n#### Scenario: Works\n- **WHEN** used\n- **THEN** it works\n' "$c" > openspec/changes/$c/specs/search/spec.md; done
# Stand-in agent: Ask replies after Enter, and /hexle-snip actually runs the fence
cp "$REPO/site/scripts/demo-agent.cjs" bin/demo-agent.cjs
for b in claude agent; do
  printf '#!/usr/bin/env bash\nexec -a "$(basename "$0")" node "$(dirname "$0")/demo-agent.cjs" "$@"\n' > "bin/$b"
done
chmod +x bin/claude bin/agent bin/demo-agent.cjs
cat > AGENTS.md <<'MD'
# search-service

Run Python from the project root with `python3`. Local modules such as `freshness.py` sit next to this file.
Run TypeScript with `npx tsx`.
MD
cat > freshness.py <<'PY'
"""Share of cache hits still fresh after a TTL, given the index refresh period."""
import math

def hit_freshness(ttl_minutes: float, refresh_minutes: float) -> float:
    return math.exp(-ttl_minutes / refresh_minutes)
PY
# A little code to peek at
mkdir -p src/search src/limiter
cat > src/search/cache.ts <<'TS'
import { LRUCache } from "lru-cache";
import type { SearchResult } from "./types";

/** Results stay fresh for about 72% of hits at this TTL (see jots/cache-ttl.md). */
export const CACHE_TTL_MS = 5 * 60 * 1000;

const cache = new LRUCache<string, SearchResult[]>({ max: 10_000, ttl: CACHE_TTL_MS });

/** Lower-case and sort terms so equivalent queries share an entry. */
export function normaliseQuery(query: string): string {
  return query.toLowerCase().split(/\s+/).filter(Boolean).sort().join(" ");
}

export async function cachedSearch(query: string, search: (q: string) => Promise<SearchResult[]>) {
  const key = normaliseQuery(query);
  const hit = cache.get(key);
  if (hit) return hit;
  const results = await search(query);
  cache.set(key, results);
  return results;
}
TS
cat > src/limiter/token_bucket.lua <<'LUA'
-- Token bucket per API key: refill r tokens/sec up to burst b, then take one
local key, rate, burst, now = KEYS[1], tonumber(ARGV[1]), tonumber(ARGV[2]), tonumber(ARGV[3])
local state = redis.call("HMGET", key, "tokens", "ts")
local tokens = tonumber(state[1]) or burst
local ts = tonumber(state[2]) or now
tokens = math.min(burst, tokens + rate * (now - ts))
if tokens < 1 then return 0 end
redis.call("HSET", key, "tokens", tokens - 1, "ts", now)
return 1
LUA
printf 'export interface SearchResult {\n  id: string;\n  title: string;\n  score: number;\n}\n' > src/search/types.ts
git add -A >/dev/null 2>&1; git commit -qm "demo content"
# A short prompt for the terminals
cat > home/.bashrc <<'RC'
# Drop the stock root hint so demo terminals start clean.
clear
PS1='\[\e[38;5;141m\]search-service\[\e[0m\] $ '
RC
cp home/.bashrc home/.profile
cp home/.bashrc home/.bash_profile
echo "$DEMO"
