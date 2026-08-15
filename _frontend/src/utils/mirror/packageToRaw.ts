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
    Block,
    Key,
    ChunkInfo,
    CustomFees,
    FractionAmount,
    ContractResponse,
    Schedule,
    ScheduleSignature,
    TimestampRange,
    NftTransfer,
    TokenBalance,
    TokenInfo,
    Transaction,
    Topic,
    TopicMessage,
} from "@/schemas/MirrorNodeSchemas"
import {SignatureType} from "@/schemas/MirrorNodeSchemas"
import type {
    Block as PackageBlock,
    EffectiveTimestampRange,
    MirrorAccountInfo,
    MirrorContractDetail,
    MirrorKey,
    MirrorSchedule,
    MirrorTokenInfo,
    MirrorFixedFee as PackageFixedFee,
    MirrorFractionalFee as PackageFractionalFee,
    MirrorRoyaltyFee as PackageRoyaltyFee,
    MirrorTopicInfo,
    MirrorTopicMessage,
    TransactionInfo,
    NftTransferInfo as PackageNftTransfer,
    ChunkInfo as PackageChunkInfo,
    ScheduleSignature as PackageScheduleSignature,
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

// ---------------------------------------------------------------------------
//                    Wave 1 — leaf single-entity adapters
// ---------------------------------------------------------------------------

/**
 * `MirrorTopicInfo` → `Topic`.
 *
 * The wire nests the HIP-991 custom fees under `custom_fees: {created_timestamp,
 * fixed_fees[]}`; the package flattens that to two sibling fields
 * (`customFeesCreatedTimestamp`, `fixedFees`), so this rebuilds the nesting.
 */
export function topicToRaw(topic: MirrorTopicInfo): Topic {
    return {
        admin_key: keyToRaw(topic.adminKey),
        auto_renew_account: topic.autoRenewAccount,
        auto_renew_period: topic.autoRenewPeriod,
        created_timestamp: topic.createdTimestamp,
        // HIP-991 fee fields are emitted only when the wire carried them.
        // Synthesising `{created_timestamp: "", fixed_fees: []}` for a topic
        // that predates custom fees would be fabricated data, not a null fill.
        ...((topic.customFeesCreatedTimestamp !== undefined || topic.fixedFees !== undefined) && {
            custom_fees: {
                created_timestamp: topic.customFeesCreatedTimestamp ?? "",
                fixed_fees: (topic.fixedFees ?? []).map((fee) => ({
                    // The package widens fee amounts to string; the raw type
                    // is a number, as with every other amount.
                    amount: Number(fee.amount),
                    collector_account_id: fee.collectorAccountId,
                    denominating_token_id: fee.denominatingTokenId,
                })),
            },
        }),
        deleted: topic.deleted,
        ...(topic.feeExemptKeyList !== undefined && {
            fee_exempt_key_list: topic.feeExemptKeyList
                .map((k) => keyToRaw(k))
                .filter((k): k is Key => k !== null),
        }),
        fee_schedule_key: keyToRaw(topic.feeScheduleKey),
        memo: topic.memo,
        timestamp: timestampRangeToRaw(topic.timestamp),
        topic_id: topic.topicId,
        submit_key: keyToRaw(topic.submitKey),
    }
}

/** `MirrorSchedule` → `Schedule`. A flat rename; no reshaping. */
export function scheduleToRaw(schedule: MirrorSchedule): Schedule {
    return {
        admin_key: keyToRaw(schedule.adminKey),
        consensus_timestamp: schedule.consensusTimestamp,
        creator_account_id: schedule.creatorAccountId,
        deleted: schedule.deleted,
        executed_timestamp: schedule.executedTimestamp,
        expiration_time: schedule.expirationTime,
        memo: schedule.memo,
        payer_account_id: schedule.payerAccountId,
        schedule_id: schedule.scheduleId,
        signatures: schedule.signatures.map(scheduleSignatureToRaw),
        transaction_body: schedule.transactionBody,
        wait_for_expiry: schedule.waitForExpiry,
    }
}

/**
 * The raw type narrows `type` to the `SignatureType` enum while the package
 * keeps it an open `string`. The cast is safe in the direction that matters:
 * the value came from the mirror node, which is what populates the enum.
 */
function scheduleSignatureToRaw(sig: PackageScheduleSignature): ScheduleSignature {
    return {
        consensus_timestamp: sig.consensusTimestamp,
        public_key_prefix: sig.publicKeyPrefix,
        signature: sig.signature,
        type: sig.type as SignatureType,
    }
}

/** `Block` (package) → `Block` (raw). Same fields, camel → snake. */
export function blockToRaw(block: PackageBlock): Block {
    return {
        count: block.count,
        gas_used: block.gasUsed,
        hapi_version: block.hapiVersion ?? undefined,
        hash: block.hash,
        logs_bloom: block.logsBloom,
        name: block.name,
        number: block.number,
        previous_hash: block.previousHash,
        size: block.size,
        timestamp: timestampRangeToRaw(block.timestamp),
    }
}

/**
 * The package models a validity range as always-present with a nullable `to`;
 * the raw type makes both ends `| undefined`. Absent becomes `{from: undefined,
 * to: undefined}` rather than a missing object, because the raw field is not
 * optional and callers index into it.
 */
function timestampRangeToRaw(
    range: EffectiveTimestampRange | undefined,
): TimestampRange {
    return {
        from: range?.from,
        to: range?.to,
    }
}

/**
 * `MirrorContractDetail` → `ContractResponse`.
 *
 * The two type hierarchies line up: the package's `MirrorContractDetail extends
 * MirrorContract` with the two bytecode fields, exactly as the raw
 * `ContractResponse extends Contract` does.
 */
export function contractToRaw(contract: MirrorContractDetail): ContractResponse {
    return {
        admin_key: keyToRaw(contract.adminKey),
        auto_renew_account: contract.autoRenewAccount ?? null,
        auto_renew_period: contract.autoRenewPeriod,
        bytecode: contract.bytecode,
        contract_id: contract.contractId,
        created_timestamp: contract.createdTimestamp,
        deleted: contract.deleted,
        evm_address: contract.evmAddress,
        expiration_timestamp: contract.expirationTimestamp,
        file_id: contract.fileId,
        max_automatic_token_associations: contract.maxAutomaticTokenAssociations ?? null,
        memo: contract.memo,
        obtainer_id: contract.obtainerId,
        proxy_account_id: contract.proxyAccountId,
        runtime_bytecode: contract.runtimeBytecode ?? null,
        timestamp: timestampRangeToRaw(contract.timestamp),

        // `nonce` is optional on the raw type, so absent means *no key*. The
        // package declares it `number | null` but its converter passes the raw
        // value through, so an omitted wire key arrives as `undefined` — hence
        // testing both. Emitting `nonce: undefined` would put the key back with
        // a fabricated value, which the fidelity harness rejects.
        ...(contract.nonce !== null && contract.nonce !== undefined
            && {nonce: contract.nonce}),

        // `permanent_removal` is only meaningful on a deleted contract, and the
        // mirror node omits it otherwise. Emitting `null` would add a key the
        // wire never sent — observable via `toStrictEqual` against a fixture,
        // which is exactly how ContractByIdCache.spec caught it.
        //
        // Only `undefined` means absent: the converter passes the raw value
        // through, so an explicit `permanent_removal: null` on the wire arrives
        // as null and must be preserved. Dropping that too would be the
        // opposite error — losing a key the node did send.
        ...(contract.permanentRemoval !== undefined
            && {permanent_removal: contract.permanentRemoval}),
    }
}

// ---------------------------------------------------------------------------
//                       Wave 2 — table row adapters
// ---------------------------------------------------------------------------

/**
 * `MirrorTopicMessage` → raw `TopicMessage`.
 *
 * Note `payer_account_id`: the raw interface does not declare it, but the
 * mirror node sends it and `axios.get` handed components whatever JSON arrived.
 * A declared type is not the contract here — the wire is — so it is carried
 * through. The fidelity harness compares against real payloads, which is what
 * surfaces fields like this.
 */
export function topicMessageToRaw(message: MirrorTopicMessage): TopicMessage {
    return {
        chunk_info: chunkInfoToRaw(message.chunkInfo),
        consensus_timestamp: message.consensusTimestamp,
        topic_id: message.topicId,
        message: message.message,
        running_hash: message.runningHash,
        // The package widens the sequence number to a string; the raw type is a
        // number, as with every other count.
        sequence_number: Number(message.sequenceNumber),
        ...(message.runningHashVersion !== undefined && {
            running_hash_version: message.runningHashVersion,
        }),
        ...(message.payerAccountId !== undefined && {
            payer_account_id: message.payerAccountId,
        }),
    } as TopicMessage
}

/**
 * Nested transaction id un-flattens back to snake_case.
 *
 * `initialTransactionId` is itself nullable upstream — a chunked message whose
 * initiating transaction the node did not report — so absence propagates rather
 * than being papered over with an empty object.
 */
function chunkInfoToRaw(chunk: PackageChunkInfo | null | undefined): ChunkInfo | null {
    if (chunk === null || chunk === undefined) return null
    const txId = chunk.initialTransactionId
    return {
        ...(txId !== null && txId !== undefined && {
            initial_transaction_id: {
                account_id: txId.accountId,
                nonce: txId.nonce,
                scheduled: txId.scheduled,
                transaction_valid_start: txId.transactionValidStart,
            },
        }),
        number: chunk.number,
        total: chunk.total,
    } as ChunkInfo
}

/**
 * `MirrorTokenInfo` → raw `TokenInfo`.
 *
 * Unblocked by hiero-hackers/hiero-enterprise-js#189: `pause_status` is a
 * three-state value (`NOT_APPLICABLE` / `PAUSED` / `UNPAUSED`) and the package
 * used to collapse it to a boolean, losing the "has no pause key" case that
 * `TokenDetails_Summary.vue:155` renders. `pauseStatus` now carries it, so this
 * adapter can be faithful — before v0.3.0 it could not have been.
 */
export function tokenToRaw(token: MirrorTokenInfo): TokenInfo {
    return {
        admin_key: keyToRaw(token.adminKey),
        auto_renew_account: token.autoRenewAccount ?? null,
        auto_renew_period: token.autoRenewPeriod ?? null,
        created_timestamp: token.createdTimestamp ?? "",
        // The raw type carries decimals as a string; the package parses it.
        decimals: String(token.decimals),
        deleted: token.deleted,
        expiry_timestamp: token.expirationTimestamp ?? null,
        fee_schedule_key: keyToRaw(token.feeScheduleKey),
        freeze_default: token.freezeDefault ?? false,
        freeze_key: keyToRaw(token.freezeKey),
        initial_supply: token.initialSupply ?? "0",
        kyc_key: keyToRaw(token.kycKey),
        max_supply: token.maxSupply,
        metadata: token.metadata ?? "",
        metadata_key: keyToRaw(token.metadataKey),
        modified_timestamp: token.modifiedTimestamp ?? "",
        name: token.name,
        memo: token.memo ?? "",
        pause_key: keyToRaw(token.pauseKey),
        // `paused` alone cannot distinguish NOT_APPLICABLE from UNPAUSED.
        pause_status: token.pauseStatus ?? (token.paused ? "PAUSED" : "UNPAUSED"),
        supply_key: keyToRaw(token.supplyKey),
        supply_type: token.supplyType ?? "",
        symbol: token.symbol,
        token_id: token.tokenId,
        total_supply: token.totalSupply,
        treasury_account_id: token.treasuryAccountId,
        type: token.type,
        wipe_key: keyToRaw(token.wipeKey),
        custom_fees: customFeesToRaw(token),
    } as TokenInfo
}

/**
 * Re-split the package's flat `customFees[]` discriminated union back into the
 * wire's three sibling arrays.
 *
 * `fixed_fees` is always present on the wire; `fractional_fees` and
 * `royalty_fees` appear per token kind (fungible / non-fungible). Emitting the
 * two conditional arrays only when the package saw fees of that kind keeps the
 * absent case absent rather than inventing `[]`.
 */
function customFeesToRaw(token: MirrorTokenInfo): CustomFees {
    const fees = token.customFees ?? []
    const fractional = fees.filter((f): f is PackageFractionalFee => f.type === "fractional")
    const royalty = fees.filter((f): f is PackageRoyaltyFee => f.type === "royalty")

    return {
        created_timestamp: token.customFeesCreatedTimestamp ?? "",
        fixed_fees: fees
            .filter((f): f is PackageFixedFee => f.type === "fixed")
            .map((f) => ({
                all_collectors_are_exempt: f.allCollectorsAreExempt,
                amount: Number(f.amount),
                collector_account_id: f.collectorAccountId,
                denominating_token_id: f.denominatingTokenId ?? null,
            })),
        ...(fractional.length > 0 && {
            fractional_fees: fractional.map((f) => ({
                all_collectors_are_exempt: f.allCollectorsAreExempt,
                amount: fractionToRaw(f.numerator, f.denominator),
                collector_account_id: f.collectorAccountId,
                denominating_token_id: f.denominatingTokenId ?? null,
                // Omitted on the wire when unset, and the UI renders that as
                // "None" — defaulting to 0/false would show a fee bound that
                // does not exist (TokenDetails.spec asserts "None" + "None").
                ...(f.max !== undefined && {
                    maximum: f.max === null ? null : Number(f.max),
                }),
                ...(f.min !== undefined && {minimum: Number(f.min)}),
                ...(f.netOfTransfers !== undefined && {
                    net_of_transfers: f.netOfTransfers,
                }),
            })),
        }),
        ...(royalty.length > 0 && {
            royalty_fees: royalty.map((f) => ({
                all_collectors_are_exempt: f.allCollectorsAreExempt,
                amount: fractionToRaw(f.numerator, f.denominator),
                collector_account_id: f.collectorAccountId,
                ...(f.fallbackFee !== undefined && {
                    fallback_fee: {
                        amount: Number(f.fallbackFee.amount),
                        denominating_token_id:
                            f.fallbackFee.denominatingTokenId ?? null,
                    },
                }),
            })),
        }),
    } as CustomFees
}

/** The package flattens a fraction to two strings; the raw type nests numbers. */
function fractionToRaw(numerator?: string, denominator?: string): FractionAmount {
    return {numerator: Number(numerator ?? 0), denominator: Number(denominator ?? 0)}
}

/**
 * `TransactionInfo` → raw `Transaction`.
 *
 * Unblocked by hiero-hackers/hiero-enterprise-js#193. The package decodes
 * `memo_base64` into `memo`, and `TextDecoder` replaces invalid UTF-8 with
 * U+FFFD — irreversibly. A memo is 100 arbitrary bytes, and this fork renders
 * it through `BlobValue :base64="true"`, which can display the encoded string
 * itself. `memoBase64` now carries the bytes verbatim, so this is faithful;
 * before v0.3.0 it could not have been.
 *
 * Every optional field is *omitted* rather than defaulted — the wire omits them
 * and components distinguish absent from zero (see the fractional-fee bounds in
 * `tokenToRaw`, where defaulting rendered "0" instead of "None").
 */
export function transactionToRaw(tx: TransactionInfo): Transaction {
    return {
        charged_tx_fee: Number(tx.chargedTxFee),
        consensus_timestamp: tx.consensusTimestamp,
        name: tx.name as Transaction["name"],
        nft_transfers: tx.nftTransfers.map(nftTransferToRaw),
        result: tx.result,
        staking_reward_transfers: tx.stakingRewardTransfers.map((t) => ({
            account: t.accountId,
            amount: Number(t.amount),
        })),
        token_transfers: tx.tokenTransfers.map((t) => ({
            account: t.accountId,
            amount: Number(t.amount),
            token_id: t.tokenId,
            ...(t.isApproval !== undefined && {is_approval: t.isApproval}),
        })),
        transaction_id: tx.transactionId,
        transfers: tx.transfers.map((t) => ({
            account: t.accountId,
            amount: Number(t.amount),
            // The package declares isApproval required, but its converter
            // passes the wire value through — and the wire omits it. Emitting
            // `is_approval: undefined` is present-and-absent's fourth bite.
            ...(t.isApproval !== undefined && {is_approval: t.isApproval}),
        })),
        valid_start_timestamp: tx.validStartTimestamp,

        // `memo_base64` is the wire value; `memo` is the lossy decode (#193).
        ...(tx.memoBase64 !== undefined && {memo_base64: tx.memoBase64}),
        ...(tx.batchKey !== undefined && {batch_key: keyToRaw(tx.batchKey ?? undefined)}),
        ...(tx.bytes !== undefined && {bytes: tx.bytes}),
        ...(tx.entityId !== undefined && {entity_id: tx.entityId}),
        ...(tx.highVolume !== undefined && {high_volume: tx.highVolume}),
        ...(tx.maxFee !== undefined && {max_fee: tx.maxFee}),
        ...(tx.node !== undefined && {node: tx.node}),
        ...(tx.nonce !== undefined && {nonce: tx.nonce}),
        ...(tx.parentConsensusTimestamp !== undefined && {
            parent_consensus_timestamp: tx.parentConsensusTimestamp,
        }),
        ...(tx.scheduled !== undefined && {scheduled: tx.scheduled}),
        ...(tx.transactionHash !== undefined && {transaction_hash: tx.transactionHash}),
        ...(tx.validDurationSeconds !== undefined && {
            valid_duration_seconds: tx.validDurationSeconds,
        }),
    } as Transaction
}

/** The package names the two NFT parties `sender`/`receiver`; the wire suffixes them. */
function nftTransferToRaw(t: PackageNftTransfer): NftTransfer {
    return {
        receiver_account_id: t.receiverAccountId,
        sender_account_id: t.senderAccountId,
        serial_number: t.serialNumber,
        token_id: t.tokenId,
        ...(t.isApproval !== undefined && {is_approval: t.isApproval}),
    } as NftTransfer
}
