// SPDX-License-Identifier: Apache-2.0

/**
 * The explorer's access point to `@hiero-hackers/enterprise-mirror`.
 *
 * Phase 1 of the migration (see MIGRATION-PLAN.md) puts the package underneath
 * the existing caches without touching components. This module is the seam.
 *
 * ## Why it isn't a module-level singleton
 *
 * The explorer lets the user switch networks at runtime, and `RouteManager`
 * expresses that by reassigning a *global*:
 *
 *     axios.defaults.baseURL = this.currentNetworkEntry.value.url
 *
 * Any client built once at import time would keep talking to whichever network
 * happened to be selected first — silently serving mainnet data on a testnet
 * page. So the client is keyed by base URL and rebuilt when that URL changes.
 *
 * We read `axios.defaults.baseURL` rather than importing `RouteManager` because
 * that global *is* the explorer's current source of truth for "which mirror node
 * are we talking to", and reading it keeps the package and axios pointed at the
 * same host by construction. When Phase 4 removes axios from the mirror path,
 * this reads `RouteManager.currentNetworkEntry` instead — one line, one place.
 */

import axios from "axios"
import {
    MirrorNodeClient,
    createMirrorRepositories,
} from "@hiero-hackers/enterprise-mirror"
import {mirrorMonitorObserver} from "@/utils/mirror/MirrorMonitor"

type Repositories = ReturnType<typeof createMirrorRepositories>

let cachedUrl: string | null = null
let cachedRepositories: Repositories | null = null

/**
 * The repositories for the network the explorer is currently pointed at.
 *
 * Cheap to call: rebuilds only when the base URL actually changes.
 */
export function mirrorRepositories(): Repositories {
    const url = axios.defaults.baseURL ?? ""
    if (cachedRepositories === null || cachedUrl !== url) {
        // Constructed directly rather than via `createMirrorNodeClient` because
        // that factory has no way to pass an `observer`, and without one the
        // global loading/error indicators go dark for package-backed calls
        // (see MirrorMonitor). The factory would otherwise be equivalent: given
        // an explicit `mirrorNodeUrl` its `resolveMirrorNodeUrl` is a
        // pass-through, and every other option it sets is `undefined` here, so
        // the client's own defaults apply either way.
        const client = new MirrorNodeClient(url, {observer: mirrorMonitorObserver})
        cachedRepositories = createMirrorRepositories(client)
        cachedUrl = url
    }
    return cachedRepositories
}

/** Drop the cached client. For tests, and for anything that changes the base URL
 *  without going through the normal network-selection path. */
export function resetMirrorRepositories(): void {
    cachedRepositories = null
    cachedUrl = null
}
