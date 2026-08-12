// SPDX-License-Identifier: Apache-2.0

import {AccountBalanceTransactions} from "@/schemas/MirrorNodeSchemas";
import {EntityCache} from "@/utils/cache/base/EntityCache";
import {AccountByAddressCache} from "@/utils/cache/AccountByAddressCache";
import {AccountByAliasCache} from "@/utils/cache/AccountByAliasCache";
import {EntityID} from "@/utils/EntityID";
import {mirrorRepositories} from "@/utils/mirror/MirrorRepositories";
import {accountToRaw} from "@/utils/mirror/packageToRaw";
import {isMirrorNotFound} from "@/utils/mirror/MirrorErrors";

export class AccountByIdCache extends EntityCache<string, AccountBalanceTransactions | null> {

    public static readonly instance = new AccountByIdCache()

    //
    // Public
    //

    public async findAccountAddress(accountId: string): Promise<string | null> {
        let result: string | null
        const accountInfo = await this.lookup(accountId)
        if (accountInfo !== null) {
            result = accountInfo.evm_address ?? EntityID.parse(accountId)?.toAddress() ?? null
        } else {
            result = null
        }
        return result
    }

    public updateWithAccountInfo(accountInfo: AccountBalanceTransactions): void {
        if (accountInfo.account) {
            this.forget(accountInfo.account)
            this.mutate(accountInfo.account, Promise.resolve(accountInfo))
        }
    }

    //
    // Cache
    //

    // Phase 1 of the enterprise-mirror migration (MIGRATION-PLAN.md §2): the
    // data layer is the package; components are untouched because `accountToRaw`
    // maps the converted model back to the raw type they already read. Phase 2
    // deletes that adapter and flips the components.
    protected async load(accountId: string): Promise<AccountBalanceTransactions | null> {
        let result: Promise<AccountBalanceTransactions | null>
        try {
            const account = await mirrorRepositories().accountRepository.findAccount(accountId)
            const raw = accountToRaw(account)
            result = Promise.resolve(raw)
            AccountByAliasCache.instance.updateWithAccountInfo(raw)
            AccountByAddressCache.instance.updateWithAccountInfo(raw)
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
