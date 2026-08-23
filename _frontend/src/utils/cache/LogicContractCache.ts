// SPDX-License-Identifier: Apache-2.0

import {EntityCache} from "@/utils/cache/base/EntityCache";
import {ContractResponse} from "@/schemas/MirrorNodeSchemas";
import {ContractByAddressCache} from "@/utils/cache/ContractByAddressCache";
import {mirrorRepositories} from "@/utils/mirror/MirrorRepositories";
import {ethers} from "ethers";

export class LogicContractCache extends EntityCache<string, ContractResponse | null> {

    public static readonly instance = new LogicContractCache()


    //
    // Cache
    //

    protected async load(contractId: string): Promise<ContractResponse | null> {
        let result: ContractResponse | null

        // See https://eips.ethereum.org/EIPS/eip-1967
        const logicContractSlotAddress = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc"
        const logicContractAddress = await LogicContractCache.fetchContractAddress(contractId, logicContractSlotAddress)
        if (logicContractAddress !== null) {
            result = await ContractByAddressCache.instance.lookup(logicContractAddress)
        } else {
            result = null
        }
        return Promise.resolve(result)
    }

    //
    // Private
    //

    public static async fetchContractAddress(contractId: string, slotAddress: string): Promise<string | null> {
        let result: string | null

        const slotValue = await this.fetchSlot(slotAddress, contractId)
        if (slotValue !== null && slotValue !== "0x") {
            const slotBytes = ethers.getBytes(slotValue)
            const addressBytes = slotBytes.length == 32 ? slotBytes.slice(12) : null
            result = addressBytes !== null ? ethers.hexlify(addressBytes) : null
        } else {
            result = null
        }
        // Address is the last 20 bytes of the slot value
        return Promise.resolve(result)
    }

    private static async fetchSlot(slotAddress: string, contractId: string): Promise<string | null> {
        // `/api/v1/contracts/{id}/state?slot={slot}`. No error handling here
        // and none before: the axios code let a failure propagate to the
        // caller, and EIP-1967 slot reads succeed with an *empty* state list on
        // a non-proxy contract rather than 404-ing. Adding an `isMirrorNotFound`
        // fold would change that contract, so it is deliberately absent.
        const page = await mirrorRepositories().contractRepository.findState(contractId, {
            slot: slotAddress,
        })
        const state = page.data.length >= 1 ? page.data[0] : null
        return Promise.resolve(state?.value ?? null)
    }
}
