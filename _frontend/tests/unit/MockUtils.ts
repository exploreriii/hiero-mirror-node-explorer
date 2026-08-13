// SPDX-License-Identifier: Apache-2.0


//
// Tools
//

import MockAdapter from "axios-mock-adapter";
import {flushPromises} from "@vue/test-utils";

export function cloneMock(mock: object): any {
    return JSON.parse(JSON.stringify(mock))
}

/**
 * Flush until the request pipeline is quiescent.
 *
 * A single `flushPromises()` snapshots whatever happened to land in the first
 * macrotask turn. That was deterministic when axios dispatched synchronously;
 * with `@hiero-hackers/enterprise-mirror` in the data layer a request can start
 * one turn later (rate-gate queueing), and chained loads (contract → account,
 * or NetworkMetricsLoader's four sequential fetches) span several turns. A
 * mid-flight snapshot is then scheduling-dependent — the same test can see a
 * different slice run to run. Draining a fixed number of turns makes the
 * request log a *complete* set, which is stable and more meaningful to assert.
 */
export async function drainRequests(): Promise<void> {
    for (let i = 0; i < 6; i++) {
        await flushPromises()
    }
}

export function fetchGetURLs(mock: MockAdapter): string[] {
    const result: string[] = []
    for (const e of mock.history.get) {
        if (e.url) {
            result.push(e.url)
        }
    }
    return result
}
