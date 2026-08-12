// SPDX-License-Identifier: Apache-2.0

import {describe, expect, test} from "vitest"
import {accountToRaw} from "@/utils/mirror/packageToRaw"
import type {MirrorAccountInfo} from "@hiero-hackers/enterprise-mirror"

/**
 * The reverse-adapter's contract is narrow and load-bearing: for Phase 1 to be
 * verifiable, `accountToRaw` must be a *no-op at the component boundary* — the
 * raw object it produces has to be indistinguishable from what axios used to
 * hand the same components (MIGRATION-PLAN.md §2).
 *
 * These tests pin the parts of that contract where the two models genuinely
 * disagree, which is where a package upgrade will break it. They caught the
 * real thing once already: hiero-enterprise-js#136 changed every tinybar field
 * from `number` to a decimal `string`, and the adapter was passing them
 * straight through into `number`-typed raw fields.
 */

/** Minimal package model; individual tests override what they exercise. */
function packageAccount(
    overrides: Partial<MirrorAccountInfo> = {},
): MirrorAccountInfo {
    return {
        accountId: "0.0.2",
        balance: "0",
        deleted: false,
        ...overrides,
    }
}

describe("accountToRaw", () => {

    describe("tinybar quantities: package string → raw number", () => {

        test("balance is narrowed to a number", () => {
            const raw = accountToRaw(packageAccount({balance: "123456789"}))
            expect(raw.balance?.balance).toBe(123456789)
        })

        test("pending_reward is narrowed to a number", () => {
            const raw = accountToRaw(packageAccount({pendingReward: "4200"}))
            expect(raw.pending_reward).toBe(4200)
        })

        test("token balances are narrowed to numbers", () => {
            const raw = accountToRaw(packageAccount({
                tokenBalances: [{tokenId: "0.0.100", balance: "7", decimals: 2}],
            }))
            // `decimals` is deliberately dropped: the raw wire shape of
            // `balance.tokens[]` carries only the id and the amount.
            expect(raw.balance?.tokens).toStrictEqual([
                {token_id: "0.0.100", balance: 7},
            ])
        })

        test("an absent pending_reward stays undefined, not NaN", () => {
            // `Number(undefined)` is NaN, which would render as "NaN" rather
            // than being treated as absent — the failure mode a bare cast has.
            const raw = accountToRaw(packageAccount({pendingReward: undefined}))
            expect(raw.pending_reward).toBeUndefined()
        })
    })

    describe("`| undefined` fields are omitted, not set to undefined", () => {

        // These two are the only raw account fields typed `| undefined` rather
        // than `| null`, i.e. the mirror node omits the key entirely. Emitting
        // `key: undefined` is observably different — `in` returns true and
        // `toStrictEqual` against a wire fixture fails — and that is exactly
        // how it was caught, by `AccountLocParser.spec.ts`.

        test("absent fields leave no key behind", () => {
            const raw = accountToRaw(packageAccount())
            expect("delegation_address" in raw).toBe(false)
            expect("pending_reward" in raw).toBe(false)
        })

        test("present fields are carried through", () => {
            const raw = accountToRaw(packageAccount({
                delegationAddress: "0x",
                pendingReward: "17",
            }))
            expect(raw.delegation_address).toBe("0x")
            expect(raw.pending_reward).toBe(17)
        })
    })

    describe("balance is rebuilt from one response, not a second request", () => {

        test("timestamp and tokens come from the account model", () => {
            // Guards hiero-enterprise-js#137: these fields ride along on
            // `/accounts/{id}`, so `AccountLocParser` and `AccountTable` are
            // served without the extra round-trip described in migration.md §3.7.
            const raw = accountToRaw(packageAccount({
                balance: "500",
                balanceTimestamp: "1700000000.000000000",
                tokenBalances: [{tokenId: "0.0.100", balance: "7", decimals: 2}],
            }))
            expect(raw.balance).toStrictEqual({
                timestamp: "1700000000.000000000",
                balance: 500,
                tokens: [{token_id: "0.0.100", balance: 7}],
            })
        })

        test("no token balances yields an empty array, never undefined", () => {
            // `AccountTable.vue` iterates `balance.tokens` unguarded.
            const raw = accountToRaw(packageAccount({tokenBalances: undefined}))
            expect(raw.balance?.tokens).toStrictEqual([])
        })
    })

    describe("absent optionals become null, not undefined", () => {

        test("unset fields are null so `=== null` guards still fire", () => {
            // The explorer models absence as `T | null` and tests it with
            // `=== null`; the package omits the key (migration.md §3.5).
            const raw = accountToRaw(packageAccount())
            expect(raw.alias).toBeNull()
            expect(raw.evm_address).toBeNull()
            expect(raw.memo).toBeNull()
            expect(raw.staked_account_id).toBeNull()
            expect(raw.key).toBeNull()
        })
    })

    describe("key: MirrorKey → raw { _type, key }", () => {

        test("algorithm and material are unflattened back to the wire shape", () => {
            const raw = accountToRaw(packageAccount({
                key: {key: "abcd", type: "ED25519"},
            }))
            expect(raw.key).toStrictEqual({_type: "ED25519", key: "abcd"})
        })
    })

    test("account id is carried across", () => {
        expect(accountToRaw(packageAccount({accountId: "0.0.98"})).account)
            .toBe("0.0.98")
    })
})
