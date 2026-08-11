# Migration Audit — Explorer mirror-node layer → `@hiero-hackers/enterprise-mirror`

**Question this answers:** does `hiero-enterprise-js` (`@hiero-hackers/enterprise-mirror`)
enable the *same* mirror-node querying that `hiero-mirror-node-explorer`
requires?

**Verdict:** Yes — on endpoint coverage. Every mirror-node REST endpoint and
query parameter the explorer actually calls is supported by
`@hiero-hackers/enterprise-mirror`; the package is a strict **superset** (43 endpoints
used by the explorer vs. 48 operations covered by the package, all
parameter-complete against OpenAPI spec v0.159). There are **no coverage gaps**.

The migration cost is therefore **architectural, not functional**: the explorer
hand-rolls an axios + reactive-cache + manual-pagination layer; the package
offers a `fetch`-based, rate-limited, Promise-returning repository API. Swapping
one for the other means rebuilding the *plumbing* (reactivity, loading/error
signals, bidirectional table pagination), not adding missing queries.

---

## 1. Endpoint coverage matrix

Source of truth: the explorer inventory (every real `api/v1/` call across
`src/utils/cache/*`, `src/components/**/*TableController.ts`, downloaders,
`SearchAgent`) vs. the `@hiero-hackers/enterprise-mirror` repository surface.

Legend: ✅ covered · ⚠️ covered but with a semantic caveat (see §3).

### Accounts / balances / allowances / airdrops / hooks

| Explorer endpoint | Explorer params | Package method | Status |
|---|---|---|---|
| `GET /accounts/{id}` | — | `AccountRepository.findByAccountId` | ✅ |
| `GET /accounts/{evmAddress}` | — | `AccountRepository.findByAlias` | ⚠️ EVM-only (§3.1) |
| `GET /accounts/{base32Alias}` | — | `findByAccountId` (no dedicated method) | ⚠️ §3.1 |
| `GET /accounts` | `account.publickey`, `limit` | `AccountRepository.list` | ✅ |
| `GET /accounts/{id}/tokens` | `token.id`, `limit` | `AccountRepository.findTokens` | ✅ |
| `GET /accounts/{id}/nfts` | `token.id`, `serialnumber`, `spender.id`, `limit`, `order` | `NftRepository.findByOwner` | ✅ |
| `GET /accounts/{id}/allowances/crypto` | `spender.id`, `limit`, `order` | `AccountRepository.findCryptoAllowances` | ✅ |
| `GET /accounts/{id}/allowances/tokens` | `spender.id`, `token.id`, `limit`, `order` | `AccountRepository.findTokenAllowances` | ✅ |
| `GET /accounts/{id}/allowances/nfts` | `account.id`, `token.id`, `limit`, `order` | `AccountRepository.findNftAllowances` | ✅ |
| `GET /accounts/{id}/rewards` | `timestamp`, `limit` | `AccountRepository.findRewards` | ✅ |
| `GET /accounts/{id}/airdrops/pending` | `token.id` | `AccountRepository.findPendingAirdrops` | ✅ |
| `GET /accounts/{id}/hooks` | `limit`, `order` | `AccountRepository.findHooks` | ✅ |
| `GET /accounts/{id}/hooks/{hookId}/storage` | `limit`, `order` | `AccountRepository.findHookStorage` | ✅ |
| `GET /balances` | `account.id` | `AccountRepository.listBalances` | ✅ |

### Tokens / NFTs

| Explorer endpoint | Explorer params | Package method | Status |
|---|---|---|---|
| `GET /tokens/{id}` | — | `TokenRepository.findById` | ✅ |
| `GET /tokens` | `token.id`, `order`, `type`, `name`, `limit` | `TokenRepository.list` | ✅ |
| `GET /tokens/{id}/nfts` | `serialnumber`, `limit`, `order` | `NftRepository.findByType` | ✅ |
| `GET /tokens/{id}/nfts/{serial}` | — | `NftRepository.findBySerial` | ✅ |
| `GET /tokens/{id}/nfts/{serial}/transactions` | `timestamp`, `limit`, `order` | `NftRepository.findTransactions` | ✅ |
| `GET /tokens/{id}/balances` | `account.id`, `limit`, `order` | `TokenRepository.findHolders` | ✅ |

