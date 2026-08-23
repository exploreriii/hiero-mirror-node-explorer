// SPDX-License-Identifier: Apache-2.0

import {EntityCache} from "@/utils/cache/base/EntityCache";
import {NetworkFeesResponse} from "@/schemas/MirrorNodeSchemas";
import {mirrorRepositories} from "@/utils/mirror/MirrorRepositories";
import {networkFeesToRaw} from "@/utils/mirror/packageToRaw";

export class NetworkFeesCache extends EntityCache<string, NetworkFeesResponse> {

    public static readonly instance = new NetworkFeesCache()

    //
    // Cache
    //

    protected async load(timestamp: string): Promise<NetworkFeesResponse> {
        // As before the migration: the timestamp rides along only when the key
        // is a real point in time — "0" means "current schedule", no parameter.
        // Timestamp equality is a bare string, never `{eq: ...}`.
        const fees = timestamp != "0"
            ? await mirrorRepositories().networkRepository.findFees({timestamp: timestamp})
            : await mirrorRepositories().networkRepository.findFees()
        return networkFeesToRaw(fees)
    }

}
