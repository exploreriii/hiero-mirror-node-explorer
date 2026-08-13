// SPDX-License-Identifier: Apache-2.0

import {ContractResponse} from "@/schemas/MirrorNodeSchemas";
import {EntityCache} from "@/utils/cache/base/EntityCache";
import {ContractByIdCache} from "@/utils/cache/ContractByIdCache";
import {mirrorRepositories} from "@/utils/mirror/MirrorRepositories";
import {contractToRaw} from "@/utils/mirror/packageToRaw";
import {isMirrorNotFound} from "@/utils/mirror/MirrorErrors";

export class ContractByAddressCache extends EntityCache<string, ContractResponse | null> {

    public static readonly instance = new ContractByAddressCache()

    //
    // Public
    //

    public updateWithContractResponse(contractResponse: ContractResponse): void {
        if (contractResponse.evm_address) {
            this.forget(contractResponse.evm_address)
            this.mutate(contractResponse.evm_address, Promise.resolve(contractResponse))
        }
    }

    //
    // Cache
    //

    protected async load(address: string): Promise<ContractResponse | null> {
        let result: Promise<ContractResponse | null>
        try {
            const contract = contractToRaw(
                await mirrorRepositories().contractRepository.findById(address))
            result = Promise.resolve(contract)
            ContractByIdCache.instance.updateWithContractResponse(contract)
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
