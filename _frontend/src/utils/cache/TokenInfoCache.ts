// SPDX-License-Identifier: Apache-2.0

import {TokenInfo} from "@/schemas/MirrorNodeSchemas";
import {SerialCache} from "@/utils/cache/base/SerialCache";
import {mirrorRepositories} from "@/utils/mirror/MirrorRepositories";
import {tokenToRaw} from "@/utils/mirror/packageToRaw";
import {isMirrorNotFound} from "@/utils/mirror/MirrorErrors";

export class TokenInfoCache extends SerialCache<string, TokenInfo | null> {

    public static readonly instance = new TokenInfoCache()

    //
    // Cache
    //

    protected async load(tokenId: string): Promise<TokenInfo | null> {
        let result: Promise<TokenInfo | null>
        try {
            // Unblocked by enterprise-mirror v0.3.0 (#189): before it,
            // pause_status collapsed to a boolean and NOT_APPLICABLE was
            // indistinguishable from UNPAUSED — a difference this fork renders.
            const token = await mirrorRepositories().tokenRepository.findById(tokenId)
            result = Promise.resolve(tokenToRaw(token))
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
