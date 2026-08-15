// SPDX-License-Identifier: Apache-2.0

import {EntityCache} from "@/utils/cache/base/EntityCache"
import {Transaction} from "@/schemas/MirrorNodeSchemas";
import {mirrorRepositories} from "@/utils/mirror/MirrorRepositories";
import {transactionToRaw} from "@/utils/mirror/packageToRaw";
import {isMirrorNotFound} from "@/utils/mirror/MirrorErrors";

export class TransactionByHashCache extends EntityCache<string, Transaction | null> {

    public static readonly instance = new TransactionByHashCache()

    //
    // Public
    //

    public updateWithTransactions(transactions: Transaction[]): void {
        for (const t of transactions) {
            this.updateWithTransaction(t)
        }
    }

    public updateWithTransaction(transaction: Transaction): void {
        if (transaction.transaction_hash) {
            this.forget(transaction.transaction_hash)
            this.mutate(transaction.transaction_hash, Promise.resolve(transaction))
        }
    }

    //
    // Cache
    //

    protected async load(transactionHash: string): Promise<Transaction | null> {
        let result: Promise<Transaction | null>
        try {
            // `findById` hits the same `/transactions/{idOrHash}` path and, like
            // the axios code, keeps only the first row. The two disagree on the
            // *empty* list — axios saw `{transactions: []}` and returned null,
            // the package raises a NotFound MirrorError — but `isMirrorNotFound`
            // below folds that back to the same null, so the observable
            // behaviour is unchanged.
            const transaction = await mirrorRepositories().transactionRepository
                .findById(transactionHash)
            result = Promise.resolve(transactionToRaw(transaction))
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