### Contracts (EVM read surface)

| Explorer endpoint | Explorer params | Package method | Status |
|---|---|---|---|
| `GET /contracts/{idOrAddress}` | — | `ContractRepository.findById` | ✅ |
| `GET /contracts` | `contract.id`, `limit`, `order` | `ContractRepository.list` | ✅ |
| `GET /contracts/{id}/results` | `internal`, `timestamp`, `limit`, `order` | `ContractRepository.findResults` | ✅ |
| `GET /contracts/results` | `timestamp`, `internal`, `limit` | `ContractRepository.listResults` | ✅ |
| `GET /contracts/{id}/results/{timestamp}` | — | `ContractRepository.findResultByTimestamp` | ✅ |
| `GET /contracts/results/{txIdOrHash}` | — | `ContractRepository.findResult` | ✅ |
| `GET /contracts/results/{txIdOrHash}/actions` | `limit` | `ContractRepository.findActions` | ✅ |
| `GET /contracts/{id}/results/logs` | `limit`, `order` | `ContractRepository.findLogs` | ✅ |
| `GET /contracts/{id}/state` | `slot` | `ContractRepository.findState` | ✅ |
| `POST /contracts/call` | body `{data, to, value?}` | `ContractRepository.call` | ⚠️ §3.4 |

### Blocks / transactions / topics / schedules

| Explorer endpoint | Explorer params | Package method | Status |
|---|---|---|---|
| `GET /blocks/{numberOrHash}` | — | `BlockRepository.findByHashOrNumber` | ✅ |
| `GET /blocks` | `timestamp`, `block.number`, `limit`, `order` | `BlockRepository.list` | ✅ |
| `GET /transactions/{idOrHash}` | `nonce` | `TransactionRepository.findById` | ✅ |
| `GET /transactions` | `account.id`, `transactiontype`, `result`, `timestamp`, `limit`, `order` | `TransactionRepository.find` | ✅ |
| `GET /topics/{id}` | — | `TopicRepository.findById` | ✅ |
| `GET /topics/{id}/messages` | `timestamp`, `limit`, `order` | `TopicRepository.findByTopicId` | ✅ |
| `GET /topics/{id}/messages/{seq}` | — | `TopicRepository.findByTopicIdAndSequenceNumber` | ✅ |
| `GET /topics/messages/{timestamp}` | — | `TopicRepository.findMessageByTimestamp` | ✅ |
| `GET /schedules/{id}` | — | `ScheduleRepository.findById` | ✅ |

### Network

| Explorer endpoint | Explorer params | Package method | Status |
|---|---|---|---|
| `GET /network/nodes` | `limit` | `NetworkRepository.findNodes` | ✅ |
| `GET /network/stake` | — | `NetworkRepository.findStakingRewards` | ✅ |
| `GET /network/supply` | `timestamp` | `NetworkRepository.findNetworkSupplies` | ✅ |
| `GET /network/exchangerate` | `timestamp` | `NetworkRepository.findExchangeRates` | ✅ |
| `GET /network/fees` | `timestamp` | `NetworkRepository.findFees` | ✅ |
| `GET /network/registered-nodes` | `limit` | `NetworkRepository.findRegisteredNodes` | ✅ |

### Package endpoints the explorer does *not* use (headroom)

`GET /accounts/{id}/airdrops/outstanding`, `GET /contracts/results/{txIdOrHash}/opcodes`,
`GET /contracts/results/logs` (network-wide log search),
`GET /schedules` (list), `POST /network/fees` (HIP-1313 fee estimate).
These add future capability at no migration cost.

### Out of scope (not mirror-node REST — no migration involved)

