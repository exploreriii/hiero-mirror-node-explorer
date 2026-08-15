import {beforeEach, vi} from 'vitest'
import {CacheUtils} from "@/utils/cache/CacheUtils";
import * as ResizeObserverModule from 'resize-observer-polyfill';
import axios from "axios";

beforeEach(() => {
    CacheUtils.clearAll()
})

//
// Mirror-node `fetch` → axios, so `axios-mock-adapter` keeps working
// ------------------------------------------------------------------
//
// The mirror-node data layer is migrating to `@hiero-hackers/enterprise-mirror`
// (MIGRATION-PLAN.md), which is `fetch`-based. Every unit test here mocks
// `axios` with `axios-mock-adapter`, which hooks the axios *adapter* and so
// cannot see a `fetch`. Without this shim, the moment a cache moves onto the
// package its tests stop being served by their mock and start reaching for the
// real network — the failure is silent and looks like a logic bug (an empty
// value, a missing error notification) rather than a missing mock.
//
// Routing `fetch` back through `axios` means one mocking mechanism keeps
// covering both transports for the whole migration, and no existing test has to
// change as its cache moves. It is a test-only concern: nothing in `src/`
// depends on it, and the package's own suite covers its real `fetch` path.
//
// Deliberately scoped to `/api/v1/` — anything else (Sourcify, 4byte, hgraph,
// web-worker traffic) goes to the real `fetch` untouched.
//
const nativeFetch = globalThis.fetch

vi.stubGlobal("fetch", async (input, init = {}) => {
    const url = typeof input === "string" ? input : input.url
    if (!url.includes("/api/v1/")) {
        return nativeFetch(input, init)
    }

    // The package builds an absolute URL (`${baseUrl}${path}`); the axios code
    // it replaces issued a *relative* one ("api/v1/accounts/0.0.2"). Tests
    // assert on the recorded `config.url` verbatim (`fetchGetURLs`), so
    // normalise back to the relative form — otherwise every request-log
    // assertion would have to be rewritten as its cache migrates, which is
    // exactly the churn this shim exists to avoid.
    const baseURL = axios.defaults.baseURL ?? ""
    const relativeUrl = (baseURL && url.startsWith(baseURL)
        ? url.slice(baseURL.length)
        : url).replace(/^\//, "")

    // The package builds its query string into the path; the axios code it
    // replaces passed a separate `params` object, and `axios-mock-adapter`
    // records `config.url` verbatim. Splitting the query back out keeps the
    // recorded URL a bare path, so request-log assertions (`fetchGetURLs`) read
    // the same before and after a cache migrates. Without this, every cache
    // that takes query parameters — i.e. all of Wave 2's tables — would force
    // its assertions to be rewritten for no behavioural reason.
    //
    // A *repeated* key becomes an array, because that is what the axios side
    // recorded. The mirror node expresses a bounded range as two occurrences of
    // one parameter (`timestamp=gte:X&timestamp=lte:Y`), and the axios code
    // wrote that as `params.timestamp = ["gte:X", "lte:Y"]` — which is the shape
    // `axios-mock-adapter` stores and tests read
    // (TransactionGroupByBlockCache.spec asserts `ts[0]`/`ts[1]`).
    // `Object.fromEntries` keeps only the last occurrence, so a migrated ranged
    // query would silently reach the mock as a single bound and miss its
    // matcher — a 404 that looks like a logic bug.
    const queryAt = relativeUrl.indexOf("?")
    const path = queryAt >= 0 ? relativeUrl.slice(0, queryAt) : relativeUrl
    let params
    if (queryAt >= 0) {
        params = {}
        for (const [key, value] of new URLSearchParams(relativeUrl.slice(queryAt + 1))) {
            if (key in params) {
                params[key] = Array.isArray(params[key])
                    ? [...params[key], value]
                    : [params[key], value]
            } else {
                params[key] = value
            }
        }
    }

    let response
    try {
        response = await axios.request({
            url: path,
            params,
            method: init.method ?? "GET",
            data: init.body,
            headers: init.headers,
            // The package reads the status itself and maps it to a MirrorError,
            // so hand every status back as a resolved Response rather than
            // letting axios reject — a 404 in particular must stay a value.
            validateStatus: () => true,
            // Keep whatever the mock supplied; it is re-serialised below.
            transformResponse: (data) => data,
        })
    } catch (cause) {
        // A request that never got a response. `fetch` signals that with a
        // TypeError, which is what the package's transport expects.
        throw new TypeError(`Mocked mirror-node request failed: ${url}`, {cause})
    }

    // `axios-mock-adapter` hands back whatever the test passed to `.reply()`,
    // usually a plain object; `Response` needs text.
    const body = response.data === undefined || response.data === null
        ? null
        : typeof response.data === "string"
            ? response.data
            : JSON.stringify(response.data)

    // 204/205/304 must not carry a body or the Response constructor throws.
    const bodyless = [204, 205, 304].includes(response.status)

    return new Response(bodyless ? null : body, {
        status: response.status,
        headers: {"content-type": "application/json"},
    })
})

Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation(query => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(), // deprecated
        removeListener: vi.fn(), // deprecated
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
    })),
});

/* global global */
global["ResizeObserver"] = ResizeObserverModule.default

const IntersectionObserverMock = vi.fn(function() {
    return {
        disconnect: vi.fn(),
        observe: vi.fn(),
        takeRecords: vi.fn(),
        unobserve: vi.fn(),
    }
})

vi.stubGlobal('IntersectionObserver', IntersectionObserverMock)
