# Explorer → `@hiero-hackers/enterprise-mirror` — Full Migration Execution Plan

**Goal.** Make this fork's mirror-node data layer run on `@hiero-hackers/enterprise-mirror`
instead of hand-rolled axios + caches — replacing the transport, adopting the
package's converted types, and using its `KeysetPaginator` for tables and typed
repositories for reads.

This is the **execution** plan. The **audit** (what the package covers, where
the shapes diverge) is in [`migration.md`](./migration.md); this document is how
we actually land it, on the fork, without a big-bang. Package defects found
along the way go in [`UPSTREAM-ISSUES.md`](./UPSTREAM-ISSUES.md) so they get
filed rather than worked around and forgotten.

> **Package side is done — verified against `@hiero-hackers/enterprise-mirror`
> v0.2.0 (`main`, 2026-08-11).** Endpoint parity (100%), field parity (keys carry
> algorithm via `MirrorKey`, `alias`/`proxy_account_id`/fee timestamps added),
> account-lookup ergonomics (`findAccount` / `findByAlias` / `findByEvmAddress`),
> bidirectional pagination (`KeysetPaginator`), and a field-drift guard proving
> the converters are faithful.
>
> ⛔ **One open package defect now blocks a cache.**
> [#189](https://github.com/hiero-hackers/hiero-enterprise-js/issues/189) —
> `convertTokenInfo` collapses `pause_status` to a boolean, so `NOT_APPLICABLE`
> and `UNPAUSED` are indistinguishable. This fork renders that distinction, so
> **`TokenInfoCache` is deliberately not migrated** until it is fixed. Every
> other Wave 1 entity shipped. See [`UPSTREAM-ISSUES.md`](./UPSTREAM-ISSUES.md).
>
> **Every package bug found while starting Phase 0 is fixed and released.**
> All four shipped in v0.2.0; none blocks any wave.
>
> - [#137](https://github.com/hiero-hackers/hiero-enterprise-js/issues/137) —
>   `convertAccountInfo` dropped `balance.timestamp` and `balance.tokens`.
>   Had blocked Wave 0 (`AccountLocParser.ts:95` and `AccountTable.vue:38-44`
>   read `balance.tokens`). **Fixed:** `MirrorAccountInfo` carries
>   `balanceTimestamp` + `tokenBalances` from the same response, so the
>   reverse-adapter rebuilds the raw shape from one request. This also closes
>   the extra-round-trip concern in [`migration.md`](./migration.md) §3.7.
> - [#135](https://github.com/hiero-hackers/hiero-enterprise-js/issues/135) —
>   transaction memo decoded with `atob()`, mangling non-ASCII. **Fixed:**
>   `decodeMemo` now UTF-8-decodes the latin1 bytes `atob` returns. **Wave 2 is
>   unblocked.**
> - [#136](https://github.com/hiero-hackers/hiero-enterprise-js/issues/136) —
>   tinybar above 2^53 (~90.07M ℏ) lost precision at `JSON.parse` (7 of 10
>   sampled mainnet accounts were over that threshold). **Fixed, and it is a
>   breaking change the adapter must absorb:** every tinybar quantity the
>   package exposes is now a decimal **`string`** — `balance`, `pendingReward`,
>   `TokenBalance.balance`. The raw types this fork reads are still `number`, so
>   `packageToRaw` narrows them back via `tinybarToRaw` and Phase 1 ships
>   exactly today's precision. Actually *fixing* the explorer's precision is
>   Phase 2 work, once the string reaches the view.
> - [#138](https://github.com/hiero-hackers/hiero-enterprise-js/issues/138) —
>   `MirrorError.status`, needed to answer "is this a 404?" without parsing the
>   message. **Fixed;** `MirrorErrors.ts` depends on it.
>
> **And one capability landed that this plan had scoped as our work:**
> [#145](https://github.com/hiero-hackers/hiero-enterprise-js/issues/145) added
> `MirrorClientObserver` (`onRequestStart` / `onRetry` / `onRequestEnd`), which
> is the hook the `AxiosMonitor` bridge needed — see Phase 0 below.

---

## 0. Scope

**In scope — migrates to the package:** every `api/v1/` mirror-node call
(**~78 call sites across ~72 files**) — accounts, balances, tokens, NFTs,
transactions, contracts/EVM, topics, blocks, schedules, network, allowances,
airdrops, hooks, and `contracts/call`.

**Out of scope — stays on axios:** the non-mirror APIs — hgraph charts (~29
files), public labels (~17), Sourcify (~12), 4byte signatures (~6), geo, and
network/config bootstrap. **axios is not removed**, only its mirror-node use.

**The real cost.** Not the ~112 uniform cache files (mechanical) but the
**raw snake_case field reads spread across 40–70 component/analyzer files**
(`token_id` alone in ~41, `consensus_timestamp` ~27, `transaction_id` ~17,
`_type` ~12, `evm_address` ~10). Adopting the converted camelCase model ripples
through all of them. This is large-**mechanical**, not large-hard — so it must be
incremental and test-gated.

---

## 1. Prerequisite — consume the package

`@hiero-hackers/enterprise-mirror` has **zero runtime deps**, so linking is clean:

```bash
# in hiero-enterprise-js
pnpm --filter @hiero-hackers/enterprise-mirror build
# in this fork's _frontend
#   package.json: "@hiero-hackers/enterprise-mirror": "file:../../hiero-enterprise-js/packages/mirror"
npm install    # or pnpm; rebuild the package on change
```

No publish needed for fork development. (Publish via the enterprise-js release
workflow only if/when the fork is meant to consume a pinned npm version.)

**The shape to write against.** The ergonomic lookups are on the *repositories*,
not the client — the client exposes `queryAccount`, while `findAccount` lives on
`AccountRepository`.

In this fork, **do not build a client yourself** — call `mirrorRepositories()`
from `src/utils/mirror/MirrorRepositories.ts`. It follows the selected network
and attaches the loading/error observer, neither of which you get from a
hand-rolled client:

```ts
import { mirrorRepositories } from "@/utils/mirror/MirrorRepositories";

await mirrorRepositories().accountRepository.findAccount("0.0.2");
```

For reference, that helper is doing this (note `new MirrorNodeClient`, not
`createMirrorNodeClient` — the factory cannot pass an `observer`):

```ts
import { MirrorNodeClient, createMirrorRepositories } from "@hiero-hackers/enterprise-mirror";

const client = new MirrorNodeClient(url, { observer: mirrorMonitorObserver });
const repos = createMirrorRepositories(client);  // note: accountRepository, not accounts
```

Factory keys are suffixed: `accountRepository`, `tokenRepository`, `nftRepository`,
`topicRepository`, `transactionRepository`, `networkRepository`,
`scheduleRepository`, `blockRepository`, `contractRepository`.

---

## 2. Architecture — a transitional reverse-adapter

The move that makes "full" safe is to **decouple two changes that are usually
entangled**: swapping the *data layer* and adopting the *types*. A short-lived
per-entity adapter lets each be verified on its own.

```
Phase 1                          Phase 2 (per entity)
─────────                        ────────────────────
EntityCache.load()               EntityCache.load()
  → repo.findX()                   → repo.findX()   ← returns converted type
  → adapt(converted → raw)         (adapter deleted)
  → returns RAW type               → returns CONVERTED type
components unchanged              components read camelCase (codemod-assisted)
```

- **Phase 1** puts the package underneath *without touching components* — the
  reverse-adapter maps the converted result back to the explorer's existing
  `MirrorNodeSchemas` raw type. Verifiable cache-by-cache.
- **Phase 2** flips one entity's components to the converted model and deletes
  that entity's adapter. The spread cost, paid down entity by entity on a stable
  base.

---

## 3. Phases

### Phase 0 — Foundation (once)
- [x] Link the package (§1); confirm a trivial `findAccount` call resolves in the app. **Done** — `repos.accountRepository.findAccount("0.0.2")` returns the converted model live against mainnet.
- [x] `AxiosMonitor` bridge (migration §3.3). **Done** — `MirrorMonitor.ts`.
      Rather than wrapping the client, it implements the package's
      `MirrorClientObserver` (#145) and drives the same refs `AxiosStatus.vue`
      already binds. `AxiosMonitor` grew a transport-neutral
      `requestStarted` / `requestSucceeded` / `requestFailed` trio; the axios
      interceptors now call it too, so **both transports feed one set of
      counters** while they coexist. Failures are stored as an HTTP status
      (`number | null`, null = no response) instead of an axios error object,
      which is what lets a `fetch`-based transport report into the same banner.
- [x] A `packageToRaw/` adapter module skeleton. **Done** —
      `src/utils/mirror/`: `MirrorRepositories.ts` (network-following client),
      `packageToRaw.ts` (reverse-adapter), `MirrorErrors.ts` (404 → null),
      `MirrorMonitor.ts` (loading/error bridge).
      The codemod field dictionary is Phase 2 work and not needed yet.

**Phase 0 is complete.** Wave 1 can start.

**Repeat for every new cache:** the client must be built with the observer
attached, which is why `MirrorRepositories.ts` calls `new MirrorNodeClient(url,
{observer})` directly rather than `createMirrorNodeClient()` — the factory has
no way to pass one. Any code path that builds its own client without the
observer is invisible to the global spinner.

**A note on the client.** `RouteManager` reassigns a *global*
`axios.defaults.baseURL` when the user switches network, so the package client
cannot be a module-level singleton — it would pin whichever network loaded
first and silently serve the wrong chain. `mirrorRepositories()` keys the client
on that base URL and rebuilds on change; when Phase 4 removes axios from the
mirror path, it reads `RouteManager.currentNetworkEntry` instead.

### Phase 1 — Data layer under every cache (components frozen)
- [ ] For each mirror cache, replace the `axios.get/post` in `load()` with the
      matching repository call, then `adapt(converted → raw)`.
- [ ] Per-entity live-response diff (raw axios vs package, same id) as the oracle.
- [ ] Cypress + Vitest green after each cache.

**Per-cache checklist** (the account wave produced this; it should hold for all):

0. **Prefer the unvalidated repository method.** Where the package offers both a
   permissive method and a format-checking wrapper (`findAccount` vs
   `findByAlias` / `findByEvmAddress`), take the permissive one. The axios call
   being replaced sent whatever it was given straight to the mirror node, which
   resolves ID / alias / address interchangeably; a wrapper can only ever
   resolve *less*, so it can refuse a lookup that used to render an entity and
   show the user an error instead. For well-formed input the two are identical,
   so there is no upside. Tighten later, deliberately, if ever.
1. `load()` calls `mirrorRepositories().<repo>.<method>()` — never a client you
   built yourself, or the request is invisible to the global spinner.
2. 404 → `null` via `isMirrorNotFound`, not an axios status check.
3. Write the entity's `…ToRaw` in `packageToRaw.ts`. Check the raw type for
   `| undefined` members and **omit** those keys when absent (§6).
4. Narrow tinybar strings back to `number` with `tinybarToRaw`.
5. **Add the entity to the fidelity harness (§6.1)** using its existing fixtures
   from `tests/unit/Mocks.ts`. This is the gate — a wave is not done until its
   payloads round-trip.
6. Then run the entity's existing specs. They should pass **unchanged**, except
   for request-log assertions that encode axios's synchronous dispatch (§6).

### Phase 2 — Flip types, delete adapters (per entity)
- [ ] Cache returns the converted type; codemod the reader files snake→camel;
      handle `key` → `MirrorKey{key,type}`, `null`↔`undefined`, decoded values.
- [ ] Delete that entity's reverse-adapter + its `MirrorNodeSchemas` raw type.
- [ ] Tests green per entity.

### Phase 3 — Capabilities

> **Correction from the Wave 2 spike: `KeysetPaginator` is optional, and it is
> not what Wave 2 needs.** This plan had entangled two separate changes.
>
> The bidirectional cursor lives in **`RowBuffer`**, not in the 20
> `*TableController`s. Each controller only implements
> `load(key, operator, order, limit)` — a *single-page* query. So:
>
> - **Phase 1 for tables** swaps the transport inside each `load()` and leaves
>   `RowBuffer` untouched. Paging behaviour cannot change, because the paging
>   code does not change. Per-controller, independently testable — the same
>   increment as Waves 0–1. **This is Wave 2.**
> - **Adopting `KeysetPaginator`** replaces `RowBuffer` itself: one shared
>   change affecting all 20 tables at once. That is a simplification worth
>   taking *later*, on a stable base — not a prerequisite.
>
> The two surfaces line up almost exactly, which is why the swap is cheap:
> explorer `KeyOperator`/`SortOrder` are string enums whose values
> (`"gt"|"gte"|"lt"|"lte"`, `"asc"|"desc"`) are identical to the package's
> string-literal unions, and `operator + ":" + key` becomes
> `{field: {[operator]: key}}`. `utils/mirror/MirrorQueries.ts` holds the two
> compile-time bridges (`keyFilter`, `sortOrder`); there is no runtime
> behaviour in them to get wrong.

- [ ] `*TableController`s → `KeysetPaginator` (prev/next); drop bespoke cursor
      operator-flipping and `links.next` handling. **Optional** — see above.
- [ ] `AccountBy{Id,Address,Alias}Cache` → `findAccount` / `findByEvmAddress` /
      `findByAlias` (base32).
- [ ] `ERCUtils` / `ContractCallBuilder` → `ContractRepository.call`.
- [ ] Downloaders (`RewardDownloader`, transaction downloaders) → `collectAll`/`paginate`.

### Phase 4 — Cleanup
- [ ] Delete dead mirror-node axios wiring (keep it for the out-of-scope APIs).
- [ ] Remove now-unused `MirrorNodeSchemas` types.
- [ ] Retire the transitional adapter module.

---

## 4. Wave order (start with the reference, then fan out)

Do **account end-to-end first** (Phases 1→2→3) — it establishes the adapter
pattern, the codemod dictionary, and the loading/error bridge. Every later entity
is a copy of that template.

| Wave | Entities (caches → repo) | Notes |
|---|---|---|
| **0 — reference** ✅ | Account (`AccountBy{Id,Address,Alias}Cache` → `findAccount`) | **done.** All three use `findAccount`, not the validating wrappers — see below |
| 1 — leaf singles 🟦 | **Done except token:** Contract (`ContractBy{Id,Address}Cache`), Block (`BlockBy{Nb,Hash,Ts}Cache`), Schedule (`ScheduleByIdCache`), Topic (`TopicByIdCache`). `TokenInfoCache` **blocked** by [#189](https://github.com/hiero-hackers/hiero-enterprise-js/issues/189) — `pause_status` data loss | 1:1 `findById` |
| 2 — tables 🟦 | 20 `*TableController`s: transactions, account tokens, NFTs, token holders, allowances, contracts, topics, blocks. **Transport swap only** — `RowBuffer` keeps the cursor | repository `list`/`find` + `RangeFilter`; **not** `KeysetPaginator` |
| 3 — contracts/EVM | results (`ContractResultBy*`), logs (`ContractResultsLogsByContractIdCache`), state (`LogicContractCache`), actions, `contracts/call` (`ERCUtils`, `ContractCallBuilder`) | richest field set |
| 4 — network | nodes (`NodeCache`), stake (`StakeCache`), fees (`NetworkFeesCache`), exchange rate (`HbarPriceCache`), supply, registered nodes (`RegisteredNodeCache`) | small |
| 5 — account sub-resources | balances (`BalanceCache`), allowances (Hbar/Token/Nft controllers), airdrops (`PendingAirdropCache`), hooks (`HooksByAccountIdCache`, `HookStorageByIdCache`), rewards | |

---

## 5. Codemod / field dictionary

The renames are systematic but not trivial (`account`→`accountId`,
`expiry_timestamp`→`expirationTimestamp`, `key`→`key.key`+`key.type`). The
package's **converters are the authoritative raw→converted map** — generate a
per-entity dictionary from them (or from the WS5 drift fixtures) and drive a
`ts-morph`/jscodeshift pass per entity in Phase 2. Hand-review each: nullability
(`=== null` guards), decoded values (`memo`), and the `MirrorKey` object shape
need eyes, not just renames.

---

## 6. Verification & rollback

- **Net:** the fork's existing **Cypress + Vitest** (`cypress.config.js`,
  `vitest.config.ts`, `tests/`). Run per cache (Phase 1) and per entity (Phase 2).

### 6.1 The fidelity gate — how we know the swap is invisible

`tests/unit/utils/mirror/roundTripFidelity.spec.ts`. **This is the primary
safety mechanism of Phase 1 and every wave must extend it.**

The old data path was trivial: `axios.get()` handed components `response.data`,
the parsed wire payload verbatim. So the correctness condition is exact, and
checkable offline against fixtures — no live network, no flakiness:

```
wire JSON → package parse + convert → <entity>ToRaw  ≡  wire JSON
```

The test feeds a real wire payload in at the mock, drives the **real cache**
(not the adapter alone, so the package's own parsing and conversion are covered
too), and compares structurally. It reports three things, and asserts on each:

| | Meaning | Allowed? |
|---|---|---|
| `changed` | a value the wire sent came back different | **never** — hard failure |
| `lost` | a key the wire sent is missing | only if in `DOCUMENTED_DROPS` |
| `added` | a key the adapter invented | only `null` fills for fields the raw type declares `\| null` |

Comparison is **order-insensitive** (`canonical()`): object key order is not
data, and the adapter has no reason to preserve the mirror node's ordering.
Comparing on it reports differences that do not exist — the first version of
this harness did exactly that and flagged all 11 fixtures over `balance`.

**What it caught on the account wave alone**, none of which the component tests
would have found:
- tinybar `string`s passed into `number` fields (upstream #136 changed the type)
- `delegation_address` / `pending_reward` fabricated as present-and-`undefined`
  where the wire omits the key — these are *optional*, not nullable, so
  inventing them changes `"key" in account` and breaks `toStrictEqual`
- and it proves the remaining `null` fills are confined to genuinely nullable
  fields, which components already handle

**Per wave:** add a `describe` block with that entity's existing fixtures from
`tests/unit/Mocks.ts`. If a fixture will not round-trip, that is a finding —
either the adapter is lossy or the package drops a field. Resolve it or add it
to `DOCUMENTED_DROPS` **with a reason**, before the wave lands. Do not discover
it later in the UI.

**The `null`-fill caveat — check this per wave.** `NULL_FILLED` is the one place
the data genuinely differs from the wire: where the mirror node omitted an
optional field, the adapter emits `null`. That is invisible to a component
reading the value or testing it for truthiness, but **not** to one testing
`!== undefined` — `null !== undefined` is `true`, so such a guard flips.

**Prefer omitting over null-filling.** Wave 1 showed the allowlist is a last
resort, not a first move. Where a raw field can be made optional, the adapter
should emit *no key* when the wire sent none — exact fidelity, no allowance
needed. `permanent_removal`, `nonce`, `custom_fees` and `fee_exempt_key_list`
were all moved to omission, and `ContractByIdCache.spec` caught the first: it
asserts `toStrictEqual` against a wire fixture, so an invented
`permanent_removal: null` failed immediately.

The distinction that matters when omitting: **only `undefined` means absent.**
The package's converters pass raw values through, so an explicit `null` on the
wire arrives as `null` and must be preserved — dropping that is the opposite
error, losing a key the node did send. Guard on `!== undefined`, never
`!= null`. (Wave 1 made both mistakes in turn before settling here.)

The harness also asserts that every allowed addition is **actually `null`**.
Without that, the allowlist rubber-stamps fabricated values — it is what caught
the adapter emitting `nonce: undefined` and a synthesised empty `custom_fees`.

Before adding a field to `NULL_FILLED`, grep for that pattern:

```bash
grep -rnE "<field>\s*(!==|===)\s*undefined" src
```

For accounts this is clean. But `NodeAnalyzer.ts:69` does exactly
`decline_reward !== undefined` on a **network node** — so **Wave 4 (nodes) must
handle this before it null-fills `decline_reward`**, or node staking rendering
changes. Same field name, different entity; the account wave is unaffected.

The plan's original "live-response diff against mainnet ids" idea still has
value as a smoke test, but it is slow, needs network, and drifts with chain
state. This harness is the deterministic version of the same question and
should be the gate.

- **How to actually run it here.** Two environment traps, both hit during Wave 0:

  1. **Node ≥ 22.12.** Vite 8 declares `^20.19.0 || >=22.12.0`; on 22.11 the
     whole suite dies with `ERR_REQUIRE_ESM` before a single test runs. The repo
     ships no `.nvmrc`, so an nvm default of 22.11 looks like a code failure.
  2. **Never raise `--max-old-space-size` for vitest.** `vitest.config.ts` uses
     `pool: "forks"`, so the flag is inherited by *every* worker — on an 8 GB
     machine that is 8 workers each authorised to take all of RAM, and it will
     swap the box to death. Vitest needs well under 1 GB total. Cap parallelism
     instead if the machine is small.

  ```bash
  npx vitest run --maxWorkers=3
  ```

  The one place a bigger heap **is** required is `vue-tsc`, which OOMs at the
  ~2 GB default on this codebase. It is a single process, so it is safe — but
  run it on its own, never alongside a test run:

  ```bash
  NODE_OPTIONS=--max-old-space-size=4096 npx vue-tsc --noEmit -p tsconfig.vitest.json --composite false
  ```

  The full unit suite takes ~9 minutes; prefer targeted file runs while
  iterating on a cache.

- **How the tests keep working across the transport swap.** Every unit test here
  mocks **axios** via `axios-mock-adapter`, which hooks the axios *adapter* and
  therefore cannot see the package's `fetch`. Left alone, a cache moving onto
  the package silently stops being served by its mock and reaches for the real
  network — and the failure surfaces as a logic bug (a null value, a missing
  error notification), not as "you forgot a mock". `AccountByIdCache` broke 20
  assertions in `AccountLocParser.spec.ts` this way.

  **Resolution:** `tests/unit/globalSetup.js` installs a `fetch` shim that
  routes `/api/v1/` requests back through `axios`, so the existing mocks keep
  serving both transports and **no test has to change as its cache migrates**.
  Non-mirror traffic (Sourcify, 4byte, hgraph, workers) passes to the real
  `fetch` untouched. This is test-only; nothing in `src/` depends on it.

  The shim normalises two things that would otherwise force pointless test
  churn, both learned the hard way:

  1. **Absolute → relative URL.** The package builds `${baseUrl}${path}`; the
     axios code sent a relative path, and `fetchGetURLs` reads `config.url`
     verbatim.
  2. **Query string → `params` object.** The package puts the query *in the
     path* (`/api/v1/blocks?timestamp=gte:…&limit=1&order=asc`), whereas axios
     passed a separate `params` object, so the recorded URL was the bare path.
     Without splitting it back out, **every request-log assertion touching a
     parameterised endpoint breaks** — that alone accounted for most of the 57
     failures when Wave 1 first ran, and Wave 2's tables are *all*
     parameterised.

- **Requests are no longer issued synchronously.** axios invoked its adapter
  during the calling tick, so `axios-mock-adapter` recorded a request the moment
  a component mounted. The package queues through a `RequestGate` and issues on
  a later tick. Any test asserting the request log *before* an `await` will no
  longer see a migrated request at all (`AdminKeyDetails.spec.ts`), and any test
  asserting exact log *order* will see the migrated entry slide one position
  later (`AccountDetails.spec.ts`, 9 assertions).

  Neither is a regression — the synchronous timing was an axios implementation
  detail these tests happened to encode.

  **Policy (adopted after three waves of hand-reordering):** convert affected
  sites to `expectSameRequests(mock, [...])` from `tests/unit/MockUtils.ts`. It
  compares the request log as a **multiset** — these exact requests, none
  missing, none extra, duplicates counted — and stops pinning the interleaving,
  which was never a real guarantee. The multiset form preserves the signal that
  has actually caught bugs (a failed lookup means a *missing* request; the
  `timestamp: {eq: ...}` serialisation bug surfaced exactly that way). Convert
  only sites the migration churns, not wholesale.

  **Diagnostic discipline before editing any assertion:** compare the expected
  and received array *lengths* first. Same length ⇒ reordering, use the helper.
  Received shorter ⇒ requests are missing — that is a real bug in the migration,
  and no assertion may be touched until it is explained. (Learned by
  blind-reordering specs that were failing for a real reason.)

- **What the adapter must preserve, learned the hard way.** `toStrictEqual`
  against a wire fixture distinguishes *absent* from *present-and-`undefined`*.
  Raw fields typed `| undefined` (account: `delegation_address`,
  `pending_reward`) are omitted by the mirror node, so the adapter must omit
  them too — a conditional spread, not `field: value ?? undefined`. Expect the
  same trap in every entity; check each raw type for `| undefined` members
  before writing its adapter.
- **Oracle:** per-entity live-response diff (raw axios vs package) for a fixed set
  of mainnet/testnet ids — a mismatch is in the adapter, not the data (the WS5
  drift guard already proves the package faithful).
- **A flaky assertion to know about — not ours.**
  `tests/unit/account/TokensSection.spec.ts` has an `afterAll` that pins the
  exact request log accumulated across all five of its tests. At **default
  parallelism it fails** (53 expected vs 57 actual) — on a clean checkout of
  this branch as well as with the migration applied, verified by stashing. At
  `--maxWorkers=3` it **passes**. So it is sensitive to worker count and
  execution interleaving, not to this migration. Its five tests always pass;
  only the cross-test aggregate is unstable. If you see it red, check your
  worker count before blaming a wave.

- **Rollback unit = one entity.** Because Phase 1 keeps raw types and Phase 2 is
  per-entity, any regression reverts a single entity's commit, not the migration.

---

## 7. Definition of done

- Every `api/v1/` call in the fork goes through `@hiero-hackers/enterprise-mirror`.
- Components read the converted model; `MirrorNodeSchemas` raw types and the
  transitional adapters are deleted.
- Tables use `KeysetPaginator`; account lookups use the `findAccount` family;
  `contracts/call` uses `ContractRepository.call`.
- axios remains only for the out-of-scope APIs (hgraph, labels, Sourcify, 4byte,
  config).
- Cypress + Vitest green.

---

## 8. Tracking

Status keys: ⬜ not started · 🟦 Phase 1 (data layer) · 🟨 Phase 2 (types) ·
🟩 Phase 3 (capabilities) · ✅ done.

Foundation (Phase 0) is ✅ — package linked and installed, reverse-adapter,
404→null, and the loading/error bridge all landed; `npm run type-check` green.

| Entity | Repo target | Status |
|---|---|---|
| Account | `findAccount` (all three caches) | 🟦 **Wave 0 complete** — `AccountBy{Id,Address,Alias}Cache` all on the package, fidelity-gated |
| Token info | `TokenRepository.findById` | ⛔ **blocked** — [#189](https://github.com/hiero-hackers/hiero-enterprise-js/issues/189) loses `pause_status` (`NOT_APPLICABLE` vs `UNPAUSED`) |
| Contract | `ContractRepository.findById` | 🟦 both caches migrated, fidelity-gated |
| Block | `BlockRepository.findByHashOrNumber` | 🟦 all three caches migrated (`ByTs` uses `list` + `RangeFilter`) |
| Schedule | `ScheduleRepository.findById` | 🟦 migrated, fidelity-gated |
| Topic + messages | `TopicRepository.*` | 🟦 `TopicByIdCache` migrated; messages are Wave 2 |
| Transactions (+ tables) | `TransactionRepository` + `KeysetPaginator` | ⬜ |
| Account tokens / NFTs | `AccountRepository.findTokens` / `NftRepository.*` | ⬜ |
| Token holders | `TokenRepository.findHolders` | ⬜ |
| Contract results / logs / state / actions | `ContractRepository.*` | ⬜ |
| `contracts/call` | `ContractRepository.call` | ⬜ |
| Network (nodes/stake/fees/rate/supply/registered) | `NetworkRepository.*` | ⬜ |
| Balances | `AccountRepository.listBalances` / `getBalance` | ⬜ |
| Allowances (hbar/token/nft) | `AccountRepository.find*Allowances` | ⬜ |
| Airdrops | `AccountRepository.findPendingAirdrops` | ⬜ |
| Hooks + storage | `AccountRepository.findHooks` / `findHookStorage` | ⬜ |
| Rewards | `AccountRepository.findRewards` | ⬜ |
