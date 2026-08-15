// SPDX-License-Identifier: Apache-2.0

import {KeyOperator, SortOrder, TableController} from "@/utils/table/TableController"
import {TopicMessage} from "@/schemas/MirrorNodeSchemas"
import {mirrorRepositories} from "@/utils/mirror/MirrorRepositories"
import {topicMessageToRaw} from "@/utils/mirror/packageToRaw"
import {keyFilter, sortOrder} from "@/utils/mirror/MirrorQueries"
import {ComputedRef} from "vue"
import {Router} from "vue-router";
import {AppStorage} from "@/AppStorage.ts";

export class TopicMessageTableController extends TableController<TopicMessage, string> {

    public readonly topicId: ComputedRef<string | null>

    //
    // Public
    //

    public constructor(router: Router, topicId: ComputedRef<string | null>, defaultPageSize: number) {
        super(
            router,
            defaultPageSize,
            TableController.FAST_REFRESH_PERIOD,
            TableController.FAST_REFRESH_COUNT,
            100,
            AppStorage.TOPIC_MESSAGE_TABLE_PAGE_SIZE_KEY
        );
        this.topicId = topicId
        this.watchAndReload([this.topicId, this.pageSize])
    }

    //
    // TableController
    //

    public async load(consensusTimestamp: string | null, operator: KeyOperator, order: SortOrder, limit: number): Promise<TopicMessage[] | null> {
        let result: Promise<TopicMessage[] | null>
        if (this.topicId.value !== null) {
            // Phase 1: transport only. `RowBuffer` still owns the bidirectional
            // cursor and still passes the operator it wants, so paging is
            // unchanged; the hand-built `operator + ":" + ts` string becomes a
            // RangeFilter.
            const timestamp = keyFilter(operator, consensusTimestamp)
            const page = await mirrorRepositories().topicRepository.findByTopicId(
                this.topicId.value, {
                    limit,
                    order: sortOrder(order),
                    ...(timestamp && {timestamp}),
                })
            result = Promise.resolve(page.data.map(topicMessageToRaw))
        } else {
            result = Promise.resolve(null)
        }

        return result
    }

    public keyFor(row: TopicMessage): string {
        return row.consensus_timestamp ?? ""
    }

    public stringFromKey(timestamp: string): string {
        return timestamp
    }

    public keyFromString(s: string): string | null {
        return s
    }

}
