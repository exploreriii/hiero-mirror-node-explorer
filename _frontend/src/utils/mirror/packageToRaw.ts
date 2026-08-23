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
    AccessListItem,
    AuthorizationListItem,
    Contract,
    ContractLog,
    ContractResult,
    ContractResultDetails,
    ContractResultLog,
    ContractResultStateChange,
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
    ContractLog as PackageContractLog,
    ContractLogEntry as PackageContractLogEntry,
    AccessListEntry as PackageAccessListEntry,
    AuthorizationListEntry as PackageAuthorizationListEntry,
    ContractResult as PackageContractResult,
    ContractResultDetails as PackageContractResultDetails,
    ContractStateChange as PackageContractStateChange,
    EffectiveTimestampRange,
    MirrorAccountInfo,
    MirrorContract,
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

// ---------------------------------------------------------------------------
//                      Wave 3 — contracts (EVM read surface)
// ---------------------------------------------------------------------------
//
// **No contract-*result* adapter here, deliberately.** The three caches and
// controllers that read `/contracts/**/results` (ContractResultBy{Hash,Ts}Cache,
// ContractResultTableController) stay on axios: the package's
// `convertContractResult` does `raw.access_list?.map(...)`, and the mirror node
// serves `access_list` as the hex string `"0x"` on a non-EIP-2930 execution —
// four captured responses in `tests/unit/` carry that form, e.g.
// `Mocks.ts:1535` (SAMPLE_REVERT_CONTRACT_RESULT_DETAILS_WITH_TRACES) and
// `ContractResultAnalyzer.spec.ts:385`. `.map` on a string throws
// `TypeError: raw.access_list?.map is not a function` — a hard crash on real
// wire data, not a fidelity loss an adapter could paper over. See the report /
// UPSTREAM-ISSUES.md. Logs, state and the contract listing go through different
// converters and are unaffected.

/**
 * `MirrorContract` → raw `Contract` — the *row* shape of `/api/v1/contracts`.
 *
 * Deliberately separate from `contractToRaw` rather than a refactor of it. The
 * two endpoints return two different shapes: `/contracts/{id}` embeds the
 * bytecode pair (`ContractResponse extends Contract`, mirroring the package's
 * `MirrorContractDetail extends MirrorContract`), and the listing does not.
 * Sharing a body would mean either fabricating `bytecode: null` on every list
 * row or making `contractToRaw` emit a partial — both observable at the
 * component boundary, and the adapter's whole job is to be indistinguishable
 * from the axios response for the endpoint it stands in for.
 *
 * Every field is spread conditionally on `!== undefined`: on a list row the
 * package's converter assigns each key unconditionally, so a key the wire
 * omitted arrives as `undefined`, and emitting it would put a key back that the
 * mirror node never sent. An explicit wire `null` is a value and survives.
 */
export function contractRowToRaw(contract: MirrorContract): Contract {
    return {
        admin_key: keyToRaw(contract.adminKey),
        auto_renew_account: contract.autoRenewAccount ?? null,
        auto_renew_period: contract.autoRenewPeriod,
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
        timestamp: timestampRangeToRaw(contract.timestamp),

        // Same two conditionals as `contractToRaw`, for the same reasons: the
        // mirror node omits `nonce` on contracts predating it, and omits
        // `permanent_removal` unless the contract is deleted. See the comments
        // there — this is the one place the duplication is load-bearing rather
        // than accidental.
        ...(contract.nonce !== null && contract.nonce !== undefined
            && {nonce: contract.nonce}),
        ...(contract.permanentRemoval !== undefined
            && {permanent_removal: contract.permanentRemoval}),
    }
}

/**
 * The log shape *inside* a contract result — no block context. Typed as raw
 * `ContractLog` because that is what `ContractResultDetails.logs` declares in
 * this fork, and every block field on it is optional.
 */
function contractLogEntryToRaw(log: PackageContractLogEntry): ContractResultLog {
    return {
        ...(log.address !== undefined && {address: log.address}),
        ...(log.bloom !== undefined && {bloom: log.bloom}),
        ...(log.contractId !== undefined && {contract_id: log.contractId}),
        ...(log.data !== undefined && {data: log.data}),
        ...(log.index !== undefined && {index: log.index}),
        // The package defaults `topics` to `[]`; the wire always sends it.
        topics: log.topics,
    } as ContractResultLog
}

/**
 * `ContractLog` (package) → raw `ContractLog` — the log *listing* shape, which
 * is the entry above plus block/transaction context.
 */
