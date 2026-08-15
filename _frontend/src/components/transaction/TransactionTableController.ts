// SPDX-License-Identifier: Apache-2.0

import {KeyOperator, SortOrder, TableController} from "@/utils/table/TableController";
import {Transaction} from "@/schemas/MirrorNodeSchemas";
import {mirrorRepositories} from "@/utils/mirror/MirrorRepositories";
import {transactionToRaw} from "@/utils/mirror/packageToRaw";
import {keyFilter, sortOrder} from "@/utils/mirror/MirrorQueries";
import {collectAll} from "@hiero-hackers/enterprise-mirror";
import type {TransactionQuery} from "@hiero-hackers/enterprise-mirror";
import {ref, Ref} from "vue";
import {Router} from "vue-router";


export class TransactionTableController extends TableController<Transaction, string> {

    private readonly accountId: Ref<string | null>
    private readonly transactionType: string
    private readonly transactionResult: string

    //
    // Public
    //

    public constructor(router: Router,
                       defaultPageSize: number,
                       updatePeriod: number,
                       maxUpdatePeriod: number,
                       transactionType = "",
                       transactionResult = "",
                       storageKey: string,
                       pageParamName = "p",
                       keyParamName = "k",
                       accountId: Ref<string | null> = ref(null)) {
        super(
            router,
            defaultPageSize,
            updatePeriod,
            maxUpdatePeriod,
            100,
            storageKey,
            pageParamName,
            keyParamName
        );
        this.transactionType = transactionType
        this.transactionResult = transactionResult
        this.accountId = accountId
        this.storageKey = storageKey
        this.watchAndReload([this.accountId, this.pageSize])
    }

    public storageKey: string | null

    //
    // TableController
    //

    // Phase 1 of the enterprise-mirror migration (MIGRATION-PLAN.md §2):
    // transport only. `RowBuffer` still owns the bidirectional cursor and still
    // calls this with the operator it wants, so paging behaviour is untouched —
    // the hand-built `operator + ":" + timestamp` string simply becomes a
    // `RangeFilter`.
    //
    // Each optional filter keeps its axios guard verbatim: the empty string is
    // this controller's "unset" for the two filters (see the constructor
    // defaults), and `accountId` is a nullable ref. Conditional spread keeps an
    // unset filter *absent* from the query rather than sending an empty value,
    // which is what the `if` blocks did.
    public async load(consensusTimestamp: string | null, operator: KeyOperator,
                      order: SortOrder, limit: number): Promise<Transaction[] | null> {

        const timestamp = keyFilter(operator, consensusTimestamp)
        const query: TransactionQuery = {
            limit,
            order: sortOrder(order),
            // Both narrowings are compile-time only. The explorer types these
            // as open strings while the package narrows them to unions of the
            // very values the explorer's own `TransactionType` /
            // `TransactionResult` enums hold, so the runtime value is unchanged
            // and reaches the wire exactly as it did.
            ...(this.transactionType != ""
                && {transactionType: this.transactionType as TransactionQuery["transactionType"]}),
            ...(this.transactionResult != ""
                && {result: this.transactionResult as TransactionQuery["result"]}),
            ...(this.accountId.value !== null && {accountId: this.accountId.value}),
            ...(timestamp && {timestamp}),
        }
        const page = await mirrorRepositories().transactionRepository.find(query)
        // `collectAll(page, {maxItems: limit})` is `drainTransactions(r, limit)`
        // exactly — follow `next()` until the collected count reaches the cap,
        // keeping whole the page that crosses it.
        const result = (await collectAll(page, {maxItems: limit})).map(transactionToRaw)

        return Promise.resolve(result)
    }

    public keyFor(row: Transaction): string {
        return row.consensus_timestamp ?? ""
    }

    public keyFromString(s: string): string | null {
        return s
    }

    public stringFromKey(key: string): string {
        return key
    }
}


