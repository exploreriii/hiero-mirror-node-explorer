// SPDX-License-Identifier: Apache-2.0

import {Schedule} from "@/schemas/MirrorNodeSchemas";
import {EntityCache} from "@/utils/cache/base/EntityCache";
import {mirrorRepositories} from "@/utils/mirror/MirrorRepositories";
import {scheduleToRaw} from "@/utils/mirror/packageToRaw";
import {isMirrorNotFound} from "@/utils/mirror/MirrorErrors";

export class ScheduleByIdCache extends EntityCache<string, Schedule | null> {

    public static readonly instance = new ScheduleByIdCache()

    //
    // Cache
    //

    protected async load(scheduleId: string): Promise<Schedule | null> {
        let result: Promise<Schedule | null>
        try {
            const entity = await mirrorRepositories().scheduleRepository.findById(scheduleId)
            result = Promise.resolve(scheduleToRaw(entity))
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
