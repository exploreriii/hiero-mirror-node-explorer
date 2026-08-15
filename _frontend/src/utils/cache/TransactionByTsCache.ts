// SPDX-License-Identifier: Apache-2.0

import {EntityCache} from "@/utils/cache/base/EntityCache"
import {Transaction} from "@/schemas/MirrorNodeSchemas";
import {mirrorRepositories} from "@/utils/mirror/MirrorRepositories";
import {transactionToRaw} from "@/utils/mirror/packageToRaw";
import {isMirrorNotFound} from "@/utils/mirror/MirrorErrors";

export class TransactionByTsCache extends EntityCache<string, Transaction | null> {

    public static readonly instance = new TransactionByTsCache()

    //
    // Public
    //

    public updateWithTransactions(transactions: Transaction[]): void {
        for (const t of transactions) {
            this.updateWithTransaction(t)
        }
    }

    public updateWithTransaction(transaction: Transaction): void {
        if (transaction.consensus_timestamp) {
            this.forget(transaction.consensus_timestamp)
            this.mutate(transaction.consensus_timestamp, Promise.resolve(transaction))
        }
    }

    //
    // Cache
    //

    protected async load(timestamp: string): Promise<Transaction | null> {
        let result: Promise<Transaction | null>
        try {
            // A bare string is the equality form (TimestampFilter = string |
            // TimestampRange) and serialises as `timestamp=<ts>`, exactly what
            // the axios call sent. `{eq: ts}` would emit `timestamp=eq:<ts>`,
            // a different request.
            const page = await mirrorRepositories().transactionRepository.find({
                timestamp,
            })
            const transactions = page.data
            result = Promise.resolve(
                transactions.length >= 1 ? transactionToRaw(transactions[0]) : null)
        } catch (error) {
            if (isMirrorNotFound(error)) {
                result = Promise.resolve(null)
            } else {
                throw error
            }
        }
        return result
    }

}

