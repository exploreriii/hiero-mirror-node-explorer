# Explorer findings — this repo

Bugs and rough edges found in **this fork** while migrating the mirror-node data
layer to `@hiero-hackers/enterprise-mirror` (see
[`MIGRATION-PLAN.md`](./MIGRATION-PLAN.md)).

Kept separate from [`UPSTREAM-ISSUES.md`](./UPSTREAM-ISSUES.md), which is only
for defects in the *package*. Nothing here is filed anywhere yet — this is a
local record so findings are not lost between waves.

Status: 🔴 open · ✅ fixed in this branch

---

## 🔴 1. A wasted request to the accounts *list* endpoint on every contract call

`src/components/transaction/TransactionAnalyzer.ts:150`

```ts
const account = await AccountByAddressCache.instance.lookup(result?.from ?? '')
```

When `result` is null, or has no `from`, the empty-string fallback produces
`GET api/v1/accounts/` — **the accounts collection endpoint**, not a lookup. It
returns `{accounts: [...], links: {...}}`, a list of arbitrary accounts, which is
then handed to code expecting a single account (`account?.account ?? null`).

This is not hypothetical: `"api/v1/accounts/"` appears in **10** expected request
logs in `tests/unit/transaction/TransactionDetails.spec.ts`, so it fires on
ordinary contract-call and Ethereum-transaction rendering.

Two things wrong: a pointless network round-trip on a hot path, and a response
of the wrong shape being interpreted as an account.

**Suggested fix:** skip the lookup when there is no address.

```ts
const from = result?.from
const account = from ? await AccountByAddressCache.instance.lookup(from) : null
```

**Note for the migration:** this is exactly why the account caches use
`findAccount` rather than `findByEvmAddress` — the validating wrapper would
reject `''` and throw, turning a silent waste into a user-visible error. Fixing
this callsite is a prerequisite for ever tightening that (MIGRATION-PLAN §3,
per-cache checklist rule 0).

---

## 🔴 2. `TokensSection.spec.ts` has a parallelism-dependent assertion

`tests/unit/account/TokensSection.spec.ts:88`

An `afterAll` pins the exact request log accumulated across all five tests in
the file (53 entries). It **fails at default worker count and passes at
`--maxWorkers=3`** — verified on a clean checkout, before any migration change,
so it is not caused by this work.

Cross-test aggregate assertions like this are order- and interleaving-sensitive
by construction. The five tests themselves always pass.

**Suggested fix:** assert per-test, or assert set membership rather than an
exact ordered log.

---

## 🔴 3. Request-log assertions encode axios's synchronous dispatch

Widespread — `AccountDetails.spec.ts`, `AdminKeyDetails.spec.ts`,
`TransactionDetails.spec.ts`, and others.

Many tests assert `fetchGetURLs(mock)` equals an exact, ordered list, sometimes
*before any `await`* — which only worked because axios invokes its adapter
synchronously in the calling tick. That is an implementation detail of axios,
not a property of the code under test.

Any transport that queues (the package uses a `RequestGate`) breaks these
assertions without any behavioural change: entries shift position, or are absent
entirely from a pre-`await` assertion. **14 assertions** across three files
needed updating during Wave 0 alone, and every future wave will hit more.

**Suggested fix:** assert *membership* (`toContain`) or a sorted set, not an
ordered log, unless the ordering is genuinely the thing under test.

---

## ✅ 4. `AccountInfo` declared two fields required that the wire omits

`src/schemas/MirrorNodeSchemas.ts` — **fixed in this branch.**

`delegation_address` and `pending_reward` were typed `T | undefined` (a *required*
key whose value may be undefined) rather than optional (`?`). The mirror node
omits both keys entirely, which is why no fixture in `tests/unit/Mocks.ts` carries
them. The declared type therefore could not describe real payloads, and any code
constructing an `AccountInfo` was forced to invent a key the wire never sends.

Now `delegation_address?:` and `pending_reward?:`. Reads are unaffected — the
type is `T | undefined` either way.

---

## 🔴 5. Environment traps that make the suite fail for unrelated reasons

Not bugs in the product, but each one costs an afternoon.

- **No `.nvmrc`.** Vite 8 requires `^20.19.0 || >=22.12.0`. On Node 22.11 the
  entire suite dies with `ERR_REQUIRE_ESM` before a single test runs, which
  reads as a code failure. A one-line `.nvmrc` would prevent it.
- **`vue-tsc` OOMs at the default heap** on this codebase and needs
  `--max-old-space-size=4096`. Worth encoding in the `type-check` script.
- **Do not raise the heap for vitest.** `vitest.config.ts` uses `pool: "forks"`,
  so `NODE_OPTIONS` is inherited by every worker; on a small machine that is
  enough to exhaust RAM and swap the box to death. Vitest needs <1 GB total.

See MIGRATION-PLAN.md §6 for the commands that work.
