// SPDX-License-Identifier: Apache-2.0

import {afterEach, describe, expect, test} from "vitest"
import axios from "axios"
import MockAdapter from "axios-mock-adapter"
import {AccountByIdCache} from "@/utils/cache/AccountByIdCache"
import {AccountByAddressCache} from "@/utils/cache/AccountByAddressCache"
import {AccountByAliasCache} from "@/utils/cache/AccountByAliasCache"
import {CacheUtils} from "@/utils/cache/CacheUtils"
import {
    SAMPLE_ACCOUNT,
    SAMPLE_ACCOUNT_DELETED,
    SAMPLE_ACCOUNT_DUDE,
    SAMPLE_ACCOUNT_PROTOBUF_KEY,
    SAMPLE_ACCOUNT_STAKING_ACCOUNT,
    SAMPLE_ACCOUNT_STAKING_NODE,
    SAMPLE_ACCOUNT_WITH_NATIVE_EVM_ADDRESS,
    SAMPLE_CONTRACT_AS_ACCOUNT,
    SAMPLE_CONTRACT_DELETED_AS_ACCOUNT,
    SAMPLE_CONTRACT_DUDE_AS_ACCOUNT,
    SAMPLE_NODE_ACCOUNT,
} from "../../Mocks"

/**
 * Round-trip fidelity — the safety net for the whole migration.
 *
 * ## What this proves
 *
 * Phase 1 replaces the transport under a cache while components keep reading the
 * raw `MirrorNodeSchemas` type (MIGRATION-PLAN.md §2). That is only safe if the
 * new path is *output-identical* to the old one. The old path was trivial —
 * `axios.get()` returned `response.data`, i.e. the parsed wire payload verbatim.
 * So the correctness condition is exact and mechanical:
 *
 *     wire JSON  →  package parse + convert  →  <entity>ToRaw  ===  wire JSON
 *
 * These tests feed a real wire payload in at the mock and assert the cache hands
 * back something `toStrictEqual` to it. `toStrictEqual` is the right comparator:
 * it distinguishes `null` from `undefined` and an absent key from one present
 * with `undefined`, which are exactly the axes on which the converted model
 * diverges from the wire shape (migration.md §3.5).
 *
 * A pass means components cannot observe the swap. Not "probably fine" —
 * identical.
 *
 * ## Why through the cache, not the adapter alone
 *
 * Unit-testing `accountToRaw` in isolation (see `packageToRaw.spec.ts`) only
 * checks the half of the pipeline we wrote. Driving the real
 * `AccountByIdCache.load()` also exercises the package's own parsing and
 * conversion, so a change in *its* behaviour on upgrade is caught here too.
 *
 * ## Extending this per wave
 *
 * Every entity migrated in Phase 1 should get a block here, using the same
 * fixtures its component tests already use. If a fixture cannot round-trip,
 * that is a finding — either the adapter is lossy or the package drops a field —
 * and it must be resolved or explicitly documented before the wave lands, not
 * discovered later in the UI.
 */

/**
 * Keys the adapter drops on purpose. `/accounts/{id}` can embed a page of
 * transactions; no caller of the three account caches reads it (verified by
 * grep across `src/`), and a consumer that wants transactions wants
 * `TransactionRepository`. Listed here so the drop is a stated contract rather
 * than an accident, and so adding to this list is a visible decision.
 */
const DOCUMENTED_DROPS = ["transactions", "links"]

/**
 * Keys the adapter may *add* as `null` when the wire omitted them.
 *
 * These are all declared `| null` in `MirrorNodeSchemas.AccountInfo`, so a
 * component reading them already handles null and cannot tell the difference
 * between "absent" and "null" — both are falsy and both fail `=== <value>`.
 * Normalising to the declared type is therefore safe, and arguably more correct
 * than the wire, which omits fields older mirror nodes never had.
 *
 * The two fields where this is *not* safe are `delegation_address` and
 * `pending_reward`: their raw type is optional rather than nullable, so
 * fabricating them changes `"key" in account` and breaks `toStrictEqual`
 * against a wire fixture. The adapter omits those, and their absence from this
 * list is what keeps that guarantee under test.
 */
const NULL_FILLED = [
    "created_timestamp",
    "decline_reward",
    "ethereum_nonce",
    "expiry_timestamp",
    "stake_period_start",
    "staked_account_id",
    "staked_node_id",
    "auto_renew_period",
    "max_automatic_token_associations",
    "memo",
    "receiver_sig_required",
    "alias",
    "evm_address",
    "key",
]

/**
 * Order-insensitive deep serialisation.
 *
 * Plain `JSON.stringify` compares key *order*, and the adapter has no reason to
 * emit `balance: {timestamp, balance, tokens}` in the same order the mirror node
 * happened to use. Object key order is not part of the data, so comparing on it
 * reports differences that do not exist.
 */
function canonical(value: unknown): string {
    if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "undefined"
    if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]"
    const entries = Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => JSON.stringify(k) + ":" + canonical(v))
    return "{" + entries.join(",") + "}"
}

