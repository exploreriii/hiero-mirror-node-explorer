// SPDX-License-Identifier: Apache-2.0

import {NetworkNode} from "@/schemas/MirrorNodeSchemas";
import {SingletonCache} from "@/utils/cache/base/SingletonCache";
import {mirrorRepositories} from "@/utils/mirror/MirrorRepositories";
import {networkNodeToRaw} from "@/utils/mirror/packageToRaw";

const mockRegisteredNodes = import.meta.env.VITE_APP_MOCK_HIP_1137 === "true"

export class NodeCache extends SingletonCache<NetworkNode[]> {

    public static readonly instance = new NodeCache()

    //
    // Cache
    //

    protected async load(): Promise<NetworkNode[]> {
        let result: NetworkNode[] = []
        // Same paging as the axios loop it replaces: limit=100 on the first
        // request, then follow the mirror node's own next links (which carry
        // their own parameters) until exhausted.
        let page = await mirrorRepositories().networkRepository.findNodes({limit: 100})
        result = result.concat(page.data.map(networkNodeToRaw))
        while (page.next !== null) {
            page = await page.next()
            result = result.concat(page.data.map(networkNodeToRaw))
        }
        if (mockRegisteredNodes) {
            result.forEach((n: NetworkNode) => {
                n.associated_registered_nodes =
                    n.node_id % 11 === 0
                        ? [3, 6, 10]
                        : n.node_id % 7 === 0
                            ? [7, 12, 15]
                            : n.node_id % 3 === 0
                                ? [1]
                                : []
            })
        }
        return Promise.resolve(result)
    }
}
