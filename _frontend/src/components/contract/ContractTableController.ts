// SPDX-License-Identifier: Apache-2.0

import {Contract} from "@/schemas/MirrorNodeSchemas";
import {KeyOperator, SortOrder, TableController} from "@/utils/table/TableController";
import {mirrorRepositories} from "@/utils/mirror/MirrorRepositories";
import {contractRowToRaw} from "@/utils/mirror/packageToRaw";
import {keyFilter, sortOrder} from "@/utils/mirror/MirrorQueries";
import {Router} from "vue-router";
import {AppStorage} from "@/AppStorage.ts";

export class ContractTableController extends TableController<Contract, string> {

    //
    // Public
    //

    public constructor(router: Router, defaultPageSize: number) {
        super(
            router,
            defaultPageSize,
            TableController.SLOW_REFRESH_PERIOD,
            TableController.SLOW_REFRESH_COUNT,
            100,
            AppStorage.CONTRACT_TABLE_PAGE_SIZE_KEY
        );
        this.watchAndReload([this.pageSize])
    }

    //
    // TableController
    //

    // Phase 1 of the enterprise-mirror migration (MIGRATION-PLAN.md §2): only
    // the transport changes. `RowBuffer` still owns the bidirectional cursor
    // and still calls this with the operator it wants, so paging is untouched;
    // `contract.id=gt:0.0.5` just becomes `{contractId: {gt: "0.0.5"}}`.
    public async load(contractId: string | null, operator: KeyOperator, order: SortOrder, limit: number): Promise<Contract[] | null> {
        const contractIdFilter = keyFilter(operator, contractId)
        const page = await mirrorRepositories().contractRepository.list({
            limit,
            order: sortOrder(order),
            ...(contractIdFilter && {contractId: contractIdFilter}),
        })
        return page.data.map(contractRowToRaw)
    }

    public keyFor(row: Contract): string {
        return row.contract_id ?? ""
    }

    public stringFromKey(key: string): string {
        return key;
    }

    public keyFromString(s: string): string | null {
        return s;
    }
}
