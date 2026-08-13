// SPDX-License-Identifier: Apache-2.0

import {afterEach, describe, expect, test} from "vitest"
import axios from "axios"
import MockAdapter from "axios-mock-adapter"
import {CacheUtils} from "@/utils/cache/CacheUtils"
import {BlockTableController} from "@/components/block/BlockTableController"
import {KeyOperator, SortOrder} from "@/utils/table/TableController"
import router from "@/utils/RouteManager.ts"
import {SAMPLE_BLOCKSRESPONSE} from "../../Mocks"

/**
 * Wave 2 fidelity — the same gate as the caches (MIGRATION-PLAN.md §6.1),
 * applied to table controllers.
 *
 * A controller's `load()` returns *rows*, so the contract is per-row: every row
 * the mirror node sent must come back identical, in the same order. Order
 * matters here in a way it did not for a single entity — `RowBuffer` builds its
 * cursor from the first and last rows, so a reordering would corrupt paging.
 */

function canonical(value: unknown): string {
    if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "undefined"
    if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]"
    return "{" + Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => JSON.stringify(k) + ":" + canonical(v))
        .join(",") + "}"
}

describe("Wave 2 round-trip fidelity: table controllers", () => {

    afterEach(() => CacheUtils.clearAll())

    describe("BlockTableController → blockRepository.list", () => {

        async function loadWith(
            key: number | null, operator: KeyOperator, order: SortOrder,
        ) {
            const mock = new MockAdapter(axios as never)
            mock.onGet("/api/v1/blocks").reply(200, SAMPLE_BLOCKSRESPONSE)
            try {
                const c = new BlockTableController(router, 10)
                return {rows: await c.load(key, operator, order, 10), mock}
            } finally {
                mock.restore()
            }
        }

        test("rows round-trip unchanged and in wire order", async () => {
            const {rows} = await loadWith(null, KeyOperator.lt, SortOrder.DESC)
            expect(canonical(rows)).toBe(canonical(SAMPLE_BLOCKSRESPONSE.blocks))
        })

        test("the keyset cursor becomes a RangeFilter, not a string prefix", async () => {
            // The axios code built `block.number=lt:5` by concatenation; the
            // package takes `{blockNumber: {lt: 5}}` and serialises it. Both
            // must produce the same query the mirror node sees.
            const mock = new MockAdapter(axios as never)
            mock.onGet("/api/v1/blocks").reply(200, SAMPLE_BLOCKSRESPONSE)
            try {
                const c = new BlockTableController(router, 10)
                await c.load(5, KeyOperator.lt, SortOrder.DESC, 10)
                const params = mock.history.get[0].params
                // All values are strings: the shim recovers params from the
                // URL the package built, and a query string carries no types —
                // exactly what the mirror node itself receives.
                expect(params["block.number"]).toBe("lt:5")
                expect(params.order).toBe("desc")
                expect(params.limit).toBe("10")
            } finally {
                mock.restore()
            }
        })

        test("a null key omits the cursor parameter, as on the first page", async () => {
            const mock = new MockAdapter(axios as never)
            mock.onGet("/api/v1/blocks").reply(200, SAMPLE_BLOCKSRESPONSE)
            try {
                const c = new BlockTableController(router, 10)
                await c.load(null, KeyOperator.lt, SortOrder.DESC, 10)
                expect(mock.history.get[0].params["block.number"]).toBeUndefined()
            } finally {
                mock.restore()
            }
        })

        test("ascending order is passed through", async () => {
            const mock = new MockAdapter(axios as never)
            mock.onGet("/api/v1/blocks").reply(200, SAMPLE_BLOCKSRESPONSE)
            try {
                const c = new BlockTableController(router, 10)
                await c.load(1, KeyOperator.gte, SortOrder.ASC, 25)
                const params = mock.history.get[0].params
                expect(params.order).toBe("asc")
                expect(params["block.number"]).toBe("gte:1")
            } finally {
                mock.restore()
            }
        })
    })
})