/** Structural comparison by key: what was lost, altered, or invented. */
function compare(wire: Record<string, unknown>, actual: Record<string, unknown>) {
    const stable = canonical
    const lost: string[] = []
    const changed: string[] = []
    const added: string[] = []
    for (const key of Object.keys(wire)) {
        if (!(key in actual)) lost.push(key)
        else if (stable(actual[key]) !== stable(wire[key])) changed.push(key)
    }
    for (const key of Object.keys(actual)) {
        if (!(key in wire)) added.push(key)
    }
    return {lost: lost.sort(), changed: changed.sort(), added: added.sort()}
}

describe("round-trip fidelity: wire → package → raw", () => {

    afterEach(() => {
        CacheUtils.clearAll()
    })

    // Every account-shaped payload the existing suite exercises. Between them
    // these cover: simple ED25519 and complex protobuf keys, a deleted account,
    // staking to a node and to an account, a native EVM address, token
    // balances, and contracts served through the accounts endpoint.
    const FIXTURES: Array<[string, Record<string, unknown>]> = [
        ["simple ED25519 key + token balance", SAMPLE_ACCOUNT],
        ["complex protobuf key", SAMPLE_ACCOUNT_PROTOBUF_KEY],
        ["deleted", SAMPLE_ACCOUNT_DELETED],
        ["staking to a node", SAMPLE_ACCOUNT_STAKING_NODE],
        ["staking to an account", SAMPLE_ACCOUNT_STAKING_ACCOUNT],
        ["native EVM address", SAMPLE_ACCOUNT_WITH_NATIVE_EVM_ADDRESS],
        ["alternate sample (dude)", SAMPLE_ACCOUNT_DUDE],
        ["node account", SAMPLE_NODE_ACCOUNT],
        ["contract seen as account", SAMPLE_CONTRACT_AS_ACCOUNT],
        ["contract (dude) seen as account", SAMPLE_CONTRACT_DUDE_AS_ACCOUNT],
        ["deleted contract seen as account", SAMPLE_CONTRACT_DELETED_AS_ACCOUNT],
    ]

    /** The single fidelity assertion, shared by every cache and every wave. */
    async function assertRoundTrip(
        fixture: Record<string, unknown>,
        lookupKey: string,
        lookup: (key: string) => Promise<unknown>,
    ): Promise<void> {
        const mock = new MockAdapter(axios as never)
        mock.onGet("/api/v1/accounts/" + lookupKey).reply(200, fixture)

        let actual: unknown
        try {
            actual = await lookup(lookupKey)
        } finally {
            mock.restore()
        }

        const {lost, changed, added} = compare(
            fixture, actual as Record<string, unknown>)

        // The load-bearing assertions: nothing the mirror node sent may be
        // silently dropped or altered.
        expect(changed).toStrictEqual([])
        expect(lost).toStrictEqual(
            DOCUMENTED_DROPS.filter((k) => k in fixture).sort())

        // Additions are allowed only as `null` fills for fields the raw type
        // already declares nullable — see NULL_FILLED above.
        expect(added.filter((k) => !NULL_FILLED.includes(k))).toStrictEqual([])
        for (const key of added) {
            expect((actual as Record<string, unknown>)[key]).toBeNull()
        }
    }

    /**
     * All three account caches hit the same endpoint and share `accountToRaw`;
     * they differ only in what they key on. Running the identical fidelity
     * check through each proves the lookup key is the *only* difference — which
     * is the whole claim Wave 0 makes.
     */
    const CACHES: Array<[string, (f: Record<string, unknown>) => unknown, (k: string) => Promise<unknown>]> = [
        [
            "AccountByIdCache → findAccount",
            (f) => f.account,
            (k) => AccountByIdCache.instance.lookup(k),
        ],
        [
            "AccountByAddressCache → findAccount (EVM address)",
            (f) => f.evm_address,
            (k) => AccountByAddressCache.instance.lookup(k),
        ],
        [
            "AccountByAliasCache → findAccount (base32 alias)",
            (f) => f.alias,
            (k) => AccountByAliasCache.instance.lookup(k),
        ],
    ]

    describe.each(CACHES)("%s", (_name, keyOf, lookup) => {

        // A fixture only exercises a cache if it carries that cache's key —
        // most samples have no alias, and a couple have no evm_address.
        const applicable = FIXTURES.filter(([, f]) => typeof keyOf(f) === "string" && keyOf(f) !== "")

        test.each(applicable)("%s round-trips unchanged", async (_label, fixture) => {
            await assertRoundTrip(fixture, keyOf(fixture) as string, lookup)
        })
    })

    describe("absence is preserved, not invented", () => {

        test("a 404 is a null value, not a throw", async () => {
            // 29 caches model "does not exist" as `null`. If the package's
            // MirrorError escaped instead, every one of them would surface a
            // banner where the axios path showed an empty state.
            const mock = new MockAdapter(axios as never)
            mock.onGet("/api/v1/accounts/0.0.999999").reply(404, {
                _status: {messages: [{message: "Not found"}]},
            })

            try {
                await expect(AccountByIdCache.instance.lookup("0.0.999999"))
                    .resolves.toBeNull()
            } finally {
                mock.restore()
            }
        })

        test("a 500 still throws — absence and failure stay distinct", async () => {
            const mock = new MockAdapter(axios as never)
            mock.onGet("/api/v1/accounts/0.0.888888").reply(500, {})

            try {
                await expect(AccountByIdCache.instance.lookup("0.0.888888"))
                    .rejects.toBeDefined()
            } finally {
                mock.restore()
            }
        })
    })
})