export function contractLogToRaw(log: PackageContractLog): ContractLog {
    return {
        ...contractLogEntryToRaw(log),
        ...(log.blockHash !== undefined && {block_hash: log.blockHash}),
        ...(log.blockNumber !== undefined && {block_number: log.blockNumber}),
        ...(log.rootContractId !== undefined && {root_contract_id: log.rootContractId}),
        ...(log.timestamp !== undefined && {timestamp: log.timestamp}),
        ...(log.transactionHash !== undefined && {transaction_hash: log.transactionHash}),
        ...(log.transactionIndex !== undefined && {
            transaction_index: log.transactionIndex,
        }),
    } as ContractLog
}

// ---------------------------------------------------------------------------
//                      Wave 4 — network / nodes
// ---------------------------------------------------------------------------
// Imports for this section live here rather than in the header block: the
// header is under concurrent edit by the contract wave, and ES module imports
// are position-independent (hoisted), so appending them keeps this section
// conflict-free without changing semantics.

import type {
    ExchangeRate,
    NetworkExchangeRateSetResponse,
    NetworkFeesResponse,
    NetworkNode,
    NetworkStake,
    RegisteredBlockNodeEndpoint,
    RegisteredGeneralServiceEndpoint,
    RegisteredNode,
    RegisteredNodeType,
    RegisteredServiceEndPoint,
    ServiceEndPoint,
} from "@/schemas/MirrorNodeSchemas"
import type {
    ExchangeRate as PackageExchangeRate,
    ExchangeRates as PackageExchangeRates,
    NetworkFees as PackageNetworkFees,
    NetworkNode as PackageNetworkNode,
    NetworkStake as PackageNetworkStake,
    RegisteredNode as PackageRegisteredNode,
    RegisteredServiceEndpoint as PackageRegisteredServiceEndpoint,
    ServiceEndpoint as PackageServiceEndpoint,
} from "@hiero-hackers/enterprise-mirror"

/**
 * Package amount (decimal `string`, see hiero-hackers/hiero-enterprise-js#136)
 * → raw amount (`number`), preserving `null` and `undefined` exactly.
 *
 * Same deliberate narrowing as `tinybarToRaw`, but null-transparent: the
 * network shapes carry nullable amounts (`reward_rate_start`), and an explicit
 * wire `null` must survive while an omitted key must stay omitted.
 */
function amountToRawNumber(value: string): number
function amountToRawNumber(value: string | null): number | null
function amountToRawNumber(
    value: string | null | undefined,
): number | null | undefined {
    return value === null || value === undefined ? value : Number(value)
}

/**
 * `NetworkNode` (package) → raw `NetworkNode` — one row of
 * `/api/v1/network/nodes`.
 *
 * **The `decline_reward` landmine (MIGRATION-PLAN.md §6.1, NodeAnalyzer.ts:69).**
 * `NodeAnalyzer.declineReward` guards on `decline_reward !== undefined`: an
 * absent key renders as "no data" (`null`) while an explicit wire `null`
 * renders as `false`. The package's converter passes the raw value through
 * (`declineReward: raw.decline_reward`), so the three wire states — absent,
 * `null`, boolean — arrive here as `undefined`, `null`, boolean, and the
 * conditional spread reproduces each exactly. Null-filling this field would
 * flip that guard and change node staking rendering.
 *
 * The same conditional-spread treatment applies to every optional field: the
 * fixtures show real payloads omitting `admin_key`, `associated_registered_nodes`
 * and `grpc_proxy_endpoint` per node, and the raw axios path surfaced exactly
 * what the wire sent. The cast is needed because the raw type declares several
 * of these non-optional; the wire, not the declaration, is the contract here.
 *
 * Known collapse, documented rather than hidden: the package's `convertKey`
 * returns `undefined` for both an omitted `admin_key` and an explicit
 * `admin_key: null`, so a wire `null` (should the node ever send one) would be
 * omitted here instead of preserved. No fixture carries `admin_key: null` on a
 * consensus node and no component distinguishes the two (`NodeAnalyzer.adminKey`
 * reads `?? null`), so omission is the fixture-faithful choice.
 */
