// SPDX-License-Identifier: Apache-2.0

import {EntityCache} from './base/EntityCache';
import {ContractLog} from '@/schemas/MirrorNodeSchemas.ts';
import {mirrorRepositories} from "@/utils/mirror/MirrorRepositories";
import {contractLogToRaw} from "@/utils/mirror/packageToRaw";
import {isMirrorNotFound} from "@/utils/mirror/MirrorErrors";

export class ContractResultsLogsByContractIdCache extends EntityCache<string, ContractLog[] | null> {

    public static readonly instance = new ContractResultsLogsByContractIdCache()

    //
    // Cache
    //
    protected async load(contractId: string): Promise<ContractLog[] | null> {
        let result: ContractLog[] | null
        const limit = 100

        try {
            // `drainContractResultsLogs(response.data, 100)` reimplemented on
            // the package's `Page.next()`. The predicate is deliberately the
            // same one the axios helper used — keep following `links.next`
            // until `limit` rows are in hand — because the mirror node caps a
            // page below the requested limit when the underlying result set is
            // spread across partitions, so a short first page does not mean
            // "no more logs". `Page.next` is `null` on the last page, which is
            // the package's spelling of `links.next == null`.
            let page = await mirrorRepositories().contractRepository.findLogs(contractId, {
                limit: limit,
                order: "desc",
            })
            const logs = [...page.data]
            while (page.next !== null && logs.length < limit) {
                page = await page.next()
                logs.push(...page.data)
            }
            result = logs.map(contractLogToRaw)
        } catch (error) {
            if (isMirrorNotFound(error)) {
                result = null
            } else {
                throw error
            }
        }

        return result
    }
}
