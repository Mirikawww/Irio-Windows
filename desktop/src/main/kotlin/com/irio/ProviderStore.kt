package com.irio

import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.toComposeImageBitmap
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.nio.file.Files
import java.nio.file.attribute.PosixFilePermission
import java.security.SecureRandom
import java.util.Base64
import java.io.DataOutputStream
import java.util.UUID
import javax.crypto.Cipher
import javax.swing.SwingUtilities
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

enum class ProviderProtocol(val label: String, val defaultEndpoint: String) {
    CHAT_COMPLETIONS("OpenAI Chat Completions", "https://api.openai.com/v1"),
    RESPONSES("OpenAI Responses", "https://api.openai.com/v1"),
    ANTHROPIC("Anthropic Messages", "https://api.anthropic.com"),
    GEMINI("Google Gemini generateContent API", "https://generativelanguage.googleapis.com/v1beta"),
    GEMINI_INTERACTIONS("Google Gemini Interactions API", "https://generativelanguage.googleapis.com/v1beta"),
    MINIMAX_VIDEO("MiniMax Video Generation V2", "https://api.minimax.io"),
}

internal val ProviderProtocol.isGoogleGemini: Boolean
    get() = this == ProviderProtocol.GEMINI || this == ProviderProtocol.GEMINI_INTERACTIONS

enum class ReasoningEffort(val label: String, val apiValue: String?) {
    OFF("关闭", "none"),
    AUTO("自动", null), // 仅用于协议内部默认处理，不能作为用户设置保存。
    MINIMAL("极低", "minimal"),
    LOW("低", "low"),
    MEDIUM("中", "medium"),
    HIGH("高", "high"),
    XHIGH("极高", "xhigh"),
    MAX("超高", "max"),
    ULTRA("极致", "ultra"),
}

data class ProviderConfig(
    val id: String,
    val name: String,
    val endpointUrl: String,
    val apiKey: String,
    val protocol: ProviderProtocol = ProviderProtocol.CHAT_COMPLETIONS,
    val models: List<String> = emptyList(),
    val disabledModels: Set<String> = emptySet(),
    val enabled: Boolean = true,
    val selectedModel: String = "",
    val customHeaders: List<ProviderHeader> = emptyList(),
    val customModels: List<String> = emptyList(),
)

data class ModelFetchResult(
    val models: List<String> = emptyList(),
    val error: String? = null,
)

/** 提供商详情里关掉的模型不进任何模型菜单。缺省集合表示全部开启。 */
fun ProviderConfig.enabledModels(): List<String> = models.filter { it !in disabledModels }

internal fun ProviderConfig.withRefreshedModels(remote: List<String>): ProviderConfig =
    copy(models = (remote + customModels).distinct())

internal fun customModelIds(input: String): List<String> =
    input.lineSequence().map(String::trim).filter(String::isNotEmpty).toList()

internal fun customModelIdError(input: String, existing: List<String>): String? {
    val ids = customModelIds(input)
    if (ids.isEmpty()) return "模型 ID 不能为空"
    val seen = existing.toMutableSet()
    for (id in ids) {
        if (id.any { it.isWhitespace() || it.isISOControl() }) return "模型 ID 不能包含空白字符"
        if (!seen.add(id)) return "模型 ID 已存在"
    }
    return null
}

/** 更新列表不代表选择模型；仅唯一且开启的当前提供商允许补选被删除的模型。 */
internal fun selectedModelAfterProviderSave(
    providers: List<ProviderConfig>,
    activeProviderId: String,
    config: ProviderConfig,
): String {
    if (config.selectedModel.isNotBlank() && config.selectedModel in config.models) return config.selectedModel
    val previous = providers.firstOrNull { it.id == config.id }
    val initialSelection = previous == null && config.enabled
    val removedActiveSelection = providers.size == 1 && config.enabled && activeProviderId == config.id &&
        previous != null && previous.selectedModel.isNotBlank() &&
        config.selectedModel == previous.selectedModel && previous.selectedModel in previous.models &&
        previous.selectedModel !in config.models
    return if (initialSelection || removedActiveSelection) config.enabledModels().firstOrNull().orEmpty() else ""
}

enum class ModelDiffKind { Added, Unchanged, Removed }

data class ModelDiffEntry(
    val model: String,
    val kind: ModelDiffKind,
)

/** 一次刷新相对刷新前列表的差。详情页只放在内存里，离开页面即丢。 */
data class ModelRefreshDiff(
    val added: Set<String> = emptySet(),
    val removed: List<String> = emptyList(),
)

fun modelRefreshDiff(previous: List<String>, next: List<String>): ModelRefreshDiff {
    val previousSet = previous.toSet()
    val nextSet = next.toSet()
    return ModelRefreshDiff(
        added = next.filterTo(linkedSetOf()) { it !in previousSet },
        removed = previous.filter { it !in nextSet },
    )
}

/** 新增保持拉取顺序并排到最前，未变的留在中间，消失的保持原顺序排到最后。 */
fun modelDiffRows(
    current: List<String>,
    diff: ModelRefreshDiff,
    showRemoved: Boolean = true,
): List<ModelDiffEntry> {
    val added = ArrayList<ModelDiffEntry>(diff.added.size)
    val unchanged = ArrayList<ModelDiffEntry>(current.size)
    for (model in current) {
        if (model in diff.added) added += ModelDiffEntry(model, ModelDiffKind.Added)
        else unchanged += ModelDiffEntry(model, ModelDiffKind.Unchanged)
    }
    return added + unchanged + if (showRemoved) {
        diff.removed.map { ModelDiffEntry(it, ModelDiffKind.Removed) }
    } else {
        emptyList()
    }
}

object ProviderStore {
    private const val PROVIDERS = "providers"
    private const val ACTIVE_ID = "active_id"
    private const val LAST_CHAT_MODEL = "last_chat_model"
    private const val REASONING_EFFORT = "reasoning_effort"
    private const val FAST_MODE = "fast_mode"
    private const val MERGE_MODELS = "merge_models"
    private const val TEX_SCALE = "tex_scale"
    private const val MODELS_DEV_CATALOG = "models_dev_catalog"
    private const val MODELS_DEV_REASONING = "models_dev_reasoning"