export function networkNodeToRaw(node: PackageNetworkNode): NetworkNode {
    return {
        ...(node.adminKey !== undefined && {admin_key: keyToRaw(node.adminKey)}),
        ...(node.associatedRegisteredNodes !== undefined && {
            associated_registered_nodes: node.associatedRegisteredNodes,
        }),
        ...(node.declineReward !== undefined && {decline_reward: node.declineReward}),
        description: node.description,
        ...(node.fileId !== undefined && {file_id: node.fileId}),
        ...(node.grpcProxyEndpoint !== undefined && {
            grpc_proxy_endpoint: node.grpcProxyEndpoint === null
                ? null
                : nodeServiceEndpointToRaw(node.grpcProxyEndpoint),
        }),
        ...(node.memo !== undefined && {memo: node.memo}),
        node_id: node.nodeId,
        node_account_id: node.nodeAccountId,
        ...(node.nodeCertHash !== undefined && {node_cert_hash: node.nodeCertHash}),
        ...(node.publicKey !== undefined && {public_key: node.publicKey}),
        ...(node.rewardRateStart !== undefined && {
            reward_rate_start: amountToRawNumber(node.rewardRateStart),
        }),
        ...(node.serviceEndpoints !== undefined && {
            service_endpoints: node.serviceEndpoints.map(nodeServiceEndpointToRaw),
        }),
        ...(node.stakingPeriod !== undefined && {staking_period: node.stakingPeriod}),
        ...(node.timestamp !== undefined && {timestamp: node.timestamp}),
        max_stake: amountToRawNumber(node.maxStake),
        min_stake: amountToRawNumber(node.minStake),
        stake: amountToRawNumber(node.stake),
        stake_not_rewarded: amountToRawNumber(node.stakeNotRewarded),
        stake_rewarded: amountToRawNumber(node.stakeRewarded),
    } as NetworkNode
}

/**
 * A consensus node's endpoint triple. The package converter assigns all three
 * keys unconditionally, so an omitted wire key arrives as `undefined` and is
 * omitted back; empty strings ("" is how the node reports a missing IP) are
 * values and pass through.
 */
function nodeServiceEndpointToRaw(endpoint: PackageServiceEndpoint): ServiceEndPoint {
    return {
        ...(endpoint.domainName !== undefined && {domain_name: endpoint.domainName}),
        ...(endpoint.ipAddressV4 !== undefined && {ip_address_v4: endpoint.ipAddressV4}),
        ...(endpoint.port !== undefined && {port: endpoint.port}),
    } as ServiceEndPoint
}

/**
 * `NetworkStake` (package) → raw `NetworkStake` (`/api/v1/network/stake`).
 *
 * The package type declares every field required, but its converter routes
 * amounts through a null/undefined-transparent `amountString`, so a field the
 * wire omitted (the testnet fixture omits five) arrives as `undefined` — hence
 * the uniform conditional spread, and the cast past the raw type's
 * non-optional declarations.
 */
export function networkStakeToRaw(stake: PackageNetworkStake): NetworkStake {
    return {
        ...(stake.maxStakeRewarded !== undefined && {
            max_stake_rewarded: amountToRawNumber(stake.maxStakeRewarded),
        }),
        ...(stake.maxStakingRewardRatePerHbar !== undefined && {
            max_staking_reward_rate_per_hbar:
                amountToRawNumber(stake.maxStakingRewardRatePerHbar),
        }),
        ...(stake.maxTotalReward !== undefined && {
            max_total_reward: amountToRawNumber(stake.maxTotalReward),
        }),
        ...(stake.nodeRewardFeeFraction !== undefined && {
            node_reward_fee_fraction: stake.nodeRewardFeeFraction,
        }),
        ...(stake.reservedStakingRewards !== undefined && {
            reserved_staking_rewards: amountToRawNumber(stake.reservedStakingRewards),
        }),
        ...(stake.rewardBalanceThreshold !== undefined && {
            reward_balance_threshold: amountToRawNumber(stake.rewardBalanceThreshold),
        }),
        ...(stake.stakeTotal !== undefined && {
            stake_total: amountToRawNumber(stake.stakeTotal),
        }),
        ...(stake.stakingPeriod !== undefined && {staking_period: stake.stakingPeriod}),
        ...(stake.stakingPeriodDuration !== undefined && {
            staking_period_duration: stake.stakingPeriodDuration,
        }),
        ...(stake.stakingPeriodsStored !== undefined && {
            staking_periods_stored: stake.stakingPeriodsStored,
        }),
        ...(stake.stakingRewardFeeFraction !== undefined && {
            staking_reward_fee_fraction: stake.stakingRewardFeeFraction,
        }),
        ...(stake.stakingRewardRate !== undefined && {
            staking_reward_rate: amountToRawNumber(stake.stakingRewardRate),
        }),
        ...(stake.stakingStartThreshold !== undefined && {
            staking_start_threshold: amountToRawNumber(stake.stakingStartThreshold),
        }),
        ...(stake.unreservedStakingRewardBalance !== undefined && {
            unreserved_staking_reward_balance:
                amountToRawNumber(stake.unreservedStakingRewardBalance),
        }),
    } as NetworkStake
}

