// SPDX-License-Identifier: Apache-2.0

/**
 * Bridges `@hiero-hackers/enterprise-mirror`'s request telemetry onto
 * `AxiosMonitor`, so the global spinner and error banner keep working for calls
 * that no longer go through axios (MIGRATION-PLAN.md §3.3, migration.md §3.3).
 *
 * Without this, every cache moved onto the package goes *dark*: the request
 * happens, but `AxiosStatus.vue` — which binds `loading` / `initialLoading` /
 * `error` / `explanation` / `suggestion` — never hears about it. During the
 * migration the two transports run side by side, so they must feed one set of
 * refs or the indicator reflects only whichever half hasn't moved yet.
 *
 * The package exposes `MirrorClientObserver` for exactly this. It is telemetry,
 * not middleware: callbacks get plain data, cannot mutate the request, and are
 * error-isolated upstream — a bug in here can't break a query.
 */

import type {
    MirrorClientObserver,
    MirrorRequestEndEvent,
} from "@hiero-hackers/enterprise-mirror"
import {AxiosMonitor} from "@/utils/AxiosMonitor"

/**
 * The observer to hand every `MirrorNodeClient` the explorer builds.
 *
 * `onRequestStart` / `onRequestEnd` are guaranteed 1:1 by the package — start
 * fires before rate-limit queueing, end fires exactly once per start on any
 * transport outcome — which is precisely the balance `AxiosMonitor` needs to
 * avoid a spinner that never stops. Retries happen *inside* one such pair, so a
 * retried request counts once, as it did under axios.
 *
 * `onRetry` is deliberately unused: `AxiosMonitor` has no "retrying" state to
 * drive, and the retry is already covered by the enclosing start/end pair.
 * It's available if the banner ever wants to distinguish "busy, retrying" from
 * a hard failure.
 */
export const mirrorMonitorObserver: MirrorClientObserver = {

    onRequestStart(): void {
        AxiosMonitor.instance.requestStarted()
    },

    onRequestEnd(event: MirrorRequestEndEvent): void {
        // `errorCode` absent ⇔ transport success. Note the package settles this
        // bracket around the *transport* only: a response that arrives but then
        // fails schema validation ends as a success here while the query
        // method's promise rejects. That matches axios, which also counted a
        // 200 as success no matter what the caller made of the body.
        if (event.errorCode === undefined) {
            AxiosMonitor.instance.requestSucceeded(event.path)
        } else {
            // 404 is filtered by `requestFailed` itself — the explorer treats a
            // missing entity as a value, not a fault.
            AxiosMonitor.instance.requestFailed(event.path, event.status ?? null)
        }
    },
}
