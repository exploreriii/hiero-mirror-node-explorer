// SPDX-License-Identifier: Apache-2.0

import {Block} from "@/schemas/MirrorNodeSchemas";
import {KeyOperator, SortOrder, TableController} from "@/utils/table/TableController";
import {mirrorRepositories} from "@/utils/mirror/MirrorRepositories";
import {blockToRaw} from "@/utils/mirror/packageToRaw";
import {keyFilter, sortOrder} from "@/utils/mirror/MirrorQueries";
import {Router} from "vue-router";
import {AppStorage} from "@/AppStorage.ts";

export class BlockTableController extends TableController<Block, number> {

    //
    // Public
    //

    public constructor(router: Router, defaultPageSize: number) {
        super(
            router,
            defaultPageSize,
            TableController.FAST_REFRESH_PERIOD,
            TableController.FAST_REFRESH_COUNT,
            100,
            AppStorage.BLOCK_TABLE_PAGE_SIZE_KEY
        );
        this.watchAndReload([this.pageSize])
    }

    //
    // TableController
    //

    // Phase 1 of the enterprise-mirror migration (MIGRATION-PLAN.md §2). Only
    // the transport changes: `RowBuffer` still owns the bidirectional cursor
    // and still calls this with the operator it wants, so paging behaviour is
    // untouched. `blockToRaw` is reused verbatim from Wave 1's BlockBy*Cache,
    // which is the adapter investment paying off — the rows this returns are
    // the same raw `Block` the components already read.
    public async load(blockNb: number | null, operator: KeyOperator, order: SortOrder, limit: number): Promise<Block[] | null> {
        const blockNumber = keyFilter(operator, blockNb)
        const page = await mirrorRepositories().blockRepository.list({
            limit,
            order: sortOrder(order),
            ...(blockNumber && {blockNumber}),
        })
        return page.data.map(blockToRaw)
    }

    public keyFor(row: Block): number {
        return row.number ?? -1
    }

    public stringFromKey(key: number): string {
        return key.toString()
    }

    public keyFromString(s: string): number | null {
        return Number(s)
    }
}