/**
 * `ExchangeRates` (package) → raw `NetworkExchangeRateSetResponse`
 * (`/api/v1/network/exchangerate`).
 *
 * The one reshaped scalar: the wire's `expiration_time` is a number, which the
 * package widens to a string (`String(raw.expiration_time)`); `Number(...)`
 * restores it exactly — these are epoch seconds, far below 2^53.
 */
export function exchangeRatesToRaw(
    rates: PackageExchangeRates,
): NetworkExchangeRateSetResponse {
    return {
        current_rate: exchangeRateToRaw(rates.currentRate),
        next_rate: exchangeRateToRaw(rates.nextRate),
        ...(rates.timestamp !== undefined && {timestamp: rates.timestamp}),
    } as NetworkExchangeRateSetResponse
}

function exchangeRateToRaw(rate: PackageExchangeRate): ExchangeRate {
    return {
        cent_equivalent: rate.centEquivalent,
        expiration_time: Number(rate.expirationTime),
        hbar_equivalent: rate.hbarEquivalent,
    }
}

/**
 * `NetworkFees` (package) → raw `NetworkFeesResponse` (`/api/v1/network/fees`).
 *
 * `gas` and `timestamp` pass through untouched (the converter does not widen
 * `gas`). Note the converter defaults an absent `fees` array to `[]`; the wire
 * always sends the array, so nothing observable rides on that default.
 */
export function networkFeesToRaw(fees: PackageNetworkFees): NetworkFeesResponse {
    return {
        fees: fees.fees.map((fee) => ({
            gas: fee.gas,
            transaction_type: fee.transactionType,
        })),
        ...(fees.timestamp !== undefined && {timestamp: fees.timestamp}),
    } as NetworkFeesResponse
}

/**
 * `RegisteredNode` (package) → raw `RegisteredNode` — one row of
 * `/api/v1/network/registered-nodes` (HIP-1137).
 *
 * `admin_key` is emitted unconditionally: the wire declares it nullable and
 * every fixture row carries it (three of four as an explicit `null`), which
 * `convertKey` collapses to `undefined` and `keyToRaw` restores to `null` —
 * the exact wire value. This is the opposite choice from `networkNodeToRaw`,
 * where the fixtures omit the key instead; each follows its own wire.
 */
export function registeredNodeToRaw(node: PackageRegisteredNode): RegisteredNode {
    return {
        admin_key: keyToRaw(node.adminKey),
        created_timestamp: node.createdTimestamp,
        description: node.description,
        registered_node_id: node.registeredNodeId,
        service_endpoints: node.serviceEndpoints.map(registeredServiceEndpointToRaw),
        timestamp: node.timestamp,
    }
}

/**
 * The four role fields (`block_node`, `general_service`, `mirror_node`,
 * `rpc_relay`) are where the package's *declared* type and the wire part ways:
 * the package types them as booleans, but its converter passes the raw values
 * through untouched, and the wire (and this fork's raw types) carry per-role
 * objects — `{endpoint_apis}`, `{description}` — or `null`. The pass-through
 * means the objects arrive here intact at runtime; the casts re-assert the
 * wire shape the components read. If the package ever starts *converting*
 * these fields to actual booleans, the wave-4 fidelity gate fails loudly on
 * `endpoint_apis`/`description` and this adapter must be revisited.
 */
function registeredServiceEndpointToRaw(
    endpoint: PackageRegisteredServiceEndpoint,
): RegisteredServiceEndPoint {
    return {
        ...(endpoint.blockNode !== undefined && {
            block_node:
                endpoint.blockNode as unknown as RegisteredBlockNodeEndpoint | null,
        }),
        ...(endpoint.domainName !== undefined && {domain_name: endpoint.domainName}),
        ...(endpoint.generalService !== undefined && {
            general_service:
                endpoint.generalService as unknown as RegisteredGeneralServiceEndpoint | null,
        }),
        ...(endpoint.ipAddress !== undefined && {ip_address: endpoint.ipAddress}),
        ...(endpoint.mirrorNode !== undefined && {mirror_node: endpoint.mirrorNode as unknown}),
        ...(endpoint.port !== undefined && {port: endpoint.port}),
        ...(endpoint.requiresTls !== undefined && {requires_tls: endpoint.requiresTls}),
        ...(endpoint.rpcRelay !== undefined && {rpc_relay: endpoint.rpcRelay as unknown}),
        ...(endpoint.type !== undefined && {type: endpoint.type as RegisteredNodeType}),
    } as RegisteredServiceEndPoint
}