    private val listeners = mutableListOf<() -> Unit>()

    fun addChangeListener(listener: () -> Unit) {
        synchronized(listeners) { listeners.add(listener) }
    }

    fun removeChangeListener(listener: () -> Unit) {
        synchronized(listeners) { listeners.remove(listener) }
    }

    private fun notifyChanged() {
        val snapshot = synchronized(listeners) { listeners.toList() }
        val dispatch = { snapshot.forEach { it() } }
        if (SwingUtilities.isEventDispatchThread()) dispatch() else SwingUtilities.invokeLater(dispatch)
    }

    fun loadProviders(): List<ProviderConfig> {
        val root = loadRoot()
        val array = root.optJSONArray(PROVIDERS) ?: JSONArray()
        return buildList {
            for (index in 0 until array.length()) {
                val item = array.optJSONObject(index) ?: continue
                val apiKey = decrypt(item.optString("encrypted_key")) ?: continue
                val protocol = runCatching {
                    ProviderProtocol.valueOf(item.optString("protocol"))
                }.getOrDefault(ProviderProtocol.CHAT_COMPLETIONS)
                val customModels = stringList(item.optJSONArray("custom_models")).distinct()
                val models = (stringList(item.optJSONArray("models")) + customModels).distinct()
                val disabled = stringList(item.optJSONArray("disabled_models")).filter { it in models }.toSet()
                val selected = item.optString("selected_model").takeIf { it in models }.orEmpty()
                val headers = runCatching {
                    if (item.has("encrypted_headers")) {
                        val rawHeaders = requireNotNull(decrypt(item.getString("encrypted_headers")))
                        providerHeadersFromJson(JSONArray(rawHeaders))
                    } else emptyList()
                }.getOrNull() ?: continue
                add(
                    ProviderConfig(
                        id = item.optString("id").ifBlank { UUID.randomUUID().toString() },
                        name = item.optString("name"),
                        endpointUrl = item.optString("endpoint"),
                        apiKey = apiKey,
                        customHeaders = headers,
                        protocol = protocol,
                        models = models,
                        customModels = customModels,
                        disabledModels = disabled,
                        enabled = item.optBoolean("enabled", true),
                        selectedModel = selected,
                    )
                )
            }
        }
    }

    fun loadProvider(id: String? = null): ProviderConfig? {
        val providers = loadProviders()
        val targetId = id ?: loadActiveProviderId()
        return providers.firstOrNull { it.id == targetId } ?: providers.firstOrNull()
    }

    fun loadActiveProviderId(): String {
        val ids = loadProviders().map { it.id }
        val saved = loadRoot().optString(ACTIVE_ID).takeIf { it.isNotBlank() }
        return saved?.takeIf { it in ids } ?: ids.firstOrNull().orEmpty()
    }

    fun saveActiveProviderId(id: String) {
        val root = loadRoot()
        root.put(ACTIVE_ID, id)
        persistRoot(root)
    }

    /** 最近一次选中的「非图片」对话模型 id；标题生成在当前模型是图片模型时用它。 */
    fun loadLastChatModel(): String = loadRoot().optString(LAST_CHAT_MODEL)

    fun saveLastChatModel(model: String) {
        val root = loadRoot()
        root.put(LAST_CHAT_MODEL, model)
        persistRoot(root)
    }

    fun saveProvider(config: ProviderConfig) {
        val providers = loadProviders().toMutableList()
        val activeId = loadActiveProviderId()
        val index = providers.indexOfFirst { it.id == config.id }
        val selected = selectedModelAfterProviderSave(providers, activeId, config)
        val disabled = config.disabledModels.intersect(config.models.toSet())
        val stored = config.copy(selectedModel = selected, disabledModels = disabled)
        if (index >= 0) providers[index] = stored else providers.add(stored)
        persist(providers, activeId)
    }

    /** Validate the whole newline-separated batch before saving; no discovery or selection change. */
    fun addCustomModel(providerId: String, input: String): String? {
        val current = loadProviders().firstOrNull { it.id == providerId }
            ?: return "找不到这个提供商"
        customModelIdError(input, current.models)?.let { return it }
        val ids = customModelIds(input)
        saveProvider(current.copy(models = current.models + ids, customModels = current.customModels + ids,
            disabledModels = current.disabledModels - ids.toSet()))
        return null
    }

    /** Refuse to remove discovered-only models through the manual model action. */
    fun deleteCustomModel(providerId: String, model: String): Boolean {
        val current = loadProviders().firstOrNull { it.id == providerId } ?: return false
        if (model !in current.customModels) return false
        saveProvider(current.copy(
            models = current.models - model,
            customModels = current.customModels - model,
            disabledModels = current.disabledModels - model,
        ))
        return true
    }

    fun saveDisabledModels(providerId: String, disabled: Set<String>) {
        val root = loadRoot()
        val array = root.optJSONArray(PROVIDERS) ?: return
        var found = false
        for (index in 0 until array.length()) {
            val item = array.optJSONObject(index) ?: continue
            if (item.optString("id") != providerId) continue
            val known = stringList(item.optJSONArray("models")).toSet()
            item.put("disabled_models", JSONArray().apply { disabled.filter { it in known }.forEach(::put) })
            found = true
            break
        }
        if (!found) return
        root.put(PROVIDERS, array)
        persistRoot(root)
    }

    fun saveProviderEnabled(providerId: String, enabled: Boolean) {
        val root = loadRoot()
        val array = root.optJSONArray(PROVIDERS) ?: return
        var found = false
        for (index in 0 until array.length()) {
            val item = array.optJSONObject(index) ?: continue
            if (item.optString("id") != providerId) continue
            item.put("enabled", enabled)
            found = true
            break
        }
        if (!found) return
        root.put(PROVIDERS, array)
        persistRoot(root)
    }

