// SPDX-License-Identifier: Apache-2.0

import axios, {Axios, AxiosResponse, InternalAxiosRequestConfig} from "axios";
import {ref} from "vue";

export class AxiosMonitor {

    public static readonly instance = new AxiosMonitor()

    public readonly loading = ref(false)
    public readonly initialLoading = ref(false)
    public readonly error = ref(false)
    public readonly explanation = ref("")
    public readonly suggestion = ref("")

    private targetAxios: Axios | null = null
    private requestInterceptor: number | null = null
    private responseInterceptor: number | null = null
    private activeRequestCount = 0
    private successfulRequestCount = 0
    private idlePeriodCount = 0

    // Failed requests, keyed by uri. The value is the HTTP status the server
    // replied with, or null when no response arrived at all (connection
    // failure / timeout) — the distinction `makeExplanationOrSuggestion` needs
    // to tell "server is unhappy" from "internet is down".
    //
    // Storing the status rather than the error object is what lets a non-axios
    // transport report here: see the request lifecycle hooks below.
    private errorResponses = new Map<string, number | null>()

    //
    // Public
    //

    //
    // Request lifecycle — transport-neutral
    //
    // The mirror-node data layer is migrating from axios to
    // `@hiero-hackers/enterprise-mirror`, which is fetch-based and so has no
    // axios interceptors to hook (MIGRATION-PLAN.md §3.3). Both transports
    // drive the same counters through these three methods, so the global
    // spinner and error banner stay correct while the two coexist.
    //
    // Callers must balance `requestStarted()` with exactly one
    // `requestSucceeded()` / `requestFailed()`, or the spinner never stops.
    //

    public requestStarted(): void {
        this.activeRequestCount += 1
        this.stateDidChange()
    }

    public requestSucceeded(uri: string): void {
        this.requestEnded()
        this.successfulRequestCount += 1
        this.errorResponses.delete(uri)
        this.stateDidChange()
    }

    /**
     * @param uri   key to record the failure under, or null to count the
     *              request as finished without treating it as a reportable
     *              error (what the axios path does for non-axios throws).
     * @param status HTTP status the server replied with, or null if none.
     */
    public requestFailed(uri: string | null, status: number | null): void {
        this.requestEnded()
        // A 404 is "no such entity" — a normal answer for an explorer, not a
        // fault worth raising a banner over.
        if (uri !== null && status !== 404) {
            this.errorResponses.set(uri, status)
        }
        this.stateDidChange()
    }

    public setTargetAxios(newValue: Axios | null): void {
        if (this.targetAxios !== null) {
            if (this.requestInterceptor !== null) {
                this.targetAxios.interceptors.request.eject(this.requestInterceptor)
                this.requestInterceptor = null
            }
            if (this.responseInterceptor !== null) {
                this.targetAxios.interceptors.response.eject(this.responseInterceptor)
                this.responseInterceptor = null
            }
        }
        this.targetAxios = newValue
        if (this.targetAxios !== null) {

            this.requestInterceptor = this.targetAxios.interceptors.request.use(
                (value: InternalAxiosRequestConfig) => this.requestIntercepted(value))

            this.responseInterceptor = this.targetAxios.interceptors.response.use(
                (response: AxiosResponse) => this.requestFullfilled(response),
                (reason: unknown) => this.requestRejected(reason))
        }
    }

    public clearErrorResponses(): void {
        if (this.errorResponses.size >= 1) {
            console.log("Clearing " + this.errorResponses.size + " error responses")
            this.errorResponses.clear()
            this.successfulRequestCount = 0
            this.stateDidChange()
        }
        this.idlePeriodCount = 0
    }

    public makeExplanationOrSuggestion(explanation: boolean): string {

        let errorCount_request = 0
        let errorCount_429 = 0


        const statusCodes = new Set<number>()
        for (const status of this.errorResponses.values()) {

            // null == the request never got a response at all.
            // See https://axios-http.com/docs/handling_errors

            if (status === null) {
                errorCount_request += 1
            } else if (status == 429) {
                errorCount_429 += 1
            } else {
                statusCodes.add(status)
            }
        }

        let result: string
        const errorCount = this.errorResponses.size
        if (errorCount_429 >= 1) {
            // At least one request failed with http status #429
            result = explanation
                ? "The server is busy (status #429)"
                : "This is transient. Try to reload the page in a few moments."
        } else if (errorCount_request === errorCount) {
            // Failed requests do not have any response from server
            if (this.successfulRequestCount >= 1) {
                // Some requests did succeed => server overload ?
                result = explanation
                    ? "The server is busy"
                    : "This is transient. Try to reload the page in a few moments."
            } else {
                // No request did succeed => internet connection is dead ?
                result = explanation
                    ? "Internet connection issue ?"
                    : "Check your internet connection and reload the page."
            }
        } else {
            // Other cases
            if (statusCodes.size == 1) {
                // All requests returns the same http status
                const statusCode = statusCodes.values().next().value
                result = explanation
                    ? "The server reported an error #" + statusCode
                    : "This might be transient. Try to reload the page in a few moments."
            } else {
                result = explanation
                    ? "The server reported errors"
                    : "This might be transient. Try to reload the page in a few moments."
            }
        }

        return result
    }

    //
    // Private
    //

    private requestIntercepted(value: InternalAxiosRequestConfig): Promise<InternalAxiosRequestConfig> | InternalAxiosRequestConfig {
        this.requestStarted()
        return value
    }

    private requestFullfilled(response: AxiosResponse): Promise<AxiosResponse> {
        if (this.targetAxios === null) {
            throw "AxiosMonitor.targetAxios should not be null : BUG"
        }
        this.requestSucceeded(this.targetAxios.getUri(response.config))
        return Promise.resolve(response)
    }

    private requestRejected(reason: unknown): unknown {
        if (this.targetAxios === null) {
            throw "AxiosMonitor.targetAxios should not be null : BUG"
        }
        // Only axios errors are recorded, and 404s are not — preserved verbatim
        // from before the transport-neutral refactor, including that the 404
        // test reads `request.status` while the banner reads `response.status`.
        const recordable = axios.isAxiosError(reason) && reason.request?.status != 404
        const uri = recordable ? this.targetAxios.getUri(reason.config) : null
        const status = axios.isAxiosError(reason) ? (reason.response?.status ?? null) : null
        this.requestFailed(uri, status)
        return Promise.reject(reason)
    }

    /** The counter bookkeeping every terminal outcome shares. */
    private requestEnded(): void {
        this.activeRequestCount -= 1
        this.idlePeriodCount += this.activeRequestCount == 0 ? +1 : 0
    }

    private stateDidChange(): void {
        this.loading.value = this.activeRequestCount >= 1
        this.initialLoading.value = this.activeRequestCount >= 1 && this.idlePeriodCount == 0
        this.error.value = this.errorResponses.size >= 1
        this.explanation.value = this.makeExplanationOrSuggestion(true)
        this.suggestion.value = this.makeExplanationOrSuggestion(false)
    }
}