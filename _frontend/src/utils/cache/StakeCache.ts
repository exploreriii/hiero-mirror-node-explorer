// SPDX-License-Identifier: Apache-2.0

import {SingletonCache} from "@/utils/cache/base/SingletonCache";
import {NetworkStake} from "@/schemas/MirrorNodeSchemas";
import {mirrorRepositories} from "@/utils/mirror/MirrorRepositories";
import {networkStakeToRaw} from "@/utils/mirror/packageToRaw";

export class StakeCache extends SingletonCache<NetworkStake> {

    public static readonly instance = new StakeCache()

    //
    // SingletonCache
    //

    protected async load(): Promise<NetworkStake> {
        const stake = await mirrorRepositories().networkRepository.findStakingRewards()
        return networkStakeToRaw(stake)
    }

}
