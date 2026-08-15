// SPDX-License-Identifier: Apache-2.0


//
// Tools
//

import MockAdapter from "axios-mock-adapter";
import {flushPromises} from "@vue/test-utils";
import {expect} from "vitest";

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

/**
 * Assert the request log contains exactly `expected` — as a multiset, ignoring
 * order.
 *
 * Exact-sequence assertions (`fetchGetURLs(mock)).toStrictEqual([...])`) pin
 * the *interleaving* of requests, which was never a real guarantee: it encoded
 * axios's synchronous adapter dispatch. `@hiero-hackers/enterprise-mirror`
 * queues through a rate gate, so a migrated lookup settles a tick later and
 * its request slides one position in the log — same requests, same data,
 * different interleaving. Every cache migrated shifted 12–19 such assertions
 * (see MIGRATION-PLAN.md §6).
 *
 * What this KEEPS is the guarantee that has actually caught bugs: these exact
 * requests, none missing, none extra, duplicates counted. A lookup that fails
 * outright (as `timestamp: {eq: ...}` did — a missing request and everything
 * downstream of it) still fails here; only the ordering stops being pinned.
 *
 * Use at sites where migration churns the order. Sites asserting a genuinely
 * ordered protocol (if any exist) should keep `toStrictEqual`.
 */
export function expectSameRequests(mock: MockAdapter, expected: string[]): void {
    const actual = [...fetchGetURLs(mock)].sort()
    expect(actual).toStrictEqual([...expected].sort())
}

/**
 * The shared page header (`HomeHeader` → `MarketDashboard` →
 * `NetworkMetricsLoader`) issues a 4-request metric chain (exchangerate ×2,
 * supply ×2 — sequential awaits) on every page mount. Page tests snapshot that
 * chain mid-flight, so how much of it lands in the request log is a scheduling
 * accident — the axios-era expected lists captured 3 exchangerates and 1
 * supply, not any complete multiple, and the count shifts whenever the data
 * layer's timing changes.
 *
 * A page test asserting another component's in-flight chain was never a real
 * guarantee. This variant asserts the page's own requests as a multiset and
 * ignores the metric endpoints entirely; the metrics chain is covered by its
 * own component tests.
 */
export function expectSamePageRequests(
    mock: MockAdapter,
    expected: string[],
): void {
    const isMetric = (u: string) =>
        u.includes("api/v1/network/exchangerate") || u.includes("api/v1/network/supply")
    const actual = fetchGetURLs(mock).filter((u) => !isMetric(u)).sort()
    expect(actual).toStrictEqual(expected.filter((u) => !isMetric(u)).sort())
}