/**
 * `ContractResult` (package) → raw `ContractResult`.
 *
 * The package marks most of these optional while the raw type declares them
 * required-but-nullable; the mirror node genuinely omits several on a summary
 * row. Each is therefore emitted only when present, per the omit-don't-default
 * rule (MIGRATION-PLAN.md §6) — a fabricated `null` here is a value a component
 * can read, and `contract_id === null` already means something specific.
 */
export function contractResultToRaw(r: PackageContractResult): ContractResult {
    return {
        // Always present on both sides.
        amount: tinybarToRaw(r.amount ?? undefined) ?? null,
        contract_id: r.contractId,
        from: r.from,
        gas_limit: r.gasLimit,
        gas_used: r.gasUsed,
        hash: r.hash,
        timestamp: r.timestamp,
        to: r.to,

        ...(r.accessList !== undefined && {
            access_list: (r.accessList ?? []).map(accessListEntryToRaw),
        }),
        ...(r.address !== undefined && {address: r.address}),
        ...(r.authorizationList !== undefined && {
            authorization_list: (r.authorizationList ?? []).map(authorizationListEntryToRaw),
        }),
        ...(r.blockGasUsed !== undefined && {block_gas_used: r.blockGasUsed}),
        ...(r.blockHash !== undefined && {block_hash: r.blockHash}),
        ...(r.blockNumber !== undefined && {block_number: r.blockNumber}),
        ...(r.bloom !== undefined && {bloom: r.bloom}),
        ...(r.callResult !== undefined && {call_result: r.callResult}),
        ...(r.chainId !== undefined && {chain_id: r.chainId}),
        ...(r.createdContractIds !== undefined && {created_contract_ids: r.createdContractIds}),
        ...(r.errorMessage !== undefined && {error_message: r.errorMessage}),
        ...(r.failedInitcode !== undefined && {failed_initcode: r.failedInitcode}),
        ...(r.functionParameters !== undefined && {function_parameters: r.functionParameters}),
        ...(r.gasConsumed !== undefined && {gas_consumed: r.gasConsumed}),
        ...(r.gasPrice !== undefined && {gas_price: r.gasPrice}),
        ...(r.maxFeePerGas !== undefined && {max_fee_per_gas: r.maxFeePerGas}),
        ...(r.maxPriorityFeePerGas !== undefined && {
            max_priority_fee_per_gas: r.maxPriorityFeePerGas,
        }),
        ...(r.nonce !== undefined && {nonce: r.nonce}),
        ...(r.r !== undefined && {r: r.r}),
        ...(r.result !== undefined && {result: r.result}),
        ...(r.s !== undefined && {s: r.s}),
        ...(r.status !== undefined && {status: r.status}),
        ...(r.transactionIndex !== undefined && {transaction_index: r.transactionIndex}),
        ...(r.type !== undefined && {type: r.type}),
        ...(r.v !== undefined && {v: r.v}),
    } as ContractResult
}

/**
 * `ContractResultDetails` → raw `ContractResultDetails`.
 *
 * Both hierarchies extend their respective `ContractResult`, so this delegates
 * for the shared half and adds the two detail-only collections. `logs` reuses
 * `contractLogToRaw`; `state_changes` is un-flattened here because nothing else
 * needs it.
 */
export function contractResultDetailsToRaw(
    d: PackageContractResultDetails,
): ContractResultDetails {
    return {
        ...contractResultToRaw(d),
        logs: (d.logs ?? []).map((l: PackageContractLogEntry) =>
            contractLogToRaw(l as PackageContractLog)),
        state_changes: (d.stateChanges ?? []).map((c: PackageContractStateChange) => ({
            address: c.address,
            contract_id: c.contractId,
            slot: c.slot,
            value_read: c.valueRead,
            value_written: c.valueWritten,
        })) as unknown as ContractResultStateChange[],
    } as ContractResultDetails
}

/**
 * The two nested EVM lists are camelCase upstream and snake_case on the wire,
 * so they need real mapping rather than a pass-through cast — `storageKeys` /
 * `chainId` / `yParity` all rename, and `nonce` widens to a string upstream
 * while the raw type keeps it numeric.
 */
function accessListEntryToRaw(e: PackageAccessListEntry): AccessListItem {
    return {address: e.address, storage_keys: e.storageKeys}
}

function authorizationListEntryToRaw(
    e: PackageAuthorizationListEntry,
): AuthorizationListItem {
    return {
        address: e.address,
        chain_id: e.chainId,
        nonce: Number(e.nonce),
        r: e.r,
        s: e.s,
        y_parity: e.yParity,
    }
}
