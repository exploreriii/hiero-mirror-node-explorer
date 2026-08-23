// SPDX-License-Identifier: Apache-2.0

import {ContractResult, ContractResultDetails, ContractResultsResponse} from "@/schemas/MirrorNodeSchemas";
import {ContractResultByHashCache} from "@/utils/cache/ContractResultByHashCache";
import {mirrorRepositories} from "@/utils/mirror/MirrorRepositories";
import {contractResultToRaw, contractResultDetailsToRaw} from "@/utils/mirror/packageToRaw";
import {isMirrorNotFound} from "@/utils/mirror/MirrorErrors";
import {collectAll} from "@hiero-hackers/enterprise-mirror";
import {EntityCache} from "@/utils/cache/base/EntityCache"
import {drainContractResults} from "@/schemas/MirrorNodeUtils.ts";

export class ContractResultByTsCache extends EntityCache<string, ContractResultDetails | null> {

    public static readonly instance = new ContractResultByTsCache()


    //
    // Public
    //

    public updateWithContractResult(contractResult: ContractResultDetails): void {
        if (contractResult.timestamp) {
            this.forget(contractResult.timestamp)
            this.mutate(contractResult.timestamp, Promise.resolve(contractResult))
        }
    }

    //
    // Cache
    //

    protected async load(timestamp: string): Promise<ContractResultDetails | null> {
        let result: ContractResultDetails | null
        const contractResult = await this.loadContractResult(timestamp)
        const contractId = contractResult?.contract_id ?? null
        if (contractId !== null && contractId !== "0.0.359") {
            result = await this.loadContractResultDetail(contractId, timestamp)
            if (result !== null) {
                ContractResultByHashCache.instance.updateWithContractResult(result);
            }
        } else {
            const ethereumHash = contractResult?.hash ?? null
            if (ethereumHash !== null) {
                result = await ContractResultByHashCache.instance.lookup(ethereumHash)
            } else {
                result = null
            }
        }
        return Promise.resolve(result)
    }

    //
    // Private
    //

    private async loadContractResult(timestamp: string): Promise<ContractResult | null> {
        let result: ContractResult | null
        try {
            // Same query the axios call made; `internal: true` includes
            // child results. collectAll replaces drainContractResults.
            const page = await mirrorRepositories().contractRepository.listResults({
                timestamp,
                internal: true,
                limit: 1,
            })
            const results = (await collectAll(page, {maxItems: 1})).map(contractResultToRaw)
            result = results.length >= 1 ? results[0] : null
        } catch (error) {
            if (isMirrorNotFound(error)) {
                result = null
            } else {
                throw error
            }
        }
        return Promise.resolve(result)
    }

    private async loadContractResultDetail(contractId: string, timestamp: string): Promise<ContractResultDetails | null> {
        let result: ContractResultDetails | null
        try {
            result = contractResultDetailsToRaw(
                await mirrorRepositories().contractRepository.findResultByTimestamp(
                    contractId, timestamp))
        } catch (error) {
            if (isMirrorNotFound(error)) {
                result = null
            } else {
                throw error
            }
        }
        return Promise.resolve(result)
    }
}