`4byte.directory` signature lookups (`SignatureCache`, different host),
Sourcify contract verification, name-service providers, and the local bytecode
disassembler (`utils/bytecode_tools/*`) — none of these hit the mirror node.

---

## 2. Architectural differences (where the actual work is)

| Concern | Explorer today | `@hiero-hackers/enterprise-mirror` | Migration implication |
|---|---|---|---|
| Transport | `axios` w/ global `baseURL` | `fetch` (Node 18+ / browser) | Package is dependency-free; drop axios for the mirror path. |
| Rate limiting | None (relies on server) | Proactive `RequestGate` (`maxConcurrent`, `maxRequestsPerSecond`) | **Improvement** — client-side throttling for free. |
| Result shape | Raw response types (`MirrorNodeSchemas.ts`) | Converted, camelCased domain types + converters | Need a **type-adapter layer** or codemod (§3.5). |
| Query filters | Manual `gt/gte/lt/lte:` string prefixing per call | `RangeFilter` objects `{ gte, lte, gt, lt, eq }` + array unions | Cleaner, but call sites must be rewritten. |
| Pagination | Manual `links.next` following; **bidirectional** (prev/next) via cursor operator flipping in `TableController` | Continuable `Page.next()` + `collectAll`/`paginate` (forward), **plus `KeysetPaginator` for prev/next** | **Resolved** — see §3.2. |
| Caching / reactivity | `EntityCache<K,E>` → Vue `Ref`s, freshness, `makeLookup` | Plain Promises, no framework coupling | Package returns Promises; the Vue reactive cache stays and wraps package calls. |
| Loading / error UX | `AxiosMonitor` interceptors drive global spinner + error banner refs | No global loading/error signal | Need an **adapter** to reproduce the monitor (§3.3). |
| Config / networks | `networks-config` (multi-network, custom URLs) | `createMirrorNodeClient({ network })` or explicit base URL | One client instance per selected network; wire to existing config. |

---

## 3. Gaps & mismatches requiring attention

These do not block migration but each needs a deliberate decision.

### 3.1 Account alias lookup is EVM-only — ✅ RESOLVED
`AccountByAliasCache` resolves **base32 aliases**; the package's original
`findByAlias` **rejected** anything that wasn't a `0x`-prefixed 20-byte hex EVM
address. The endpoint itself accepts id / base32-alias / EVM-address
interchangeably.

**Resolution (shipped):** upstream added `findAccount`, which accepts all three
forms unchecked — account ID, base32 alias, or EVM address — with
`findByAccountId` / `findByAlias` / `findByEvmAddress` kept as intent-revealing
wrappers that *do* validate. `AccountByIdCache` already uses `findAccount`;
`AccountByAliasCache` and `AccountByAddressCache` should use it or the
format-checked wrapper, as each prefers.

### 3.2 Table pagination is forward-only in the package — ✅ RESOLVED
Explorer `*TableController`s page **both directions** by flipping cursor
operators (`gt`/`gte` vs `lt`/`lte`) against the sort order. `Page.next()`
only walks `links.next` forward, and the mirror node emits no `links.prev`, so
backward paging can't come from `Page.next()` alone.
**Resolution (shipped):** `@hiero-hackers/enterprise-mirror` now exports
`KeysetPaginator` (`packages/mirror/src/utils/KeysetPaginator.ts`), a
framework-agnostic bidirectional cursor that reconstructs the previous page the
same way the explorer's controllers do — query strictly before the current
first row in the inverted order, then reverse — over the ordinary repository
methods and their `RangeFilter` params. It exposes
`first()` / `next()` / `previous()` plus exact `hasNext` / `hasPrevious`
flags. The migrated `TableController` can delegate its `load(key, operator,
order, limit)` primitive straight to a one-line `KeysetPaginator` `load`
adapter, retiring the bespoke cursor bookkeeping. See the package README
(“Bidirectional (prev/next) pagination”) and
`test/unit/utils/KeysetPaginator.test.ts`.

