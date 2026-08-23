// SPDX-License-Identifier: Apache-2.0

import {EntityCache} from "@/utils/cache/base/EntityCache";
import {NetworkExchangeRateSetResponse} from "@/schemas/MirrorNodeSchemas";
import {mirrorRepositories} from "@/utils/mirror/MirrorRepositories";
import {exchangeRatesToRaw} from "@/utils/mirror/packageToRaw";

export class HbarPriceCache extends EntityCache<string, NetworkExchangeRateSetResponse> {

    public static readonly instance = new HbarPriceCache()

    //
    // Cache
    //

    protected async load(timestamp: string): Promise<NetworkExchangeRateSetResponse> {
        // As before the migration: the timestamp rides along only when the key
        // is a real point in time — "0" means "current rate", no parameter.
        // Timestamp equality is a bare string, never `{eq: ...}`.
        const rates = timestamp != "0"
            ? await mirrorRepositories().networkRepository.findExchangeRates({timestamp: timestamp})
            : await mirrorRepositories().networkRepository.findExchangeRates()
        return exchangeRatesToRaw(rates)
    }

}
