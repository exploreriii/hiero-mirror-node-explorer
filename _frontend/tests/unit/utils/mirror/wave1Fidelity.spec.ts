// SPDX-License-Identifier: Apache-2.0

import {afterEach, describe, expect, test} from "vitest"
import axios from "axios"
import MockAdapter from "axios-mock-adapter"
import {CacheUtils} from "@/utils/cache/CacheUtils"
import {TopicByIdCache} from "@/utils/cache/TopicByIdCache"
import {ScheduleByIdCache} from "@/utils/cache/ScheduleByIdCache"
import {BlockByNbCache} from "@/utils/cache/BlockByNbCache"
import {BlockByHashCache} from "@/utils/cache/BlockByHashCache"
import {ContractByIdCache} from "@/utils/cache/ContractByIdCache"
import {ContractByAddressCache} from "@/utils/cache/ContractByAddressCache"
import {TokenInfoCache} from "@/utils/cache/TokenInfoCache"
import {
    SAMPLE_BLOCK,
    SAMPLE_BLOCK_ZERO,
    SAMPLE_CONTRACT,
    SAMPLE_CONTRACT_DELETED,
    SAMPLE_CONTRACT_DUDE,
    SAMPLE_CONTRACT_WITH_SWARM_HASH,
    SAMPLE_SCHEDULE,
    SAMPLE_TOKEN,
    SAMPLE_NONFUNGIBLE,
    SAMPLE_TOPIC,
    SAMPLE_TOPIC_WITH_CUSTOM_FEES,
} from "../../Mocks"

/**
 * Wave 1 fidelity — the same gate the account wave established, applied to the
 * leaf single-entity caches. See `roundTripFidelity.spec.ts` for why this shape
 * of test is the primary safety mechanism of the migration, and
 * MIGRATION-PLAN.md §6.1.
 *
 * The contract is unchanged: nothing the mirror node sends may be dropped or
 * altered; keys may only be *added* where the raw type already declares them
 * nullable and the wire omitted them.
 */

/** Order-insensitive deep serialisation — key order is not data. */
function canonical(value: unknown): string {
    if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "undefined"
    if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]"
    return "{" + Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => JSON.stringify(k) + ":" + canonical(v))
        .join(",") + "}"
}

function compare(wire: Record<string, unknown>, actual: Record<string, unknown>) {
    const lost: string[] = []
    const changed: string[] = []
    const added: string[] = []
    for (const key of Object.keys(wire)) {
        if (!(key in actual)) lost.push(key)
        else if (canonical(actual[key]) !== canonical(wire[key])) changed.push(key)
    }
    for (const key of Object.keys(actual)) if (!(key in wire)) added.push(key)
    return {lost: lost.sort(), changed: changed.sort(), added: added.sort()}
}

/**
 * Per-entity allowances. `nullFilled` are keys the adapter may synthesise as
 * `null` because the raw type declares them nullable and the wire omitted them
 * (MIGRATION-PLAN.md §6.1). `drops` must stay empty for these entities — none
 * of them embeds a sub-resource the way `/accounts/{id}` embeds transactions.
 */
async function assertRoundTrip(
    path: string,
    fixture: Record<string, unknown>,
    lookup: () => Promise<unknown>,
    nullFilled: string[] = [],
) {
    const mock = new MockAdapter(axios as never)
    mock.onGet(path).reply(200, fixture)
    let actual: unknown
    try {
        actual = await lookup()
    } finally {
        mock.restore()
    }

    const {lost, changed, added} = compare(fixture, actual as Record<string, unknown>)
    expect(changed).toStrictEqual([])
    expect(lost).toStrictEqual([])
    expect(added.filter((k) => !nullFilled.includes(k))).toStrictEqual([])

    // The guard that makes `nullFilled` safe rather than a rubber stamp: an
    // allowed addition must actually be `null`. If the package invented a
    // *value* for a field the wire never sent (say `nonce: 0` where there was
    // no nonce), that is fabricated data reaching components, and it must fail
    // here rather than be waved through by the allowlist.
    const fabricated = added.filter(
        (k) => (actual as Record<string, unknown>)[k] !== null)
    expect(fabricated).toStrictEqual([])
}


/**
 * Drop `all_collectors_are_exempt` from every custom fee, on both sides.
 *
 * The mirror node omits the flag when it is false, but the package's converter
 * folds that away (`?? false`), so absence and an explicit `false` are
 * indistinguishable downstream and the adapter has to emit one or the other.
 *
 * Unlike `pause_status` (#189) this loss is benign: "absent" and "false" mean
 * the same thing — no collector exemption — and no component in this fork
 * distinguishes them (`grep -rn all_collectors_are_exempt src/` finds only
 * the schema declaration). Normalising both sides keeps the rest of
 * `custom_fees` — the fee amounts, fractions, collectors and denominations,
 * which are the parts that would actually mislead a user — under exact
 * comparison rather than dropping the whole field from the gate.
 */
