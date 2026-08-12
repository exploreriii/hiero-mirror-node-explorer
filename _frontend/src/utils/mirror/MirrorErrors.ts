// SPDX-License-Identifier: Apache-2.0

/**
 * Error translation for the package data layer.
 *
 * The explorer treats "this entity does not exist" as a *value* (`null`), not a
 * failure — 29 caches do it. On axios that read `error.response?.status == 404`;
 * this is the same question asked of `MirrorError`.
 *
 * Needs `MirrorError.status`, added in hiero-hackers/hiero-enterprise-js#138 —
 * before that the status existed only inside the message string.
 */

import { MirrorError } from "@hiero-hackers/enterprise-mirror"

/**
 * Is this the mirror node saying the entity doesn't exist?
 *
 * Deliberately only 404 — the same predicate the axios code used. A 400 means
 * the *id* was malformed rather than absent (the mirror node distinguishes the
 * two: `0.0.99999999` → 404, `0.0.999999999999` → 400), and a 5xx means the
 * request failed. Neither should be reported to a user as "no such account",
 * so both keep throwing.
 */
export function isMirrorNotFound(error: unknown): boolean {
    return error instanceof MirrorError && error.status === 404
}