    fun deleteProvider(id: String) {
        val remaining = loadProviders().filterNot { it.id == id }
        val active = loadActiveProviderId().takeIf { it != id && remaining.any { provider -> provider.id == it } }
            ?: remaining.firstOrNull()?.id.orEmpty()
        persist(remaining, active)
    }

    fun saveSelectedModel(model: String, providerId: String? = null) {
        val provider = loadProvider(providerId) ?: return
        if (model !in provider.models) return
        saveProvider(provider.copy(selectedModel = model))
    }

    fun loadReasoningEffort(): ReasoningEffort {
        val saved = loadRoot().optString(REASONING_EFFORT).takeIf { it.isNotBlank() }
        return saved?.let { runCatching { ReasoningEffort.valueOf(it) }.getOrNull() }
            ?: ReasoningEffort.OFF
    }

    fun saveReasoningEffort(effort: ReasoningEffort) {
        val root = loadRoot()
        root.put(REASONING_EFFORT, effort.name)
        persistRoot(root)
    }

    fun loadFastMode(): Boolean = loadRoot().optBoolean(FAST_MODE, false)

    fun saveFastMode(enabled: Boolean) {
        val root = loadRoot()
        root.put(FAST_MODE, enabled)
        persistRoot(root)
    }

    fun loadMergeModels(): Boolean = loadRoot().optBoolean(MERGE_MODELS, true)

    fun saveMergeModels(enabled: Boolean) {
        val root = loadRoot()
        root.put(MERGE_MODELS, enabled)
        persistRoot(root)
    }

    fun loadTexScale(): Float =
        loadRoot().optDouble(TEX_SCALE, 1.0).toFloat().coerceIn(0.6f, 1.6f)

    fun saveTexScale(scale: Float) {
        val root = loadRoot()
        root.put(TEX_SCALE, scale.toDouble().coerceIn(0.6, 1.6))
        persistRoot(root)
    }

    /** OpenRouter 显示名。默认打开，和 Android 的偏好默认值一致。 */
    fun loadModelsDevCatalog(): Boolean = loadRoot().optBoolean(MODELS_DEV_CATALOG, true)

    fun saveModelsDevCatalog(enabled: Boolean) {
        val root = loadRoot()
        root.put(MODELS_DEV_CATALOG, enabled)
        persistRoot(root)
    }

    /** OpenRouter 思考档位。默认关闭，未打开时不按目录限制档位。 */
    fun loadModelsDevReasoning(): Boolean = loadRoot().optBoolean(MODELS_DEV_REASONING, false)

    fun saveModelsDevReasoning(enabled: Boolean) {
        val root = loadRoot()
        root.put(MODELS_DEV_REASONING, enabled)
        persistRoot(root)
    }

    private fun persist(providers: List<ProviderConfig>, activeId: String) {
        val array = JSONArray().apply {
            providers.forEach { provider ->
                put(
                    JSONObject().apply {
                        put("id", provider.id)
                        put("name", provider.name)
                        put("endpoint", provider.endpointUrl)
                        put("encrypted_key", encrypt(provider.apiKey))
                        put("encrypted_headers", encrypt(providerHeadersJson(provider.customHeaders).toString()))
                        put("protocol", provider.protocol.name)
                        put("models", JSONArray().apply { provider.models.forEach(::put) })
                        put("custom_models", JSONArray().apply { provider.customModels.forEach(::put) })
                        put("disabled_models", JSONArray().apply { provider.disabledModels.forEach(::put) })
                        put("enabled", provider.enabled)
                        put("selected_model", provider.selectedModel)
                    }
                )
            }
        }
        val root = loadRoot()
        root.put(PROVIDERS, array)
        root.put(ACTIVE_ID, activeId)
        persistRoot(root)
    }

    private fun loadRoot(): JSONObject {
        val file = AppPaths.providersFile
        if (!file.exists()) return JSONObject()
        return runCatching { JSONObject(file.readText()) }.getOrDefault(JSONObject())
    }

    private fun persistRoot(root: JSONObject) {
        AppPaths.providersFile.writeText(root.toString())
        notifyChanged()
    }

    fun snapshot(): JSONObject {
        return JSONObject().apply {
            put(
                "providers",
                JSONArray().apply {
                    loadProviders().forEach { provider ->
                        put(
                            JSONObject().apply {
                                put("id", provider.id)
                                put("name", provider.name)
                                put("endpoint", provider.endpointUrl)
                                put("apiKey", provider.apiKey)
                                put("customHeaders", providerHeadersJson(provider.customHeaders))
                                put("protocol", provider.protocol.name)
                                put("models", JSONArray().apply { provider.models.forEach(::put) })
                                put("custom_models", JSONArray().apply { provider.customModels.forEach(::put) })
                                put("disabled_models", JSONArray().apply { provider.disabledModels.forEach(::put) })
                                put("enabled", provider.enabled)
                                put("selected_model", provider.selectedModel)
                            }
                        )
                    }
                }
            )
            put("activeId", loadActiveProviderId())
            put("reasoning", loadReasoningEffort().name)
            put("fastMode", loadFastMode())
        }
    }

    fun applySnapshot(json: JSONObject, overwrite: Boolean) {
        val incoming = parseSnapshotProviders(json)
        if (incoming.isEmpty() && json.optJSONArray("providers")?.length() ?: 0 > 0) return
        if (overwrite) {
            persist(incoming, json.optString("activeId"))
            json.optString("reasoning").takeIf { it.isNotBlank() }?.let { name ->
                runCatching { ReasoningEffort.valueOf(name) }.getOrNull()?.let { saveReasoningEffort(it) }
            }
            if (json.has("fastMode")) saveFastMode(json.optBoolean("fastMode"))
        } else {
            val local = loadProviders().toMutableList()
            incoming.forEach { remote ->
                if (local.none { it.id == remote.id }) local.add(remote)
            }
            persist(local, loadActiveProviderId())
        }
    }

