// SPDX-License-Identifier: Apache-2.0

import {beforeEach, describe, expect, test} from "vitest"
import {mirrorMonitorObserver} from "@/utils/mirror/MirrorMonitor"
import {AxiosMonitor} from "@/utils/AxiosMonitor"
import {MirrorErrorCodes} from "@hiero-hackers/enterprise-mirror"

/**
 * The bridge that keeps the global spinner and error banner working for calls
 * that no longer go through axios (migration.md §3.3).
 *
 * The failure this guards against is silent and user-visible: an unbalanced
 * start/end pair leaves `loading` stuck true forever, and a request that never
 * reports leaves the UI claiming everything is fine while a page sits empty.
 */

const monitor = AxiosMonitor.instance

function end(overrides: Partial<Parameters<
    NonNullable<typeof mirrorMonitorObserver.onRequestEnd>
>[0]> = {}) {
    mirrorMonitorObserver.onRequestEnd!({
        path: "/api/v1/accounts/0.0.2",
        durationMs: 1,
        attempts: 1,
        ...overrides,
    })
}

describe("mirrorMonitorObserver", () => {

    beforeEach(() => {
        // `AxiosMonitor.instance` is a process-wide singleton, so each test has
        // to start from a known state or it inherits the previous one's counters.
        //
        // Drain anything still counted as in-flight, then force a full reset:
        // `clearErrorResponses` only zeroes `successfulRequestCount` when there
        // is at least one error recorded, so seed one first. That counter
        // decides between "server is busy" and "internet is down" for a request
        // that got no response, which one test below asserts on directly.
        while (monitor.loading.value) {
            end()
        }
        mirrorMonitorObserver.onRequestStart!({path: "/reset"})
        end({path: "/reset", status: 500, errorCode: MirrorErrorCodes.MirrorNodeHttpError})
        monitor.clearErrorResponses()
    })

    describe("loading", () => {

        test("a request in flight raises `loading`, settling lowers it", () => {
            expect(monitor.loading.value).toBe(false)
            mirrorMonitorObserver.onRequestStart!({path: "/api/v1/accounts/0.0.2"})
            expect(monitor.loading.value).toBe(true)
            end()
            expect(monitor.loading.value).toBe(false)
        })

        test("`loading` stays true until the last of several requests settles", () => {
            mirrorMonitorObserver.onRequestStart!({path: "/a"})
            mirrorMonitorObserver.onRequestStart!({path: "/b"})
            end({path: "/a"})
            expect(monitor.loading.value).toBe(true)
            end({path: "/b"})
            expect(monitor.loading.value).toBe(false)
        })
    })

    describe("errors", () => {

        test("a transport failure raises the error banner", () => {
            mirrorMonitorObserver.onRequestStart!({path: "/api/v1/accounts/0.0.2"})
            end({status: 500, errorCode: MirrorErrorCodes.MirrorNodeHttpError})
            expect(monitor.error.value).toBe(true)
            expect(monitor.explanation.value).toBe("The server reported an error #500")
        })

        test("a 404 is not an error — a missing entity is a normal answer", () => {
            mirrorMonitorObserver.onRequestStart!({path: "/api/v1/accounts/0.0.404"})
            end({status: 404, errorCode: MirrorErrorCodes.NotFound})
            expect(monitor.error.value).toBe(false)
        })

        test("a failure with no response reads as a connectivity problem", () => {
            // No `status` => the request never got an answer at all.
            mirrorMonitorObserver.onRequestStart!({path: "/api/v1/accounts/0.0.2"})
            end({errorCode: MirrorErrorCodes.TimedOut})
            expect(monitor.error.value).toBe(true)
            expect(monitor.explanation.value).toBe("Internet connection issue ?")
        })

        test("429 is reported as server-busy rather than a generic error", () => {
            mirrorMonitorObserver.onRequestStart!({path: "/api/v1/accounts/0.0.2"})
            end({status: 429, errorCode: MirrorErrorCodes.MirrorNodeHttpError})
            expect(monitor.explanation.value).toBe("The server is busy (status #429)")
        })

        test("a later success on the same path clears that path's error", () => {
            mirrorMonitorObserver.onRequestStart!({path: "/api/v1/accounts/0.0.2"})
            end({status: 500, errorCode: MirrorErrorCodes.MirrorNodeHttpError})
            expect(monitor.error.value).toBe(true)

            mirrorMonitorObserver.onRequestStart!({path: "/api/v1/accounts/0.0.2"})
            end()
            expect(monitor.error.value).toBe(false)
        })

        test("`errorCode` absent means success, whatever the status", () => {
            mirrorMonitorObserver.onRequestStart!({path: "/api/v1/accounts/0.0.2"})
            end({status: 200})
            expect(monitor.error.value).toBe(false)
        })
    })
})
