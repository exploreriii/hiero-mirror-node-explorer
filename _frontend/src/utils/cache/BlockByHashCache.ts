// SPDX-License-Identifier: Apache-2.0

import {EntityCache} from "@/utils/cache/base/EntityCache"
import {Block} from "@/schemas/MirrorNodeSchemas";
import {BlockByNbCache} from "@/utils/cache/BlockByNbCache";
import {mirrorRepositories} from "@/utils/mirror/MirrorRepositories";
import {blockToRaw} from "@/utils/mirror/packageToRaw";
import {isMirrorNotFound} from "@/utils/mirror/MirrorErrors";

export class BlockByHashCache extends EntityCache<string, Block | null> {

    public static readonly instance = new BlockByHashCache()

    //
    // Public
    //

    public updateWithBlock(block: Block): void {
        if (block.hash) {
            this.forget(block.hash)
            this.mutate(block.hash, Promise.resolve(block))
        }
    }

    //
    // Cache
    //

    protected async load(hash: string): Promise<Block | null> {
        let result: Promise<Block | null>

        try {
            const block = blockToRaw(
                await mirrorRepositories().blockRepository.findByHashOrNumber(hash))
            result = Promise.resolve(block)
            BlockByNbCache.instance.updateWithBlock(block)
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