    private fun parseSnapshotProviders(json: JSONObject): List<ProviderConfig> {
        val array = json.optJSONArray("providers") ?: JSONArray()
        return buildList {
            for (index in 0 until array.length()) {
                val item = array.optJSONObject(index) ?: continue
                val apiKey = item.optString("apiKey")
                val protocol = runCatching {
                    ProviderProtocol.valueOf(item.optString("protocol"))
                }.getOrDefault(ProviderProtocol.CHAT_COMPLETIONS)
                val customModels = stringList(item.optJSONArray("custom_models")).distinct()
                val models = (stringList(item.optJSONArray("models")) + customModels).distinct()
                val disabled = stringList(item.optJSONArray("disabled_models")).filter { it in models }.toSet()
                val selected = item.optString("selected_model").takeIf { it in models }.orEmpty()
                val headers = runCatching {
                    providerHeadersFromJson(if (item.has("customHeaders")) item.getJSONArray("customHeaders") else null)
                }.getOrNull() ?: continue
                add(
                    ProviderConfig(
                        id = item.optString("id").ifBlank { UUID.randomUUID().toString() },
                        name = item.optString("name"),
                        endpointUrl = item.optString("endpoint"),
                        apiKey = apiKey,
                        customHeaders = headers,
                        protocol = protocol,
                        models = models,
                        customModels = customModels,
                        disabledModels = disabled,
                        enabled = item.optBoolean("enabled", true),
                        selectedModel = selected,
                    )
                )
            }
        }
    }

    private fun stringList(array: JSONArray?): List<String> {
        if (array == null) return emptyList()
        return buildList {
            for (index in 0 until array.length()) {
                array.optString(index).takeIf(String::isNotBlank)?.let(::add)
            }
        }
    }

    private fun secretKey(): SecretKey {
        val file = AppPaths.keyFile
        if (file.exists()) {
            return SecretKeySpec(file.readBytes(), "AES")
        }
        val generator = KeyGenerator.getInstance("AES")
        generator.init(256, SecureRandom())
        val key = generator.generateKey()
        file.parentFile.mkdirs()
        file.writeBytes(key.encoded)
        runCatching {
            Files.setPosixFilePermissions(
                file.toPath(),
                setOf(PosixFilePermission.OWNER_READ, PosixFilePermission.OWNER_WRITE),
            )
        }
        return key
    }

    private fun encrypt(value: String): String {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, secretKey())
        val iv = Base64.getEncoder().encodeToString(cipher.iv)
        val payload = Base64.getEncoder().encodeToString(cipher.doFinal(value.toByteArray()))
        return "$iv:$payload"
    }

    private fun decrypt(value: String): String? = runCatching {
        val (iv, payload) = value.split(':', limit = 2)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(
            Cipher.DECRYPT_MODE,
            secretKey(),
            GCMParameterSpec(128, Base64.getDecoder().decode(iv))
        )
        String(cipher.doFinal(Base64.getDecoder().decode(payload)))
    }.getOrNull()
}

data class ImageGenResult(
    val attachment: ChatAttachment? = null,
    val revisedPrompt: String = "",
    val error: String? = null,
)

object ProviderApi {
    fun fetchModels(config: ProviderConfig): ModelFetchResult {
        if (config.protocol == ProviderProtocol.MINIMAX_VIDEO) return ModelFetchResult(VideoGenerationOptions.models)
        if (config.protocol.isGoogleGemini) return fetchGeminiModels(config)
        val connection = runCatching {
            URL(modelsUrl(config.endpointUrl, config.protocol)).openConnection() as HttpURLConnection
        }.getOrElse { return ModelFetchResult(error = tr("端点 URL 无效")) }

        return try {
            connection.requestMethod = "GET"
            connection.connectTimeout = 15_000
            connection.readTimeout = 20_000
            connection.setRequestProperty("Accept", "application/json")
            applyAuth(connection, config)
            val status = connection.responseCode
            val stream = if (status in 200..299) connection.inputStream else connection.errorStream
            val body = stream?.bufferedReader()?.use { it.readText() }.orEmpty()
            if (status !in 200..299) {
                ModelFetchResult(error = apiError(body).ifBlank { tr("获取模型失败（HTTP %s）").format(status) })
            } else {
                val models = parseModels(body)
                if (models.isEmpty()) ModelFetchResult(error = tr("端点没有返回可用模型"))
                else ModelFetchResult(models = models)
            }
        } catch (error: Exception) {
            ModelFetchResult(error = error.message ?: tr("无法连接到端点"))
        } finally {
            connection.disconnect()
        }
    }

    private fun fetchGeminiModels(config: ProviderConfig): ModelFetchResult = runCatching {
            val models = linkedSetOf<String>()
            val seenTokens = mutableSetOf<String>()
            var pageToken = ""
            do {
                val base = ProviderEndpoints.geminiBase(config.endpointUrl).trimEnd('/') + "/models"
                val pageUrl = if (pageToken.isBlank()) {
                    base
                } else {
                    base + "?pageToken=" + java.net.URLEncoder.encode(pageToken, Charsets.UTF_8)
                }
                val connection = URL(pageUrl).openConnection() as HttpURLConnection
                val root = try {
                    connection.requestMethod = "GET"
                    connection.connectTimeout = 15_000
                    connection.readTimeout = 20_000
                    connection.setRequestProperty("Accept", "application/json")
                    applyAuth(connection, config)
                    val status = connection.responseCode
                    val body = (if (status in 200..299) connection.inputStream else connection.errorStream)
                        ?.bufferedReader()?.use { it.readText() }.orEmpty()
                    if (status !in 200..299) {
                        return ModelFetchResult(error = apiError(body).ifBlank { tr("获取模型失败（HTTP %s）").format(status) })
                    }
                    JSONObject(body)
                } finally {
                    connection.disconnect()
                }
                val items = root.optJSONArray("models") ?: JSONArray()
                for (index in 0 until items.length()) {
                    val item = items.optJSONObject(index) ?: continue
                    val methods = item.optJSONArray("supportedGenerationMethods")
                    val supportedMethods = (0 until (methods?.length() ?: 0)).map { methods!!.optString(it) }.toSet()
                    val supportsProtocol = if (config.protocol == ProviderProtocol.GEMINI_INTERACTIONS) {
                        methods == null || methods.length() == 0 || supportedMethods.any {
                            it in setOf("generateContent", "interactions", "interactions.create")
                        }
                    } else {
                        "generateContent" in supportedMethods
                    }
                    if (!supportsProtocol) continue
                    val name = item.optString("name").removePrefix("models/")
                    if (name.isNotBlank()) models += name
                }
                pageToken = root.optString("nextPageToken")
                if (pageToken.isNotBlank() && !seenTokens.add(pageToken)) break
            } while (pageToken.isNotBlank())
            if (models.isEmpty()) ModelFetchResult(error = tr("端点没有返回可用模型"))
            else ModelFetchResult(models = models.toList())
            }.getOrElse { ModelFetchResult(error = it.message ?: tr("无法连接到端点")) }

