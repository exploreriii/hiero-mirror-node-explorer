# Upstream findings — `@hiero-hackers/enterprise-mirror`

A running log of issues found in the package **while migrating this explorer**
(see [`MIGRATION-PLAN.md`](./MIGRATION-PLAN.md)), so they get filed rather than
worked around and forgotten.

Verified against **v0.3.0** (`main`, released 2026-08-14). Consumed here as a
`file:` symlink; since issue 2 was fixed, `pnpm install` rebuilds `dist/`
automatically, so a stale build no longer masquerades as a missing API.

**What belongs here:** a defect or gap in the *package*. A shortcoming in this
fork's adapter does not — see "Explicitly not upstream bugs" at the bottom, which
exists so the distinction stays honest.

Status: 🔴 open · 🟡 filed · ✅ fixed upstream

---

## ✅ 1. `createMirrorNodeClient` cannot pass an `observer`

**Filed:** [hiero-hackers/hiero-enterprise-js#182](https://github.com/hiero-hackers/hiero-enterprise-js/issues/182) — **fixed by us, shipped in v0.3.0 (PR #200).**

**Impact: high for any UI consumer.** This blocked the one remaining Phase 0
task and forced us off the package's own documented entry point.

`MirrorNodeClientOptions` accepts `observer?: MirrorClientObserver` (#145) — the
telemetry hook a UI needs for a global loading indicator and error banner. But
the factory cannot supply one:

- `MirrorConfig` (`src/config/MirrorConfig.ts`) has no `observer` field — the
  string `observer` does not appear in that file at all.
- `createMirrorNodeClient` builds its `MirrorNodeClientOptions` from five
  config values (`timeoutMs`, `maxRetries`, `retryOn404`, `maxConcurrent`,
  `maxRequestsPerSecond`) and never forwards an observer.

**Reproduction** (Node, against the installed v0.2.0 build — the observer is
*silently dropped*, not rejected):

```js
const {createMirrorNodeClient, MirrorNodeClient} = require("@hiero-hackers/enterprise-mirror");
const probe = { onRequestStart(){}, onRequestEnd(){} };

createMirrorNodeClient({ mirrorNodeUrl: "https://x", observer: probe }).observer === probe
// => false   (observer is undefined)

new MirrorNodeClient("https://x", { observer: probe }).observer === probe
// => true
```

So the only way to get telemetry is to bypass the factory:

```ts
// what we had to write
const client = new MirrorNodeClient(url, { observer: mirrorMonitorObserver })
// what we wanted, and what the docs point you to
const client = createMirrorNodeClient({ mirrorNodeUrl: url })   // no telemetry possible
```

Note the silence: a caller who reasonably *tries* passing `observer` in the
config gets no error at runtime and no telemetry — the option is simply ignored.

Bypassing also means re-implementing whatever `resolveMirrorNodeUrl` and the env
fallbacks do — today that is a no-op for an explicit URL, but it is a silent
coupling to internals that could drift.

**Suggested fix:** add `observer?: MirrorClientObserver` to `MirrorConfig` and
forward it in `createMirrorNodeClient`. Purely additive.

**Our workaround:** `src/utils/mirror/MirrorRepositories.ts` constructs
`MirrorNodeClient` directly, with a comment explaining why.

---

## ✅ 2. No `prepare` script — linked consumers silently get a stale `dist/`

**Filed:** [hiero-hackers/hiero-enterprise-js#183](https://github.com/hiero-hackers/hiero-enterprise-js/issues/183) — **fixed by us, shipped in v0.3.0 (PR #199).**

**Impact: medium; cost us real debugging time.** The package is consumed here as
`file:../../hiero-enterprise-js/packages/mirror`, which npm resolves as a
**symlink**. `package.json` has `build`, `clean`, and test scripts but **no
`prepare`**, so nothing rebuilds `dist/` on install.

The result is that the *source* can contain a feature while the *published
artifact* does not, and TypeScript reports it as though the API never existed:

```
error TS2305: Module '"@hiero-hackers/enterprise-mirror"' has no exported member 'MirrorClientObserver'.
error TS2353: 'observer' does not exist in type 'MirrorNodeClientOptions'.
```

Both vanished after `npm run build` in the package. The failure mode is
actively misleading: it looks like you are calling an API that was never added,
not like you are reading a stale build.

**Suggested fix:** add `"prepare": "tsup"` (npm runs `prepare` on install for
local/git dependencies), or document the rebuild requirement prominently for
`file:`/workspace consumers.

---

## 🟡 3. Contributor onboarding — templates, label ladder, `create-issue` skill

**Filed:** [hiero-hackers/hiero-enterprise-js#184](https://github.com/hiero-hackers/hiero-enterprise-js/issues/184)

Not a defect — an enhancement raised because this migration generates a steady
stream of small, separable tasks and there is no template that frames them for a
newcomer.

[`hiero-hackers/sdk-automations`](https://github.com/hiero-hackers/sdk-automations)
has four difficulty-tiered issue templates, a label ladder with meaningful
descriptions, and a `.claude/skills/create-issue` skill. enterprise-js has none
of the templates and no `.claude/` directory.

Labels are the nuance: enterprise-js already has `skill: intermediate` and
`skill: advanced`, so it is half-way there — missing a *beginner* rung and using
GitHub's stock description for `good first issue`. The issue proposes
**extending the existing `skill:` prefix** rather than renaming to
sdk-automations' bare names, so no already-labelled issue has to be touched.

---

## ✅ 4. `convertTokenInfo` loses `pause_status` — **blocks `TokenInfoCache`**

**Filed:** [hiero-hackers/hiero-enterprise-js#189](https://github.com/hiero-hackers/hiero-enterprise-js/issues/189) — **fixed by us, shipped in v0.3.0 (PR #191).**

**Impact: high — this is real data loss, and the only thing blocking Wave 1's
token cache.** Found by the fidelity gate (MIGRATION-PLAN.md §6.1), exactly the
class of defect it exists to catch.

`convertTokenInfo` does `paused: raw.pause_status === "PAUSED"` and preserves
`pause_status` nowhere. The mirror node's three-state value collapses to a
boolean, so **`NOT_APPLICABLE` and `UNPAUSED` become indistinguishable** — the
fact that a token has no pause key at all is destroyed.

This fork renders the distinction explicitly, in
`TokenDetails_Summary.vue:155-157`:

```vue
<StringValue v-if="tokenInfo?.pause_status === 'NOT_APPLICABLE'" .../>
<StringValue v-else :string-value="tokenInfo?.pause_status"/>
```

Through the package, a token with no pause key would render "UNPAUSED" —
a visibly wrong statement about the token. `RejectTokenGroupController.ts:190`
also reads `pause_status`, though only for `=== 'PAUSED'`, which survives.

**Consequence for the migration (resolved):** `TokenInfoCache` was held back
until this shipped; it is now migrated and fidelity-gated. Historically: Topic, schedule, block and contract all round-trip faithfully and
shipped; token waits for the upstream fix. Do not work around it by inferring
the status from `pauseKey` — that answers a different question and would put
fabricated data in front of users.

**Watch for the same pattern** in `freeze_status` and `kyc_status` on token
relationships (Wave 2): both are three-state with a `NOT_APPLICABLE` member, and
`FreezeStatusView.vue:49` already branches on it.

---

## 🟡 5. `queryTransaction` discards all rows but the first — **blocks 2 transaction caches**

**Filed:** [hiero-hackers/hiero-enterprise-js#203](https://github.com/hiero-hackers/hiero-enterprise-js/issues/203)

`/api/v1/transactions/{id}` returns multiple rows (parent/child, scheduled
pairs); `queryTransaction` returns `transactions[0]` and drops the rest, and no
repository method returns the list.

**Blocked:** `TransactionGroupCache` (exists to return *all* rows, sorted by
nonce — structurally impossible) and `TransactionByIdCache` (selects
`scheduled === true`, gets row 0). Both deliberately left on axios; proven by a
failing test, not assumed.

`TransactionLookupQuery.scheduled` is not a workaround — different semantics,
extra request, no help for the group cache.

**Suggested fix:** additive `findAllById(): Promise<TransactionInfo[]>`.

---

## Explicitly *not* upstream bugs

Kept here so the log stays trustworthy and we do not file noise.

- **`null` vs absent optional fields.** Where the mirror node omits an optional
  field, the package returns `undefined` — correct and idiomatic. Our
  reverse-adapter turns that into `null` (`?? null`) to match this fork's raw
  `MirrorNodeSchemas` types, which declare those fields `| null`. Any divergence
  is *ours*, and it is tracked as the `NULL_FILLED` allowance in
  `tests/unit/utils/mirror/roundTripFidelity.spec.ts`.

- **Tinybar values are `string`.** Deliberate, and a fix — live balances exceed
  `2**53` and lose precision as `number` (#136). Our adapter narrows them back
  only because this fork's raw types are still `number`; that is a debt on
  *this* side, to be repaid in Phase 2.

- **Requests are issued asynchronously.** The client queues through a
  `RequestGate`, so a request is not made during the calling tick the way
  axios's adapter did. That is the point of the rate limiter, not a defect —
  it only broke tests that had encoded axios's timing.

- **`findByAlias` / `findByEvmAddress` reject non-matching input.** Correct and
  documented behaviour. We use `findAccount` instead because a validating
  wrapper can only ever resolve *less* than the endpoint would; that is a
  fidelity choice for the migration, not a complaint about the API.
  (The audit's older claim that `findByAlias` was "EVM-only" is **stale** —
  it validates RFC4648 base32 correctly as of v0.2.0.)
