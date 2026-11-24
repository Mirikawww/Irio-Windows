package com.irio

import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit

internal object TinyFishSearch {
    const val ENDPOINT = "https://api.search.tinyfish.ai"

    fun search(
        apiKey: String,
        query: String,
        cancellation: ChatRequestCancellation? = null,
        maxResults: Int = SearchProvider.TINYFISH.maxResultsDefault,
        endpoint: String = ENDPOINT,
    ): WebSearchResult {
        val trimmed = query.trim()
        if (trimmed.isBlank()) return WebSearchResult(tr("缺少 query"), succeeded = false)
        if (apiKey.isBlank()) return WebSearchResult(tr("未配置 TinyFish 密钥"), succeeded = false)
        val call = runCatching {
            val url = requireNotNull(endpoint.toHttpUrlOrNull()).newBuilder()
                .addQueryParameter("query", trimmed).build()
            tinyFishClient(30).newCall(Request.Builder().url(url)
                .header("X-API-Key", apiKey.trim()).header("Accept", "application/json").build())
        }.getOrElse { return WebSearchResult(tinyFishConnectionError(it, apiKey), succeeded = false) }
        cancellation?.attach(call)
        return try {
            if (cancellation?.isCancelled() == true) return WebSearchResult(tr("搜索已停止"), succeeded = false)
            call.execute().use { response ->
                val body = response.body.string()
                if (cancellation?.isCancelled() == true) return WebSearchResult(tr("搜索已停止"), succeeded = false)
                if (!response.isSuccessful) {
                    WebSearchResult(tinyFishError(body).ifBlank { tr("搜索失败（HTTP %s）").format(response.code) }, succeeded = false)
                } else {
                    formatResults(body, SearchProvider.TINYFISH.clampMaxResults(maxResults))
                }
            }
        } catch (error: Exception) {
            if (cancellation?.isCancelled() == true) WebSearchResult(tr("搜索已停止"), succeeded = false)
            else WebSearchResult(tinyFishConnectionError(error, apiKey), succeeded = false)
        } finally {
            cancellation?.detach(call)
        }
    }

    private fun formatResults(body: String, maxResults: Int): WebSearchResult {
        val root = runCatching { JSONObject(body) }.getOrNull()
            ?: return WebSearchResult(body.ifBlank { tr("没有搜索结果") }, succeeded = false)
        if (root.has("error")) return WebSearchResult(tinyFishError(body).ifBlank { body }, succeeded = false)
        val returned = root.optJSONArray("results") ?: JSONArray()
        // TinyFish has pagination, not a count parameter. This is the app's local cap.
        val results = JSONArray().apply {
            repeat(minOf(returned.length(), maxResults)) { index ->
                returned.optJSONObject(index)?.let(::put)
            }
        }
        val text = buildString {
            repeat(results.length()) { index ->
                val item = results.optJSONObject(index) ?: return@repeat
                item.optString("title").takeIf { it.isNotBlank() && it != "null" }?.let { append(it).append('\n') }
                item.optString("url").takeIf { it.isNotBlank() && it != "null" }?.let { append(it).append('\n') }
                item.optString("snippet").takeIf { it.isNotBlank() && it != "null" }?.let { append(it).append("\n\n") }
            }
        }.trim()
        val displayContent = JSONObject(root.toString()).put("results", results).toString()
        return WebSearchResult(
            text = text.ifBlank { tr("没有搜索结果") },
            pageCount = results.length(),
            displayContent = displayContent,
        )
    }
}

internal object TinyFishFetch {
    const val ENDPOINT = "https://api.fetch.tinyfish.ai"

    fun fetch(
        apiKey: String,
        url: String,
        cancellation: ChatRequestCancellation? = null,
        endpoint: String = ENDPOINT,
    ): WebSearchResult {
        val target = url.trim()
        val parsed = target.toHttpUrlOrNull()
        if (parsed == null || parsed.username.isNotEmpty() || parsed.password.isNotEmpty()) {
            return WebSearchResult(tr("网页地址必须以 http:// 或 https:// 开头"), succeeded = false)
        }
        if (apiKey.isBlank()) return WebSearchResult(tr("未配置 TinyFish 密钥"), succeeded = false)
        val call = runCatching {
            val payload = JSONObject().put("urls", JSONArray().put(target)).put("format", "markdown")
            // TinyFish allows 110s per URL and recommends >=150s at the client.
            tinyFishClient(150).newCall(Request.Builder().url(endpoint)
                .header("X-API-Key", apiKey.trim()).header("Accept", "application/json")
                .post(payload.toString().toRequestBody("application/json; charset=utf-8".toMediaType())).build())
        }
            .getOrElse { return WebSearchResult(tinyFishConnectionError(it, apiKey), succeeded = false) }
        cancellation?.attach(call)
        return try {
            if (cancellation?.isCancelled() == true) return WebSearchResult(tr("网页读取已停止"), succeeded = false)
            call.execute().use { response ->
                val body = response.body.string()
                if (cancellation?.isCancelled() == true) return WebSearchResult(tr("网页读取已停止"), succeeded = false)
                if (!response.isSuccessful) {
                    return WebSearchResult(tinyFishError(body).ifBlank { tr("网页读取失败（HTTP %s）").format(response.code) }, succeeded = false)
                }
                val root = JSONObject(body)
                val errors = root.optJSONArray("errors")
                val error = (0 until (errors?.length() ?: 0))
                    .asSequence()
                    .mapNotNull { errors?.optJSONObject(it) }
                    .firstOrNull { it.optString("url") == target }
                    ?: errors?.optJSONObject(0)
                if (error != null) {
                    WebSearchResult(tr("网页读取失败（%s）").format(error.optString("error").ifBlank { tr("未知错误") }), succeeded = false)
                } else {
                    val text = (root.optJSONArray("results")?.optJSONObject(0)?.opt("text") as? String).orEmpty()
                    WebSearchResult(text.ifBlank { tr("网页没有可读取的正文") }, succeeded = text.isNotBlank())
                }
            }
        } catch (error: Exception) {
            if (cancellation?.isCancelled() == true) WebSearchResult(tr("网页读取已停止"), succeeded = false)
            else WebSearchResult(tinyFishConnectionError(error, apiKey), succeeded = false)
        } finally {
            cancellation?.detach(call)
        }
    }
}

private fun tinyFishError(body: String): String = runCatching {
    val error = JSONObject(body).opt("error")
    if (error is JSONObject) (error.opt("message") as? String).orEmpty()
        .ifBlank { (error.opt("code") as? String).orEmpty() }
    else (error as? String).orEmpty()
}.getOrDefault("")

private fun tinyFishConnectionError(error: Throwable, apiKey: String): String =
    error.message?.replace(apiKey, "[redacted]")?.replace(apiKey.trim(), "[redacted]")
        ?.takeIf { it.isNotBlank() } ?: tr("无法连接到 TinyFish")

private fun tinyFishClient(readTimeoutSeconds: Long) = IrioHttp.client.newBuilder()
    .connectTimeout(20, TimeUnit.SECONDS)
    .readTimeout(readTimeoutSeconds, TimeUnit.SECONDS)
    // Never forward a provider credential to a redirect target.
    .followRedirects(false)
    .followSslRedirects(false)
    .build()