            private fun parseModels(body: String): List<String> {
        val root = JSONObject(body)
        val data = root.optJSONArray("data") ?: root.optJSONArray("models") ?: JSONArray()
        return buildList {
            for (index in 0 until data.length()) {
                val item = data.optJSONObject(index)
                val id = item?.optString("id") ?: data.optString(index)
                id.takeIf(String::isNotBlank)?.let(::add)
            }
        }.distinct().sorted()
    }

    private fun apiError(body: String): String = runCatching {
        val response = JSONObject(body)
        when (val error = response.opt("error")) {
            is JSONObject -> error.optString("message")
            is String -> error
            null -> response.optString("message")
            else -> response.optString("message")
        }
    }.getOrDefault("")

    private fun modelsUrl(endpointUrl: String, protocol: ProviderProtocol): String {
        val clean = endpointUrl.trim().trimEnd('/')
        val base = when {
            clean.endsWith("/chat/completions") -> clean.removeSuffix("/chat/completions")
            clean.endsWith("/responses") -> clean.removeSuffix("/responses")
            clean.endsWith("/messages") -> clean.removeSuffix("/messages")
            clean.endsWith("/models") -> clean.removeSuffix("/models")
            else -> clean
        }.trimEnd('/')
        return if (protocol == ProviderProtocol.ANTHROPIC && !base.endsWith("/v1")) {
            "$base/v1/models"
        } else {
            "$base/models"
        }
    }

    /** 多轮生图上下文：上一轮的 prompt 与生成图（Images API 无状态，需回传参考）。 */
    data class ImageGenContext(
        val previousPrompt: String,
        val previousImages: List<ChatAttachment>,
        val referenceImages: List<ChatAttachment> = emptyList(),
    )

    /** OpenAI Images API 生成图片；成功返回落盘后的附件。
     *  [context] 非空时优先走 /images/edits 把上轮图回传作参考；端点不支持时回落 generations 并把
     *  上轮 prompt 拼进文本（模型至少能读到历史语义）。 */
    fun generateImage(
        config: ProviderConfig,
        model: String,
        prompt: String,
        context: ImageGenContext? = null,
        cancellation: ChatRequestCancellation? = null,
        options: ImageGenerationOptions = ImageGenerationOptions(),
        streaming: Boolean = false,
        onPreview: (ImageBitmap) -> Unit = {},
    ): ImageGenResult {
        if (cancellation?.isCancelled() == true) return ImageGenResult(error = tr("图片生成已停止"))
        if (config.protocol.isGoogleGemini) {
            return generateImagePlain(config, model, prompt, cancellation, options, false, onPreview, context)
        }
        if (context != null && (context.referenceImages.isNotEmpty() || context.previousImages.isNotEmpty())) {
            val edited = runCatching { generateImageWithEdits(config, model, prompt, context, cancellation, options, streaming, onPreview) }.getOrNull()
            if (edited != null) return edited
            if (context.referenceImages.isNotEmpty()) {
                return ImageGenResult(error = tr("图片端点不支持上传参考图"))
            }
            // edits 不可用时回落到上轮提示词，显式上传的参考图不能静默丢弃。
            val combined = buildString {
                append(tr("上一次生成请求："))
                append(context.previousPrompt.trim())
                append(tr("。参考图即上一轮的生成结果。本次要求："))
                append(prompt.trim())
            }
            return generateImagePlain(config, model, combined, cancellation, options, streaming, onPreview)
        }
        return generateImagePlain(config, model, prompt, cancellation, options, streaming, onPreview)
    }

    internal fun imageRequestBody(
        config: ProviderConfig,
        model: String,
        prompt: String,
        context: ImageGenContext? = null,
        options: ImageGenerationOptions? = null,
        streaming: Boolean = false,
    ): JSONObject {
        val messages = buildList {
            if (context != null && context.previousImages.isNotEmpty()) {
                add(ChatRequestMessage("user", context.previousPrompt))
                add(ChatRequestMessage("assistant", attachments = context.previousImages))
            }
            add(ChatRequestMessage("user", prompt, attachments = context?.referenceImages.orEmpty()))
        }
        return when (config.protocol) {
            ProviderProtocol.GEMINI_INTERACTIONS -> GeminiInteractionsProtocol.requestBody(model, messages, null).apply {
                if (options == null) put("response_modalities", JSONArray().put("IMAGE"))
                else put("response_format", JSONObject().put("type", "image").put("image_size", options.resolution.label).apply {
                    options.aspectRatio?.let { put("aspect_ratio", it.label) }
                })
            }
            ProviderProtocol.GEMINI -> GeminiProtocol.requestBody(messages, null).put("generationConfig", JSONObject()
                .put("responseModalities", JSONArray().put("TEXT").put("IMAGE")).apply {
                    if (options != null) put("imageConfig", JSONObject().put("imageSize", options.resolution.label).apply {
                        options.aspectRatio?.let { put("aspectRatio", it.label) }
                    })
                })
            else -> JSONObject().put("model", model).put("prompt", prompt).put("n", 1).put("stream", streaming).apply {
                if (streaming) put("partial_images", 3)
                (options?.openAiFields() ?: mapOf("size" to "1024x1024")).forEach { (name, value) -> put(name, value) }
            }
        }
    }

