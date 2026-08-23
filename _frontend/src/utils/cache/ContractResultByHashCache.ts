// SPDX-License-Identifier: Apache-2.0

import {EntityCache} from "@/utils/cache/base/EntityCache"
import {ContractResultDetails} from "@/schemas/MirrorNodeSchemas";
import {ContractResultByTsCache} from "@/utils/cache/ContractResultByTsCache";
import {mirrorRepositories} from "@/utils/mirror/MirrorRepositories";
import {contractResultDetailsToRaw} from "@/utils/mirror/packageToRaw";
import {isMirrorNotFound} from "@/utils/mirror/MirrorErrors";

export class ContractResultByHashCache extends EntityCache<string, ContractResultDetails | null> {

    public static readonly instance = new ContractResultByHashCache()


    //
    // Public
    //

    public updateWithContractResult(contractResult: ContractResultDetails): void {
        if (contractResult.hash) {
            this.forget(contractResult.hash)
            this.mutate(contractResult.hash, Promise.resolve(contractResult))
        }
    }

    //
    // Cache
    //

    protected async load(ethHash: string): Promise<ContractResultDetails | null> {
        let result: ContractResultDetails | null
        try {
            result = contractResultDetailsToRaw(
                await mirrorRepositories().contractRepository.findResult(ethHash))
        } catch (error) {
            if (isMirrorNotFound(error)) {
                result = null
            } else {
                throw error
            }
        }
        if (result !== null) {
            ContractResultByTsCache.instance.updateWithContractResult(result);
        }
        return Promise.resolve(result)
    }

}
