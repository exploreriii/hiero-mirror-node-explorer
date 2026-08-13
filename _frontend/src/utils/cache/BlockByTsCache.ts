// SPDX-License-Identifier: Apache-2.0

import {EntityCache} from "@/utils/cache/base/EntityCache"
import {Block} from "@/schemas/MirrorNodeSchemas";
import {mirrorRepositories} from "@/utils/mirror/MirrorRepositories";
import {blockToRaw} from "@/utils/mirror/packageToRaw";
import {isMirrorNotFound} from "@/utils/mirror/MirrorErrors";

export class BlockByTsCache extends EntityCache<string, Block | null> {

    public static readonly instance = new BlockByTsCache()

    //
    // Cache
    //

    protected async load(timestamp: string): Promise<Block | null> {
        let result: Promise<Block | null>

        // The first block at or after `timestamp` — previously hand-built as
        // `timestamp=gte:<ts>&order=asc&limit=1`. The package expresses the
        // operator as a `RangeFilter` instead of a string prefix, which is the
        // same query without the manual `'gte:' +` concatenation.
        try {
            const page = await mirrorRepositories().blockRepository.list({
                timestamp: {gte: timestamp},
                limit: 1,
                order: "asc",
            })
            const blocks = page.data
            result = Promise.resolve(blocks.length >= 1 ? blockToRaw(blocks[0]) : null)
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