    private fun generateImagePlain(
        config: ProviderConfig,
        model: String,
        prompt: String,
        cancellation: ChatRequestCancellation?,
        options: ImageGenerationOptions,
        streaming: Boolean,
        onPreview: (ImageBitmap) -> Unit,
        context: ImageGenContext? = null,
    ): ImageGenResult {
        val connection = runCatching {
            val endpoint = if (config.protocol.isGoogleGemini) ProviderEndpoints.chatUrl(config, model, streaming = false)
                else imagesUrl(config.endpointUrl)
            URL(endpoint).openConnection() as HttpURLConnection
        }.getOrElse { return ImageGenResult(error = tr("端点 URL 无效")) }
        cancellation?.attach(connection)

        return try {
            if (cancellation?.isCancelled() == true) return ImageGenResult(error = tr("图片生成已停止"))
            connection.requestMethod = "POST"
            connection.connectTimeout = 30_000
            connection.readTimeout = 300_000
            connection.doOutput = true
            connection.setRequestProperty("Content-Type", "application/json; charset=utf-8")
            connection.setRequestProperty("Accept", if (streaming) "text/event-stream, application/json" else "application/json")
            applyAuth(connection, config)
            connection.outputStream.use { output ->
                if (cancellation?.isCancelled() == true) return ImageGenResult(error = tr("图片生成已停止"))
                output.write(
                    imageRequestBody(config, model, prompt, context, options, streaming).toString().toByteArray(Charsets.UTF_8),
                )
            }
            val status = connection.responseCode
            if (cancellation?.isCancelled() == true) return ImageGenResult(error = tr("图片生成已停止"))
            if (status in 200..299 && connection.contentType.orEmpty().contains("text/event-stream", ignoreCase = true)) {
                return readImageStream(connection, config, cancellation, onPreview)
            }
            val stream = if (status in 200..299) connection.inputStream else connection.errorStream
            val body = stream?.bufferedReader()?.use { it.readText() }.orEmpty()
            if (cancellation?.isCancelled() == true) return ImageGenResult(error = tr("图片生成已停止"))
            if (status !in 200..299) {
                ImageGenResult(error = apiError(body).ifBlank { tr("图片生成失败（HTTP %s）").format(status) })
            } else {
                if (config.protocol.isGoogleGemini) {
                    val parsed = if (config.protocol == ProviderProtocol.GEMINI_INTERACTIONS) GeminiInteractionsProtocol.parseResponse(body)
                        else GeminiProtocol.parse(body)
                    val image = parsed?.attachments?.firstOrNull { it.isImage }
                    if (image != null) ImageGenResult(attachment = image)
                    else ImageGenResult(error = parsed?.error ?: tr("图片端点没有返回图片"))
                } else parseImageResponse(body, config, cancellation)
                    ?: ImageGenResult(error = tr("图片端点没有返回图片"))
            }
        } catch (error: Exception) {
            if (cancellation?.isCancelled() == true) ImageGenResult(error = tr("图片生成已停止"))
            else ImageGenResult(error = error.message ?: tr("无法连接到图片端点"))
        } finally {
            cancellation?.detach(connection)
            connection.disconnect()
        }
    }

    /** /v1/images/edits multipart：上轮图作 image[] 输入，本轮 prompt 作指令。端点不支持时返回 null。 */
    private fun generateImageWithEdits(
        config: ProviderConfig,
        model: String,
        prompt: String,
        context: ImageGenContext,
        cancellation: ChatRequestCancellation?,
        options: ImageGenerationOptions,
        streaming: Boolean,
        onPreview: (ImageBitmap) -> Unit,
    ): ImageGenResult? {
        val connection = runCatching {
            URL(imagesEditsUrl(config.endpointUrl)).openConnection() as HttpURLConnection
        }.getOrNull() ?: return null
        cancellation?.attach(connection)
        val boundary = "irio-${UUID.randomUUID()}"
        return try {
            if (cancellation?.isCancelled() == true) return ImageGenResult(error = tr("图片生成已停止"))
            connection.requestMethod = "POST"
            connection.connectTimeout = 30_000
            connection.readTimeout = 300_000
            connection.doOutput = true
            connection.setRequestProperty("Content-Type", "multipart/form-data; boundary=$boundary")
            connection.setRequestProperty("Accept", if (streaming) "text/event-stream, application/json" else "application/json")
            applyAuth(connection, config)
            DataOutputStream(connection.outputStream).use { output ->
                if (cancellation?.isCancelled() == true) return ImageGenResult(error = tr("图片生成已停止"))
                fun field(name: String, value: String) {
                    output.writeBytes("--$boundary\r\n")
                    output.writeBytes("Content-Disposition: form-data; name=\"$name\"\r\n\r\n")
                    output.write(value.toByteArray(Charsets.UTF_8))
                    output.writeBytes("\r\n")
                }
                field("model", model)
                field("prompt", prompt)
                field("n", "1")
                field("stream", streaming.toString())
                if (streaming) field("partial_images", "3")
                options.openAiFields().forEach { (key, value) -> field(key, value) }
                (context.referenceImages + context.previousImages).distinctBy { it.filePath }.forEach { image ->
                    val file = File(image.filePath)
                    if (!file.exists()) return@forEach
                    output.writeBytes("--$boundary\r\n")
                    output.writeBytes(
                        "Content-Disposition: form-data; name=\"image[]\"; filename=\"${image.name.ifBlank { "previous.png" }}\"\r\n",
                    )
                    output.writeBytes("Content-Type: ${image.mimeType.ifBlank { "image/png" }}\r\n\r\n")
                    file.inputStream().use { it.copyTo(output) }
                    output.writeBytes("\r\n")
                }
                output.writeBytes("--$boundary--\r\n")
            }
            val status = connection.responseCode
            if (cancellation?.isCancelled() == true) return ImageGenResult(error = tr("图片生成已停止"))
            if (status in 200..299 && connection.contentType.orEmpty().contains("text/event-stream", ignoreCase = true)) {
                return readImageStream(connection, config, cancellation, onPreview)
            }
            val stream = if (status in 200..299) connection.inputStream else connection.errorStream
            val body = stream?.bufferedReader()?.use { it.readText() }.orEmpty()
            if (cancellation?.isCancelled() == true) return ImageGenResult(error = tr("图片生成已停止"))
            when {
                status in 200..299 -> parseImageResponse(body, config, cancellation)
                    ?: ImageGenResult(error = tr("图片端点没有返回图片"))
                // 端点不支持 edits（路由不存在/方法不允许/类型不收）→ 让调用方回落 generations
                status == 404 || status == 405 || status == 415 -> null
                else -> ImageGenResult(error = apiError(body).ifBlank { tr("图片生成失败（HTTP %s）").format(status) })
            }
        } catch (error: Exception) {
            if (cancellation?.isCancelled() == true) ImageGenResult(error = tr("图片生成已停止"))
            else null
        } finally {
            cancellation?.detach(connection)
            connection.disconnect()
        }
    }