### 3.3 No global loading/error monitor — ✅ RESOLVED
`AxiosMonitor` centralises the spinner, request counting, and the error
banner (`explanation`/`suggestion` refs consumed by `AxiosStatus.vue`).
The package surfaces errors as typed `MirrorError` rejections and originally
had no ambient "is anything loading" signal.

**Resolution (shipped, both sides).** Upstream added `MirrorClientObserver`
(hiero-hackers/hiero-enterprise-js#145) — `onRequestStart` / `onRetry` /
`onRequestEnd`, error-isolated telemetry with start/end guaranteed 1:1 and
retries nested *inside* one pair. On this side, `utils/mirror/MirrorMonitor.ts`
implements it and drives the existing refs, so `AxiosStatus.vue` is unchanged.

Two details make the two transports coexist rather than compete:

- `AxiosMonitor` now exposes a transport-neutral
  `requestStarted` / `requestSucceeded` / `requestFailed` trio, and its **axios
  interceptors call it too** — one set of counters, whatever the transport.
- Failures are recorded as an HTTP status (`number | null`, null = no response
  arrived) rather than as an axios error object. The banner's classifier reads
  that status, so a `fetch`-based failure classifies identically to an axios one.

Caveat, from the observer's contract: its bracket covers the *transport*, and
schema validation runs after it. A response that arrives but fails validation
counts as a success here while the query promise rejects. This matches axios,
which also counted a 200 as success regardless of what the caller made of the
body.

### 3.4 `contracts/call` currently bypasses the shared pipeline
`utils/ERCUtils.ts` uses a **separate** axios instance (`privateAxios`) for
`POST /contracts/call`, deliberately skipping interceptors. The package's
`ContractRepository.call` routes through the same rate gate as everything
else.
**Resolution:** acceptable/desirable behaviour change — but verify the ERC
read path (`decimals()`, `name()`, etc.) tolerates being rate-gated and that
its error handling matches `MirrorError` rather than raw axios errors.

### 3.5 Response-type divergence — the biggest single cost
The explorer's components are typed against `MirrorNodeSchemas.ts`, which is
the **raw mirror-node wire shape**. The package returns **converted domain
types**. These are not cosmetically different — they diverge on five axes, so
no field is safe to pass through unmapped:

1. **Naming.** Raw snake_case → package camelCase, often renamed:
   `account` → `accountId`, `transaction_id` → `transactionId`,
   `charged_tx_fee` → `chargedTxFee`, `token_transfers` → `tokenTransfers`.
2. **Flattening.** Nested wire objects collapse to scalars:
   `key: { _type, key }` → `key: string`; `balance: { balance }` → `balance:
   number`; `batch_key: { key }` → `batchKey: string`.
3. **Null vs. undefined.** The explorer models absent fields as `T | null`
   (and checks `=== null`); the package uses optional `T | undefined` and
   omits the key. Every guard needs review.
4. **Value transforms.** The package decodes/normalises on the way out —
   `memo_base64` → decoded UTF-8 text; HBAR via `utils/Units`. The explorer
   carries raw values and decodes in the view. **Tinybar quantities are decimal
   `string`s** in the package (`balance`, `pendingReward`,
   `TokenBalance.balance`) — deliberately, because live mainnet values exceed
   `2**53` and `JSON.parse` into a `number` loses precision
   (hiero-hackers/hiero-enterprise-js#136). The explorer's raw types are
   `number`, so the reverse-adapter narrows them back (`tinybarToRaw`) and
   Phase 1 preserves exactly today's precision — no better, no worse. Phase 2 is
   where the string can reach the view and the explorer's own long-standing
   precision bug actually gets fixed.
5. **Derived fields.** The package synthesises fields the wire lacks:
   `successful` (from `result === "SUCCESS"`), `type` (uppercased name).
   Convenient, but they don't line up 1:1 with the explorer's own derivations.

**Resolution:** a thin adapter module (`schemas ↔ package types`) is
mandatory, not optional, and is the dominant line-count of the migration.
Build it per-entity and migrate components incrementally behind it rather than
attempting a big-bang type swap.

**Dropped-field audit (done, package side).** A full field-by-field diff of all
35 converters against the raw types and this explorer's `MirrorNodeSchemas.ts` +
component usage is complete — tracked as WS2 in the package's
`packages/mirror/COMPLETENESS.md`. Result: the converted model is close to
complete; only **six** fields are dropped, **four** of them actually rendered
here:

| Field (wire) | Entity | Rendered by (explorer) |
|---|---|---|
| `alias` | account | `AccountByAliasCache`, `AccountLocParser`, `StopStackingController` |
| `proxy_account_id` | contract | `ContractDetails_Summary.vue:141` |
| `custom_fees.created_timestamp` | topic | `TopicFeesSection.vue:20` |
| key `_type` (algorithm) | token (9 keys) | `TokenKeysSection.vue` (ECDSA/ED25519 badge) |

The first three are trivial additive fixes upstream; the key `_type` needs a
key-representation decision (the package flattens every key to a bare string).
Two further drops (token `custom_fees.created_timestamp`, exchange-rate
set-level `timestamp`) are schema-only here — declared but not read — so they
are omitted upstream with a stated reason. Net: once WS2 lands, **no field this
explorer renders is missing** from the package, and the adapter above only has
to bridge *shape* (naming/nesting/null), not recover lost data.

### 3.7 Embedded-response collapse → extra round-trips — ✅ RESOLVED
The raw `GET /accounts/{id}` response **embeds** the account's HBAR balance,
its per-token balances (`balance.tokens[]`), and recent `transactions[]` — the
explorer's `AccountBalanceTransactions` type keeps all of it from that single
call. The package's `convertAccountInfo` **discards the embedded token list and
transactions**, exposing only a scalar `balance`. To recover the token
balances a consumer must call `getBalance()` — which issues **another**
`GET /accounts/{id}` and parses the same payload for a different slice — or
`findTokens()` (a separate `GET /accounts/{id}/tokens`). The `RequestGate`
rate-limits but does **not** de-duplicate, so "account info + its token
balances" is genuinely two HTTP round-trips through the package where the raw
API (and the explorer) needs one.

This is the only material call-count regression found; elsewhere the package is
a 1:1 per-endpoint mapping. It is contained in practice — the explorer already
uses separate calls for its token-relationship and balance tables
(`TokenRelationshipCache` → `/accounts/{id}/tokens`, `BalanceCache` →
`/balances`) — so only the account *summary's* embedded token list is affected.
**Resolution options:** (a) accept the extra call for the summary; (b) use
`getBalance()` as the single source when both balance and tokens are needed and
derive display fields from it; or (c) **upstream enhancement (recommended)** —
have `convertAccountInfo` expose the embedded balances additively on
`MirrorAccountInfo` (e.g. `tokenBalances?: TokenBalance[]` +
`balanceTimestamp?`), populated from the response `findByAccountId` already
fetched. No new request, no option flag — the mirror node embeds
`balance.tokens[]` unconditionally. This is tracked as **WS4** in the package's
`packages/mirror/COMPLETENESS.md`. Note the embedded list is the bounded account
**summary**; the full paginated relationship list still comes from `findTokens()`
→ `/accounts/{id}/tokens` (the explorer's `TokenRelationshipCache`).

**Bar for "exact explorer use without extra calls": WS2 (field parity) + WS4
(this) together.** Field parity alone closes what's-in-one-response; WS4 removes
the one remaining second round-trip for a single screen.

**Outcome: option (c) shipped** (hiero-hackers/hiero-enterprise-js#137, in
v0.2.0). `MirrorAccountInfo` now carries `balanceTimestamp` and
`tokenBalances`, populated from the response `findAccount` already fetched — no
extra request, no option flag. `packageToRaw.balanceToRaw` rebuilds the raw
nested `balance: { timestamp, balance, tokens }` from them, so
`AccountLocParser.ts:95` and `AccountTable.vue:38-44` are served from one call,
exactly as on axios. **There is no remaining call-count regression anywhere in
the migration.**

### 3.6 `network/registered-nodes` mock
`RegisteredNodeCache` ships a hardcoded `getMock()` fallback. Unrelated to the
package, but note it if that cache is replaced.

---

## 4. Suggested migration strategy (phased, low-risk)

The type-adapter (§3.5) is the **critical path**, not one task among many:
because the package returns a converted model (renamed, flattened, decoded,
`undefined`-not-`null`), every migrated component depends on the adapter
existing first. Sequence the work around that.

1. **Introduce the client, keep the cache.** Add one
   `MirrorNodeClient` + `createMirrorRepositories()` instance wired to the
   active network config. Do **not** touch `EntityCache`/`TableController`
   yet.
2. **Build the response type-adapter first (§3.5).** Per-entity `schemas ↔
   package types` mapping — this is the dominant line-count of the whole
   migration and gates every later step. Land it with unit tests that assert a
   raw wire fixture maps to the explorer's expected shape before migrating any
   consumer.
3. ~~**Build the `AxiosMonitor` bridge (§3.3)**~~ — **done**
   (`utils/mirror/MirrorMonitor.ts`). Every client must be built with the
   observer attached or its requests are invisible to the global spinner, which
   is why `mirrorRepositories()` is the only sanctioned way to get a client.
4. **Migrate leaf single-entity caches** — `TokenInfoCache`,
   `ContractByIdCache`, `ScheduleByIdCache`, `BlockBy*`, `TopicByIdCache`,
   `AccountBy*`. Both entity-specific caveats that used to live here are now
   closed upstream: alias lookup (§3.1) is `findAccount`, and the
   account-summary embedded-token question (§3.7) resolved as option (c), so
   there is no call-count decision left to make.
5. **Migrate list/table controllers.** The bidirectional-pagination gap (§3.2)
   is now closed upstream: `@hiero-hackers/enterprise-mirror` ships `KeysetPaginator`.
   Delegate each `TableController`'s `load(key, operator, order, limit)`
   primitive to a one-line `KeysetPaginator` `load` adapter and drop the
   bespoke cursor bookkeeping — no need to hand-roll `RangeFilter` operator
   flipping anymore.
6. **Migrate `contracts/call` / ERC read path** (§3.4) and downloaders
   (`RewardDownloader`, transaction downloaders → `collectAll`/`paginate`).
7. **Delete dead plumbing** once every consumer is migrated: the bespoke
   axios wiring and any now-unused query-string builders.

Verification at each phase: diff live responses for a fixed set of
mainnet/testnet ids against the current explorer (the type-adapter fixtures
from step 2 double as the diff oracle), and lean on the package's own OpenAPI
drift test as the coverage guarantee.

---

## 5. Bottom line

- **Functional parity: achieved.** No endpoint or parameter the explorer needs
  is missing from `@hiero-hackers/enterprise-mirror`.
- **Every architectural gap this audit identified is now closed** — §3.1 alias
  lookup (`findAccount`), §3.2 bidirectional pagination (`KeysetPaginator`),
  §3.3 the loading/error monitor (`MirrorClientObserver` + `MirrorMonitor.ts`),
  §3.7 the extra round-trip (embedded `tokenBalances`). What remains is §3.5,
  the response-type adapter — which was always the critical path.
- **The work is a plumbing swap**, now concentrated almost entirely in the
  response-type adapter (§3.5: the package's model is converted, not the raw
  wire shape) and the reactivity/caching glue around it.
- **Verified against v0.2.0 (2026-08-11).** Where this audit's claims and the
  package disagree, the package wins — re-check before relying on a §3 item.
- **Net wins** from migrating: proactive client-side rate limiting, typed
  errors, a single spec-verified query surface (replacing ~60 hand-rolled
  cache/URL builders), and headroom endpoints (outstanding airdrops, opcodes,
  network-wide log search, schedule listing, HIP-1313 fee estimation).
