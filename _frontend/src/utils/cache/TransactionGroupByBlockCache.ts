// SPDX-License-Identifier: Apache-2.0

import {EntityCache} from "@/utils/cache/base/EntityCache"
import {BlockByNbCache} from "@/utils/cache/BlockByNbCache";
import {Transaction} from "@/schemas/MirrorNodeSchemas";
import {collectAll} from "@hiero-hackers/enterprise-mirror";
import {TransactionByHashCache} from "@/utils/cache/TransactionByHashCache";
import {TransactionByTsCache} from "@/utils/cache/TransactionByTsCache";
import {mirrorRepositories} from "@/utils/mirror/MirrorRepositories";
import {transactionToRaw} from "@/utils/mirror/packageToRaw";
import {isMirrorNotFound} from "@/utils/mirror/MirrorErrors";

export class TransactionGroupByBlockCache extends EntityCache<number, Transaction[] | null> {

    public static readonly instance = new TransactionGroupByBlockCache()

    //
    // Cache
    //

    protected async load(blockNb: number): Promise<Transaction[] | null> {
        try {
            return await this.fetchBlockTransactions(blockNb)
        } catch (error) {
            if (isMirrorNotFound(error)) {
                return null
            }
            throw error
        }
    }

    private async fetchBlockTransactions(blockNb: number): Promise<Transaction[] | null> {
        const block = await BlockByNbCache.instance.lookup(blockNb)
        if (!block?.timestamp || !block.count) {
            return null
        }
        const {from, to} = block.timestamp
        if (!from || !to) {
            return null
        }
        // The two-bound window the axios code hand-built as
        // `timestamp: ["gte:" + from, "lte:" + to]` is a `RangeFilter`; the
        // package emits it as the same two repeated `timestamp` parameters,
        // `gte` first, because `appendQuery` walks the object in insertion
        // order.
        const page = await mirrorRepositories().transactionRepository.find({
            limit: Math.min(block.count, 100),
            timestamp: {gte: from, lte: to},
        })
        // `collectAll(page, {maxItems})` is `drainTransactions` exactly: it
        // follows `next()` and stops once the collected count reaches the cap,
        // always keeping the page that crossed it whole. The difference is that
        // the follow-up pages now go through the package's transport rather
        // than a bare `axios.get` on `links.next`.
        const result = (await collectAll(page, {maxItems: block.count}))
            .map(transactionToRaw)
        if (result.length !== block.count) {
            console.warn(`fetchBlockTransactions only retrieved ${result.length} transactions (expected ${block.count}) for block ${blockNb}`)
        }

        TransactionByHashCache.instance.updateWithTransactions(result)
        TransactionByTsCache.instance.updateWithTransactions(result)
        return result
    }
}