    private fun imagesEditsUrl(endpointUrl: String): String =
        imagesUrl(endpointUrl).removeSuffix("/generations") + "/edits"

    private fun imagesUrl(endpointUrl: String): String {
        val clean = endpointUrl.trim().trimEnd('/')
        val base = when {
            clean.endsWith("/chat/completions") -> clean.removeSuffix("/chat/completions")
            clean.endsWith("/responses") -> clean.removeSuffix("/responses")
            clean.endsWith("/messages") -> clean.removeSuffix("/messages")
            clean.endsWith("/models") -> clean.removeSuffix("/models")
            clean.endsWith("/images/generations") -> clean.removeSuffix("/images/generations")
            else -> clean
        }.trimEnd('/')
        return "$base/images/generations"
    }

    private fun readImageStream(
        connection: HttpURLConnection,
        config: ProviderConfig,
        cancellation: ChatRequestCancellation?,
        onPreview: (ImageBitmap) -> Unit,
    ): ImageGenResult {
        var finished: ImageGenResult? = null
        connection.inputStream.bufferedReader().use { reader ->
            readImageSse(reader, { cancellation?.isCancelled() == true }) { payload, event ->
                if (payload == "[DONE]") return@readImageSse true
                val item = runCatching { JSONObject(payload) }.getOrNull() ?: return@readImageSse false
                val type = item.optString("type").ifBlank { event }
                when {
                    item.has("error") -> finished = ImageGenResult(error = apiError(payload).ifBlank { tr("图片生成失败") })
                    type.endsWith(".partial_image") -> {
                        runCatching {
                            val bytes = Base64.getDecoder().decode(item.optString("b64_json"))
                            org.jetbrains.skia.Image.makeFromEncoded(bytes).use { it.toComposeImageBitmap() }
                        }.getOrNull()?.let(onPreview)
                    }
                    type.endsWith(".completed") -> {
                        finished = parseImageResponse(JSONObject().put("data", JSONArray().put(item)).toString(), config, cancellation)
                            ?: ImageGenResult(error = tr("图片端点没有返回图片"))
                    }
                }
                finished != null
            }
        }
        return if (cancellation?.isCancelled() == true) ImageGenResult(error = tr("图片生成已停止"))
            else finished ?: ImageGenResult(error = tr("图片端点没有返回图片"))
    }

    private fun parseImageResponse(
        body: String,
        config: ProviderConfig,
        cancellation: ChatRequestCancellation?,
    ): ImageGenResult? {
        val root = runCatching { JSONObject(body) }.getOrNull() ?: return null
        val data = root.optJSONArray("data") ?: return null
        for (index in 0 until data.length()) {
            val item = data.optJSONObject(index) ?: continue
            val revised = item.optString("revised_prompt")
            val b64 = item.optString("b64_json")
            if (b64.isNotBlank()) {
                val bytes = runCatching { Base64.getMimeDecoder().decode(b64) }.getOrNull()
                val saved = bytes?.let {
                    saveGeneratedImage(it, root.optString("mimeType").ifBlank { "image/png" }, revised)
                }
                if (saved != null) return saved
            }
            val url = item.optString("url").ifBlank {
                item.optJSONObject("image_url")?.optString("url").orEmpty()
            }
            if (url.isNotBlank()) return imageFromRemoteUrl(url, revised, config, cancellation)
        }
        return null
    }

