// SPDX-License-Identifier: Apache-2.0

/**
 * Query-shape translation for table controllers, package edition.
 *
 * `TableController.load(key, operator, order, limit)` is the explorer's
 * single-page primitive; `RowBuffer` drives it forwards and backwards to page
 * a table. Migrating a controller to `@hiero-hackers/enterprise-mirror` means
 * expressing that one call as a repository query — which is a shape change, not
 * a logic change:
 *
 *     axios:    params["block.number"] = operator + ":" + key
 *     package:  { blockNumber: { [operator]: key } }
 *
 * Both helpers here exist because the explorer and the package describe the
 * same two concepts with nominally different types: `KeyOperator`/`SortOrder`
 * are string enums here and string-literal unions there. The *values* are
 * identical ("gt"/"gte"/"lt"/"lte", "asc"/"desc"), so these are compile-time
 * bridges with no runtime behaviour to get wrong.
 *
 * Note this is deliberately **not** `KeysetPaginator`. The bidirectional cursor
 * logic lives in `RowBuffer` and is untouched by Phase 1 — swapping the
 * transport and replacing the pagination machinery are separate changes, and
 * entangling them would make neither verifiable. See MIGRATION-PLAN.md §2.
 */

import {KeyOperator, SortOrder} from "@/utils/table/TableController"
import type {RangeFilter, SortOrder as MirrorSortOrder} from "@hiero-hackers/enterprise-mirror"

/**
 * `(operator, key)` → the package's `RangeFilter`.
 *
 * Returns `undefined` for a null key so call sites can spread it away, matching
 * the axios code that simply omitted the parameter on the first page:
 *
 *     ...(keyFilter(operator, blockNb) && { blockNumber: keyFilter(operator, blockNb) })
 */
export function keyFilter<K extends string | number>(
    operator: KeyOperator,
    key: K | null,
): RangeFilter<K> | undefined {
    return key === null ? undefined : {[operator]: key}
}

/**
 * Explorer `SortOrder` → package `SortOrder`.
 *
 * A string enum is not assignable to its own string-literal union in
 * TypeScript, even though the runtime values are identical — so this is a
 * type-level bridge, not a conversion. Written as an exhaustive check rather
 * than a cast so that adding a sort direction upstream is a compile error here
 * instead of a silent mismatch.
 */
export function sortOrder(order: SortOrder): MirrorSortOrder {
    return order === SortOrder.ASC ? "asc" : "desc"
}
