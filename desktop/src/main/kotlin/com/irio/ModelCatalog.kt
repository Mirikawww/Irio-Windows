package com.irio

import org.json.JSONObject

/**
 * Desktop 目录：图片生成模型判定（resources/model-image.json，models.dev）
 * 与上下文窗口（resources/model-context.json，OpenRouter `context_length`）。
 *
 * 命中规则与 app 端 ModelCatalog 一致：精确 id → 全小写 → 去 vendor 前缀的尾段。
 */
object ModelCatalog {

    private val prettifyOverrides = mapOf(
        "gpt-5.6" to "GPT-5.6",
        "gpt-5.3-codex-spark" to "GPT-5.3-Codex-Spark",
    )

    @Volatile
    private var imageModels: Set<String>? = null

    @Volatile
    private var contextWindows: Map<String, Int>? = null

    private fun load(): Set<String> {
        return imageModels ?: synchronized(this) {
            imageModels ?: run {
                val loaded = runCatching {
                    val stream = ModelCatalog::class.java.classLoader
                        ?.getResourceAsStream("model-image.json")
                    stream?.bufferedReader()?.use { it.readText() }?.let { text ->
                        JSONObject(text).keys().asSequence().toSet()
                    } ?: emptySet()
                }.getOrDefault(emptySet())
                imageModels = loaded
                loaded
            }
        }
    }

    private fun loadContextWindows(): Map<String, Int> {
        return contextWindows ?: synchronized(this) {
            contextWindows ?: run {
                val loaded = runCatching {
                    val stream = ModelCatalog::class.java.classLoader
                        ?.getResourceAsStream("model-context.json")
                    stream?.bufferedReader()?.use { it.readText() }?.let { text ->
                        val root = JSONObject(text)
                        buildMap {
                            for (key in root.keys()) {
                                val value = root.optInt(key, 0)
                                if (value > 0) put(key, value)
                            }
                        }
                    } ?: emptyMap()
                }.getOrDefault(emptyMap())
                contextWindows = loaded
                loaded
            }
        }
    }

    /** OpenRouter `context_length`；目录未收录返回 0。 */
    fun contextWindow(modelId: String): Int {
        if (modelId.isBlank()) return 0
        val catalog = loadContextWindows()
        val tail = modelId.substringAfterLast('/')
        return catalog[modelId]
            ?: catalog[modelId.lowercase()]
            ?: if (tail != modelId) catalog[tail] ?: catalog[tail.lowercase()] ?: 0 else 0
    }

    fun isImageModel(modelId: String): Boolean {
        if (modelId.isBlank()) return false
        val catalog = load()
        val tail = modelId.substringAfterLast('/')
        return modelId in catalog ||
            modelId.lowercase() in catalog ||
            (tail != modelId && (tail in catalog || tail.lowercase() in catalog))
    }

    private val MERGE_SUFFIXES = listOf("-thinking", "-fast", "-reasoning", "-non-reasoning")

    data class ReasoningInfo(
        val supports: Boolean,
        val toggleable: Boolean?,
        val options: Set<String>? = null,
    )

    @Volatile
    private var names: Map<String, String>? = null

    @Volatile
    private var reasoning: Map<String, ReasoningInfo>? = null

    private val prettifyAcronyms = listOf("gpt", "oss", "glm", "moe", "lora", "sdxl", "abab")

    private fun resourceText(name: String): String? =
        ModelCatalog::class.java.classLoader?.getResourceAsStream(name)?.bufferedReader()?.use { it.readText() }

    private fun loadNames(): Map<String, String> {
        return names ?: synchronized(this) {
            names ?: run {
                val loaded = runCatching {
                    val text = resourceText("model-names.json") ?: return@runCatching emptyMap()
                    val root = JSONObject(text)
                    buildMap {
                        for (key in root.keys()) {
                            val value = root.optString(key)
                            if (value.isNotBlank()) put(key, value)
                        }
                    }
                }.getOrDefault(emptyMap())
                names = loaded
                loaded
            }
        }
    }

    private fun loadReasoning(): Map<String, ReasoningInfo> {
        return reasoning ?: synchronized(this) {
            reasoning ?: run {
                val loaded = runCatching {
                    parseReasoning(resourceText("model-reasoning.json").orEmpty())
                }.getOrDefault(emptyMap())
                reasoning = loaded
                loaded
            }
        }
    }