    /** 部分图片端点只回 url（DALL·E 默认），不回 b64_json。下到本地，后续编辑才能读文件。 */
    private fun imageFromRemoteUrl(
        url: String,
        revisedPrompt: String,
        config: ProviderConfig,
        cancellation: ChatRequestCancellation?,
    ): ImageGenResult {
        val trimmed = url.trim()
        if (trimmed.startsWith("data:", ignoreCase = true)) {
            val parsed = bytesFromDataUrl(trimmed) ?: return ImageGenResult(error = tr("图片地址无法下载"))
            return saveGeneratedImage(parsed.second, parsed.first, revisedPrompt)
                ?: ImageGenResult(error = tr("图片地址无法下载"))
        }
        if (!trimmed.startsWith("http://", ignoreCase = true) &&
            !trimmed.startsWith("https://", ignoreCase = true)
        ) {
            return ImageGenResult(error = tr("图片地址无法下载"))
        }
        val connection = runCatching { URL(trimmed).openConnection() as HttpURLConnection }.getOrElse {
            return ImageGenResult(error = tr("图片地址无法下载"))
        }
        cancellation?.attach(connection)
        return try {
            if (cancellation?.isCancelled() == true) return ImageGenResult(error = tr("图片生成已停止"))
            connection.instanceFollowRedirects = true
            connection.connectTimeout = 15_000
            connection.readTimeout = 60_000
            connection.requestMethod = "GET"
            if (sameOrigin(trimmed, config.endpointUrl)) applyAuth(connection, config)
            val status = connection.responseCode
            if (cancellation?.isCancelled() == true) return ImageGenResult(error = tr("图片生成已停止"))
            if (status !in 200..299) return ImageGenResult(error = tr("图片地址无法下载"))
            val mime = mimeForDownloadedImage(connection.contentType, trimmed)
            val file = File.createTempFile("irio-img-", imageExtensionFor(mime))
            connection.inputStream.use { input ->
                file.outputStream().use { output -> input.copyTo(output) }
            }
            if (!file.exists() || file.length() <= 0L || file.length() > ChatApi.MAX_ATTACHMENT_BYTES_TOTAL) {
                file.delete()
                return ImageGenResult(error = tr("图片地址无法下载"))
            }
            val name = "image-${System.currentTimeMillis()}${imageExtensionFor(mime)}"
            ImageGenResult(
                attachment = ChatAttachment(name = name, mimeType = mime, filePath = file.absolutePath),
                revisedPrompt = revisedPrompt,
            )
        } catch (_: Exception) {
            if (cancellation?.isCancelled() == true) ImageGenResult(error = tr("图片生成已停止"))
            else ImageGenResult(error = tr("图片地址无法下载"))
        } finally {
            cancellation?.detach(connection)
            connection.disconnect()
        }
    }

    private fun bytesFromDataUrl(value: String): Pair<String, ByteArray>? {
        val comma = value.indexOf(',')
        if (comma <= 5) return null
        val mime = value.substring(5, comma).substringBefore(';').ifBlank { "image/png" }
        val bytes = runCatching { Base64.getMimeDecoder().decode(value.substring(comma + 1)) }.getOrNull()
            ?: return null
        if (bytes.isEmpty()) return null
        return mime to bytes
    }

    private fun saveGeneratedImage(bytes: ByteArray, mimeType: String, revisedPrompt: String): ImageGenResult? {
        if (bytes.isEmpty()) return null
        val mime = mimeType.ifBlank { "image/png" }
        val file = File.createTempFile("irio-img-", imageExtensionFor(mime))
        file.writeBytes(bytes)
        return ImageGenResult(
            attachment = ChatAttachment(
                name = "image-${System.currentTimeMillis()}${imageExtensionFor(mime)}",
                mimeType = mime,
                filePath = file.absolutePath,
            ),
            revisedPrompt = revisedPrompt,
        )
    }

    private fun sameOrigin(imageUrl: String, endpointUrl: String): Boolean {
        val image = runCatching { URL(imageUrl) }.getOrNull() ?: return false
        val endpoint = runCatching { URL(endpointUrl.trim()) }.getOrNull() ?: return false
        return image.host.isNotEmpty() && image.host.equals(endpoint.host, ignoreCase = true) &&
            image.protocol.equals(endpoint.protocol, ignoreCase = true) &&
            (if (image.port < 0) image.defaultPort else image.port) ==
            (if (endpoint.port < 0) endpoint.defaultPort else endpoint.port)
    }

    private fun mimeForDownloadedImage(contentType: String?, url: String): String {
        val header = contentType?.substringBefore(';')?.trim()?.lowercase().orEmpty()
        if (header.startsWith("image/")) return header
        val path = url.substringBefore('?').substringAfterLast('/').lowercase()
        return when {
            path.endsWith(".jpg") || path.endsWith(".jpeg") -> "image/jpeg"
            path.endsWith(".webp") -> "image/webp"
            path.endsWith(".gif") -> "image/gif"
            else -> "image/png"
        }
    }

    private fun imageExtensionFor(mimeType: String): String = when (mimeType.lowercase()) {
        "image/jpeg", "image/jpg" -> ".jpg"
        "image/webp" -> ".webp"
        "image/gif" -> ".gif"
        else -> ".png"
    }
}

internal fun applyAuth(connection: HttpURLConnection, config: ProviderConfig) {
    require(validateProviderHeaders(config.customHeaders) == null) { tr("自定义请求头无效") }
    // Arbitrary credential headers must not be forwarded by automatic redirects.
    if (config.customHeaders.isNotEmpty() || config.protocol.isGoogleGemini) connection.instanceFollowRedirects = false
    if (config.apiKey.isNotBlank()) {
        if (config.protocol.isGoogleGemini) connection.setRequestProperty("x-goog-api-key", config.apiKey)
        else connection.setRequestProperty("Authorization", "Bearer ${config.apiKey}")
    }
    if (config.protocol == ProviderProtocol.ANTHROPIC) {
        if (config.apiKey.isNotBlank()) connection.setRequestProperty("x-api-key", config.apiKey)
        connection.setRequestProperty("anthropic-version", "2023-06-01")
    }
    config.customHeaders.forEach { connection.setRequestProperty(it.name, it.value) }
}

internal fun applyAuth(builder: okhttp3.Request.Builder, config: ProviderConfig) {
    require(validateProviderHeaders(config.customHeaders) == null) { tr("自定义请求头无效") }
    if (config.apiKey.isNotBlank()) {
        if (config.protocol.isGoogleGemini) builder.header("x-goog-api-key", config.apiKey)
        else builder.header("Authorization", "Bearer ${config.apiKey}")
    }
    if (config.protocol == ProviderProtocol.ANTHROPIC) {
        if (config.apiKey.isNotBlank()) builder.header("x-api-key", config.apiKey)
        builder.header("anthropic-version", "2023-06-01")
    }
    config.customHeaders.forEach { builder.header(it.name, it.value) }
}