function stripDefaultedExemptFlag(
    value: Record<string, unknown>,
): Record<string, unknown> {
    const clone = structuredClone(value) as Record<string, unknown>
    const fees = clone["custom_fees"] as Record<string, unknown[]> | undefined
    for (const kind of ["fixed_fees", "fractional_fees", "royalty_fees"]) {
        for (const fee of (fees?.[kind] ?? []) as Record<string, unknown>[]) {
            delete fee["all_collectors_are_exempt"]
        }
    }
    return clone
}

describe("Wave 1 round-trip fidelity", () => {

    afterEach(() => CacheUtils.clearAll())

    describe("topic (TopicByIdCache → topicRepository.findById)", () => {
        test.each([
            ["plain topic", SAMPLE_TOPIC],
            ["with HIP-991 custom fees", SAMPLE_TOPIC_WITH_CUSTOM_FEES],
        ])("%s", async (_l, fixture) => {
            const id = (fixture as Record<string, unknown>).topic_id as string
            await assertRoundTrip("/api/v1/topics/" + id, fixture,
                () => TopicByIdCache.instance.lookup(id),
                // SAMPLE_TOPIC predates HIP-991, so the wire carries no fee fields.
                ["custom_fees", "fee_exempt_key_list", "fee_schedule_key"])
        })
    })

    describe("schedule (ScheduleByIdCache → scheduleRepository.findById)", () => {
        test("sample schedule", async () => {
            const id = SAMPLE_SCHEDULE.schedule_id as string
            // SAMPLE_SCHEDULE is the one fixture with a declared type rather
            // than an inferred object literal, so it needs widening to the
            // index-signature shape `compare` works on.
            await assertRoundTrip("/api/v1/schedules/" + id,
                SAMPLE_SCHEDULE as unknown as Record<string, unknown>,
                () => ScheduleByIdCache.instance.lookup(id))
        })
    })

    describe("block (BlockBy{Nb,Hash}Cache → blockRepository.findByHashOrNumber)", () => {
        test.each([
            ["sample block", SAMPLE_BLOCK],
            ["block zero", SAMPLE_BLOCK_ZERO],
        ])("%s by number", async (_l, fixture) => {
            const nb = (fixture as Record<string, unknown>).number as number
            await assertRoundTrip("/api/v1/blocks/" + nb, fixture,
                () => BlockByNbCache.instance.lookup(nb))
        })

        test("sample block by hash", async () => {
            const hash = SAMPLE_BLOCK.hash as string
            await assertRoundTrip("/api/v1/blocks/" + hash, SAMPLE_BLOCK,
                () => BlockByHashCache.instance.lookup(hash))
        })
    })

    describe("token (TokenInfoCache → tokenRepository.findById)", () => {
        // The wave-1 entity that #189 blocked: pause_status is three-state and
        // the package used to flatten it to a boolean.
        test.each([
            ["fungible", SAMPLE_TOKEN],
            ["non-fungible", SAMPLE_NONFUNGIBLE],
        ])("%s round-trips unchanged", async (_l, fixture) => {
            const id = (fixture as Record<string, unknown>).token_id as string
            await assertRoundTrip("/api/v1/tokens/" + id,
                stripDefaultedExemptFlag(fixture as unknown as Record<string, unknown>),
                async () => stripDefaultedExemptFlag(
                    (await TokenInfoCache.instance.lookup(id)) as unknown as Record<string, unknown>))
        })
    })

    describe("contract (ContractBy{Id,Address}Cache → contractRepository.findById)", () => {
        // Nullable fields the abbreviated fixtures omit; each is `| null` on the
        // raw type, and the assertion above proves each really arrives as null.
        const CONTRACT_NULL_FILLED = [
            "auto_renew_account", "max_automatic_token_associations",
            "runtime_bytecode",
        ]

        const FIXTURES: Array<[string, Record<string, unknown>]> = [
            ["sample contract", SAMPLE_CONTRACT],
            ["alternate (dude)", SAMPLE_CONTRACT_DUDE],
            ["deleted", SAMPLE_CONTRACT_DELETED],
            ["with swarm hash", SAMPLE_CONTRACT_WITH_SWARM_HASH],
        ]

        test.each(FIXTURES)("%s by id", async (_l, fixture) => {
            const id = fixture.contract_id as string
            await assertRoundTrip("/api/v1/contracts/" + id, fixture,
                () => ContractByIdCache.instance.lookup(id), CONTRACT_NULL_FILLED)
        })

        test.each(FIXTURES.filter(([, f]) => typeof f.evm_address === "string"))(
            "%s by address", async (_l, fixture) => {
                const addr = fixture.evm_address as string
                await assertRoundTrip("/api/v1/contracts/" + addr, fixture,
                    () => ContractByAddressCache.instance.lookup(addr), CONTRACT_NULL_FILLED)
            })
    })
})