    fun parseReasoning(text: String): Map<String, ReasoningInfo> {
        return runCatching {
            val root = JSONObject(text)
            buildMap {
                for (key in root.keys()) {
                    val entry = root.optJSONObject(key) ?: continue
                    val supports = entry.optBoolean("supports", false)
                    val toggleable = entry.opt("toggleable") as? Boolean
                    val options = entry.optJSONArray("options")?.let { array ->
                        buildSet {
                            for (index in 0 until array.length()) {
                                (array.opt(index) as? String)?.trim()?.lowercase()?.takeIf { it.isNotBlank() }?.let(::add)
                            }
                        }
                    }
                    put(key, ReasoningInfo(supports, toggleable, options))
                }
            }
        }.getOrDefault(emptyMap())
    }

    fun displayName(modelId: String, useCatalog: Boolean = true): String {
        if (modelId.isBlank()) return modelId
        if (useCatalog) {
            val catalog = loadNames()
            val hit = catalog[modelId]
                ?: catalog[modelId.lowercase()]
                ?: modelId.substringAfterLast('/').let { tail ->
                    if (tail != modelId) catalog[tail] ?: catalog[tail.lowercase()] else null
                }
            if (hit != null) return hit
        }
        return prettify(modelId)
    }

    fun reasoningInfo(modelId: String, useCatalog: Boolean): ReasoningInfo? {
        if (!useCatalog || modelId.isBlank()) return null
        val catalog = loadReasoning()
        return catalog[modelId]
            ?: catalog[modelId.lowercase()]
            ?: modelId.substringAfterLast('/').let { tail ->
                if (tail != modelId) catalog[tail] ?: catalog[tail.lowercase()] else null
            }
    }

    private fun prettify(modelId: String): String {
        val cleaned = modelId.substringAfterLast('/')
        prettifyOverrides[cleaned.lowercase()]?.let { return it }
        val versionJoined = Regex("(?<=\\d)-(?=\\d\\d?(?!\\w))").replace(cleaned, ".")
        return versionJoined.split('-', '_').joinToString(" ") { part ->
            when {
                part.isEmpty() -> part
                part.all(Char::isDigit) -> part
                part.any(Char::isLetter) && part.any(Char::isDigit) && part.any(Char::isUpperCase) -> part
                part.length <= 2 || part.any(Char::isUpperCase) -> part
                prettifyAcronyms.contains(part.lowercase()) -> part.uppercase()
                part.contains('.') -> {
                    val head = part.substringBefore('.')
                    if (part.all { it.isDigit() || it == '.' } || head.any { it.isDigit() }) part
                    else part.replaceFirstChar { it.uppercase() }
                }
                else -> part.replaceFirstChar { it.uppercase() }
            }
        }
    }

    fun mergedReasoning(infos: List<ReasoningInfo>): ReasoningInfo? {
        if (infos.isEmpty()) return null
        val supportsAny = infos.any { it.supports }
        val supportedInfos = infos.filter { it.supports }
        val toggleable: Boolean? = when {
            supportedInfos.isEmpty() -> null
            supportedInfos.any { it.toggleable == true } -> true
            supportedInfos.all { it.toggleable == false } -> false
            else -> null
        }
        val options = if (supportedInfos.isEmpty() || supportedInfos.any { it.options.isNullOrEmpty() }) null
            else supportedInfos.map { it.options.orEmpty() }.reduce { common, values -> common intersect values }
        return ReasoningInfo(supportsAny, toggleable, options)
    }

    fun reasoningLevels(info: ReasoningInfo?): List<ReasoningEffort> {
        if (info?.supports == false) return listOf(ReasoningEffort.OFF)
        return ReasoningEffort.entries.filter { effort ->
            when (effort) {
                ReasoningEffort.AUTO -> false
                ReasoningEffort.OFF -> info?.toggleable != false
                else -> info?.options.isNullOrEmpty() || effort.apiValue in info.options.orEmpty()
            }
        }
    }

    fun resolveReasoningEffort(effort: ReasoningEffort, levels: List<ReasoningEffort>): ReasoningEffort =
        levels.firstOrNull { it == effort }
            ?: levels.minByOrNull { kotlin.math.abs(it.ordinal - effort.ordinal) }
            ?: ReasoningEffort.OFF

    fun mergeKey(modelId: String, mergeEnabled: Boolean): String {
        if (!mergeEnabled) return modelId
        var key = modelId
        MERGE_SUFFIXES.sortedByDescending { it.length }.forEach { suffix ->
            if (key.endsWith(suffix)) key = key.removeSuffix(suffix)
        }
        return key
    }

    fun canonicalModel(variants: List<String>): String {
        return variants.firstOrNull { it.endsWith("-thinking") || it.endsWith("-reasoning") }
            ?: variants.firstOrNull { it.endsWith("-fast") }
            ?: variants.first()
    }
}
