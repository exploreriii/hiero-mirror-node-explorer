// SPDX-License-Identifier: Apache-2.0

import {EntityCache} from "@/utils/cache/base/EntityCache"
import {Block} from "@/schemas/MirrorNodeSchemas";
import {BlockByHashCache} from "@/utils/cache/BlockByHashCache";
import {mirrorRepositories} from "@/utils/mirror/MirrorRepositories";
import {blockToRaw} from "@/utils/mirror/packageToRaw";
import {isMirrorNotFound} from "@/utils/mirror/MirrorErrors";

export class BlockByNbCache extends EntityCache<number, Block | null> {

    public static readonly instance = new BlockByNbCache()

    //
    // Public
    //

    public updateWithBlock(block: Block): void {
        if (block.number) {
            this.forget(block.number)
            this.mutate(block.number, Promise.resolve(block))
        }
    }

    //
    // Cache
    //

    protected async load(nb: number): Promise<Block | null> {
        let result: Promise<Block | null>

        try {
            const block = blockToRaw(
                await mirrorRepositories().blockRepository.findByHashOrNumber(nb))
            result = Promise.resolve(block)
            BlockByHashCache.instance.updateWithBlock(block)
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

