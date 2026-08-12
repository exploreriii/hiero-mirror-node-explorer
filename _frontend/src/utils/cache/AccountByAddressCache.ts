// SPDX-License-Identifier: Apache-2.0

import {AccountBalanceTransactions} from "@/schemas/MirrorNodeSchemas";
import {EntityCache} from "@/utils/cache/base/EntityCache";
import {makeEthAddressForAccount} from "@/schemas/MirrorNodeUtils.ts";
import {AccountByIdCache} from "@/utils/cache/AccountByIdCache";
import {AccountByAliasCache} from "@/utils/cache/AccountByAliasCache";
import {mirrorRepositories} from "@/utils/mirror/MirrorRepositories";
import {accountToRaw} from "@/utils/mirror/packageToRaw";
import {isMirrorNotFound} from "@/utils/mirror/MirrorErrors";

export class AccountByAddressCache extends EntityCache<string, AccountBalanceTransactions | null> {

    public static readonly instance = new AccountByAddressCache()

    //
    // Public
    //

    public updateWithAccountInfo(accountInfo: AccountBalanceTransactions): void {
        const address = makeEthAddressForAccount(accountInfo)
        if (address) {
            this.forget(address)
            this.mutate(address, Promise.resolve(accountInfo))
        }
    }

    //
    // Cache
    //

    // Phase 1 of the enterprise-mirror migration (MIGRATION-PLAN.md §2).
    //
    // `findAccount`, not `findByEvmAddress`, on purpose — the test is "does the
    // user still get the same data", and a validating wrapper can only ever
    // return *less* than the endpoint would.
    //
    // `findByEvmAddress` throws unless its argument is a 0x-prefixed 20-byte
    // hex address, while the axios call it replaces sent whatever it was given
    // straight to the mirror node, which resolves ID / alias / address
    // interchangeably. Callers here are not all strict —
    // `TransactionAnalyzer.ts:150` passes `result?.from ?? ''`, and
    // `EVMAddress.vue` / `OpcodeValue.vue` forward whatever they hold — so
    // validating would refuse some lookups the mirror node would have answered,
    // and the user would see an error where an account used to render. For
    // every well-formed address the two are identical, so `findAccount` is the
    // strictly safer of the two. Tightening it is a deliberate later decision.
    protected async load(accountAddress: string): Promise<AccountBalanceTransactions | null> {
        let result: Promise<AccountBalanceTransactions | null>
        try {
            const account = await mirrorRepositories().accountRepository.findAccount(accountAddress)
            const raw = accountToRaw(account)
            result = Promise.resolve(raw)
            AccountByIdCache.instance.updateWithAccountInfo(raw)
            AccountByAliasCache.instance.updateWithAccountInfo(raw)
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
