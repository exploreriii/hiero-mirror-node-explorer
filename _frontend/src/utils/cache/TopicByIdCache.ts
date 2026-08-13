// SPDX-License-Identifier: Apache-2.0

import {Topic} from "@/schemas/MirrorNodeSchemas";
import {EntityCache} from "@/utils/cache/base/EntityCache";
import {mirrorRepositories} from "@/utils/mirror/MirrorRepositories";
import {topicToRaw} from "@/utils/mirror/packageToRaw";
import {isMirrorNotFound} from "@/utils/mirror/MirrorErrors";

export class TopicByIdCache extends EntityCache<string, Topic | null> {

    public static readonly instance = new TopicByIdCache()

    //
    // Cache
    //

    protected async load(key: string): Promise<Topic | null> {
        let result: Promise<Topic | null>
        try {
            const entity = await mirrorRepositories().topicRepository.findById(key)
            result = Promise.resolve(topicToRaw(entity))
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
