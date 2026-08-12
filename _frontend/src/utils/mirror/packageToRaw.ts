// SPDX-License-Identifier: Apache-2.0

/**
 * Transitional reverse-adapter: package (converted, camelCase) → explorer (raw,
 * snake_case).
 *
 * This exists to decouple two changes that are usually entangled — swapping the
 * *data layer* and adopting the *types*. Phase 1 puts the package under a cache
 * and maps its result back to the shape components already read, so the swap is
 * verifiable on its own. Phase 2 then flips one entity's components to the
 * converted model and **deletes that entity's function here**. See
 * MIGRATION-PLAN.md §2.
 *
 * Everything in this file is scaffolding with a scheduled demolition date. Do
 * not build on it, and do not add convenience beyond what the raw types need.
 */

import type {
    AccountBalanceTransactions,
    Balance,
    Key,
    TokenBalance,
} from "@/schemas/MirrorNodeSchemas"
import type {
    MirrorAccountInfo,
    MirrorKey,
    TokenBalance as PackageTokenBalance,
} from "@hiero-hackers/enterprise-mirror"

/**
 * `MirrorAccountInfo` → `AccountBalanceTransactions`.
 *
 * **`transactions` and `links` are deliberately absent.** The raw type carries
 * them because `/accounts/{id}` can embed a transaction page, but no caller of
 * the three account caches reads them (verified by grep across `src/`), and the
 * package's account model does not surface them. If a future caller needs them,
 * it wants `TransactionRepository`, not this.
 */
export function accountToRaw(
    account: MirrorAccountInfo,
): AccountBalanceTransactions {
    return {
        account: account.accountId,
        alias: account.alias ?? null,
        auto_renew_period: account.autoRenewPeriod ?? null,
        balance: balanceToRaw(account),
        created_timestamp: account.createdTimestamp ?? null,
        decline_reward: account.declineReward ?? null,
        deleted: account.deleted,
        ethereum_nonce: account.ethereumNonce ?? null,
        evm_address: account.evmAddress ?? null,
        expiry_timestamp: account.expirationTimestamp ?? null,
        key: keyToRaw(account.key),
        max_automatic_token_associations:
            account.maxAutomaticTokenAssociations ?? null,
        memo: account.memo ?? null,
        receiver_sig_required: account.receiverSigRequired ?? null,
        staked_account_id: account.stakedAccountId ?? null,
        staked_node_id: account.stakedNodeId ?? null,
        stake_period_start: account.stakePeriodStart ?? null,

        // The two fields whose raw type is `| undefined` rather than `| null`,
        // so for them "absent" means the key is *not there* — the mirror node
        // simply omits them. Setting them to `undefined` instead would be a
        // visible difference: `"pending_reward" in account` flips to true, and
        // `toStrictEqual` against a real wire fixture fails. Since the adapter's
        // whole job is to be indistinguishable from the axios response, omit.
        ...(account.delegationAddress !== undefined && {
            delegation_address: account.delegationAddress,
        }),
        ...(account.pendingReward !== undefined && {
            pending_reward: tinybarToRaw(account.pendingReward),
        }),
    }
}

/**
 * Rebuild the nested `balance: { timestamp, balance, tokens }` the raw type has.
 *
 * The package flattens this to a scalar on the wire model; it now also carries
 * `balanceTimestamp` and `tokenBalances` from the same response
 * (hiero-hackers/hiero-enterprise-js#137), so this needs no extra request.
 * Before that fix, `AccountLocParser.ts:95` and `AccountTable.vue:38-44` — both
 * of which read `balance.tokens` — could not have been served.
 */
function balanceToRaw(account: MirrorAccountInfo): Balance {
    return {
        timestamp: account.balanceTimestamp ?? null,
        balance: tinybarToRaw(account.balance) ?? null,
        tokens: (account.tokenBalances ?? []).map(tokenBalanceToRaw),
    }
}

/**
 * The package reports token balances as strings (its `TokenBalance.balance` is
 * `string` "for precision with large values"); the raw type wants a number.
 */
function tokenBalanceToRaw(token: PackageTokenBalance): TokenBalance {
    return {
        token_id: token.tokenId,
        balance: tinybarToRaw(token.balance) ?? 0,
    }
}

/**
 * Package tinybar (decimal `string`) → raw tinybar (`number`).
 *
 * Every tinybar quantity the package exposes is a decimal string, deliberately:
 * hiero-hackers/hiero-enterprise-js#136 established that live mainnet balances
 * exceed `2**53`, so `JSON.parse` into a `number` loses precision (7 of 10
 * sampled accounts were over that threshold).
 *
 * Narrowing back to `number` here reintroduces that loss — knowingly. The raw
 * types this fork's components are written against (`Balance.balance`,
 * `TokenBalance.balance`, `pending_reward`) are already `number`, so Phase 1
 * lands exactly the precision the explorer has today: this neither introduces
 * the bug nor fixes it, which is the whole point of a reverse-adapter that must
 * be a no-op at the component boundary.
 *
 * The fix is Phase 2's, when accounts adopt the converted model and the string
 * survives all the way to the view. Do not "improve" it here — widening the raw
 * type under an adapter scheduled for deletion buys nothing and breaks the
 * property that makes Phase 1 verifiable.
 */
function tinybarToRaw(value: string | undefined): number | undefined {
    return value === undefined ? undefined : Number(value)
}

/**
 * `MirrorKey { key, type }` → raw `Key { key, _type }`.
 *
 * The package's key model is the one real *upgrade* in the converted shape — it
 * keeps the algorithm alongside the material — so this direction is a downgrade
 * back to the wire shape. Phase 2 for accounts deletes it.
 */
function keyToRaw(key: MirrorKey | undefined): Key | null {
    if (key === undefined) return null
    return { _type: key.type ?? "", key: key.key } as Key
}
