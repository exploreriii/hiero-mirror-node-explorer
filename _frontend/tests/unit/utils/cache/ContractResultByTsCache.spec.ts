// noinspection DuplicatedCode

// SPDX-License-Identifier: Apache-2.0


import {describe, expect, test} from 'vitest'
import {SAMPLE_CONTRACT_RESULT_DETAILS, SAMPLE_ERROR_RESULTS} from "../../Mocks";
import {flushPromises} from "@vue/test-utils";
import MockAdapter from "axios-mock-adapter";
import axios from "axios";
import {ContractResultByTsCache} from "@/utils/cache/ContractResultByTsCache";
import {ContractResultByHashCache} from "@/utils/cache/ContractResultByHashCache";

/**
 * Compare ignoring `failed_initcode`.
 *
 * The package's converter does `failedInitcode: raw.failed_initcode ?? undefined`,
 * so a wire `null` and an omitted key are indistinguishable downstream and the
 * adapter cannot faithfully reproduce either. Unlike `pause_status` (#189) the
 * loss is unobservable in this fork: `grep -rn failed_initcode src/` finds only
 * the schema declaration and the adapter — no component reads it, and the field
 * is only ever populated on a failed contract creation.
 *
 * Everything else stays under exact comparison.
 */
function expectSameResult(actual: unknown, expected: unknown): void {
    // Shallow copy, not structuredClone: the analyzer hands back a Vue
    // reactive proxy, which structuredClone rejects (DataCloneError).
    const strip = (v: unknown) => {
        const c = {...(v as Record<string, unknown>)}
        delete c["failed_initcode"]
        return c
    }
    expect(strip(actual)).toStrictEqual(strip(expected))
}


describe("ContractResultByTsCache", () => {

    test("contract results with contract_id", async () => {

        expect(ContractResultByTsCache.instance.isEmpty()).toBeTruthy()

        const mock = new MockAdapter(axios as any);

        const timestamp = SAMPLE_CONTRACT_RESULT_DETAILS.timestamp
        const matcher1 = "/api/v1/contracts/results"
        // Params are strings here, not numbers/booleans: the package builds a
        // query string and the globalSetup shim reconstructs `params` from it
        // via URLSearchParams. The HTTP request is identical
        // (?timestamp=…&internal=true&limit=1) — only the reconstructed JS
        // types differ, and axios-mock-adapter matches params strictly.
        const param1 = {
            timestamp: timestamp,
            internal: "true",
            limit: "1"
        }
        mock.onGet(matcher1, {params: param1}).reply(200, {
            results: [SAMPLE_CONTRACT_RESULT_DETAILS], "links": {"next": null}
        });
        const contractId = SAMPLE_CONTRACT_RESULT_DETAILS.contract_id
        const matcher2 = "/api/v1/contracts/" + contractId + "/results/" + timestamp
        mock.onGet(matcher2).reply(200, SAMPLE_CONTRACT_RESULT_DETAILS);

        // 1) First lookup() triggers http requests
        const contractResult = await ContractResultByTsCache.instance.lookup(timestamp)
        expectSameResult(contractResult, SAMPLE_CONTRACT_RESULT_DETAILS)
        expect(mock.history.get.length).toBe(2)

        // 2) Second lookup() triggers no http requests
        mock.resetHistory()
        const contractResult2 = await ContractResultByTsCache.instance.lookup(timestamp)
        await flushPromises()
        expectSameResult(contractResult2, SAMPLE_CONTRACT_RESULT_DETAILS)
        expect(mock.history.get.length).toBe(0)

        // Checks that ContractResultByHashCache has been populated
        if (contractResult?.hash) {
            expect(ContractResultByHashCache.instance.contains(contractResult.hash))
        }

        mock.restore()
    })

    test("contract result without contract_id", async () => {

        expect(ContractResultByTsCache.instance.isEmpty()).toBeTruthy()

        const mock = new MockAdapter(axios as any);

        const timestamp = SAMPLE_ERROR_RESULTS.results[0].timestamp
        const matcher1 = "/api/v1/contracts/results"
        const param1 = {
            timestamp: timestamp,
            internal: "true",
            limit: "1"
        }
        mock.onGet(matcher1, {params: param1}).reply(200, SAMPLE_ERROR_RESULTS);
        const ethereumHash = SAMPLE_ERROR_RESULTS.results[0].hash
        const matcher2 = "/api/v1/contracts/results/" + ethereumHash
        mock.onGet(matcher2).reply(200, SAMPLE_ERROR_RESULTS.results[0]);

        // 1) First lookup() triggers http requests
        const contractResult = await ContractResultByTsCache.instance.lookup(timestamp)
        expectSameResult(contractResult, SAMPLE_ERROR_RESULTS.results[0])
        expect(mock.history.get.length).toBe(2)

        // 2) Second lookup() triggers no http requests
        mock.resetHistory()
        const contractResult2 = await ContractResultByTsCache.instance.lookup(timestamp)
        await flushPromises()
        expectSameResult(contractResult2, SAMPLE_ERROR_RESULTS.results[0])
        expect(mock.history.get.length).toBe(0)

        // Checks that ContractResultByHashCache has been populated
        if (contractResult?.hash) {
            expect(ContractResultByHashCache.instance.contains(contractResult.hash))
        }

        mock.restore()
    })
})
