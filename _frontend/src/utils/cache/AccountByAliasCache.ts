// SPDX-License-Identifier: Apache-2.0

import {AccountBalanceTransactions} from "@/schemas/MirrorNodeSchemas";
import {EntityCache} from "@/utils/cache/base/EntityCache";
import {AccountByAddressCache} from "@/utils/cache/AccountByAddressCache";
import {AccountByIdCache} from "@/utils/cache/AccountByIdCache";
import {mirrorRepositories} from "@/utils/mirror/MirrorRepositories";
import {accountToRaw} from "@/utils/mirror/packageToRaw";
import {isMirrorNotFound} from "@/utils/mirror/MirrorErrors";

export class AccountByAliasCache extends EntityCache<string, AccountBalanceTransactions | null> {

    public static readonly instance = new AccountByAliasCache()

    //
    // Public
    //

    public updateWithAccountInfo(accountInfo: AccountBalanceTransactions): void {
        if (accountInfo.alias) {
            this.forget(accountInfo.alias)
            this.mutate(accountInfo.alias, Promise.resolve(accountInfo))
        }
    }

    //
    // Cache
    //

    // Phase 1 of the enterprise-mirror migration (MIGRATION-PLAN.md §2).
    //
    // `findAccount` handles the base32 alias this cache is keyed on directly —
    // it accepts account ID, base32 alias, or EVM address without format
    // checking, which is what closes migration.md §3.1.
    //
    // `findByAlias` would also work — it validates RFC4648 base32, which is
    // exactly this cache's key. It is avoided for one reason: a validating
    // wrapper can only ever return *less* than the endpoint would. The mirror
    // node resolves ID / alias / address interchangeably, so if any caller ever
    // reaches this cache with something that is not strictly base32, the
    // wrapper refuses a lookup the endpoint would have answered and the user
    // sees an error where an account used to render. For every well-formed
    // alias the two are identical, so `findAccount` is the strictly safer of
    // the two.
    protected async load(alias: string): Promise<AccountBalanceTransactions | null> {
        let result: Promise<AccountBalanceTransactions | null>
        try {
            const account = await mirrorRepositories().accountRepository.findAccount(alias)
            const raw = accountToRaw(account)
            result = Promise.resolve(raw)
            AccountByIdCache.instance.updateWithAccountInfo(raw)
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
