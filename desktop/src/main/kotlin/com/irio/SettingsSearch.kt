package com.irio

import com.ibm.icu.text.Transliterator
import java.text.Normalizer
import java.util.concurrent.ConcurrentHashMap

internal data class SettingsSearchEntry(val id: String, val title: String, val page: String, val destination: Screen)
internal data class SettingsSearchHit(val id: String, val title: String, val page: String, val ranges: List<IntRange>,
    val destination: Screen, val fuzzy: Boolean)

internal fun settingsSearchRanges(
    title: String,
    query: String,
    pinyinOf: (Char) -> String = ::settingsPinyin,
): List<IntRange>? {
    val needle = query.trim()
    if (needle.isEmpty() || title.isEmpty()) return null
    val contiguous = contiguousRanges(title, needle)
    if (contiguous.isNotEmpty()) return contiguous
    return subsequenceRanges(title, needle) ?: pinyinRanges(title, needle, pinyinOf)
}

internal fun searchSettings(
    query: String,
    pinyinOf: (Char) -> String = ::settingsPinyin,
    label: (String) -> String = ::tr,
): List<SettingsSearchHit> {
    val needle = query.trim()
    if (needle.isEmpty()) return emptyList()
    return settingsSearchEntries.mapNotNull { entry ->
        val title = label(entry.title)
        val ranges = settingsSearchRanges(title, needle, pinyinOf) ?: return@mapNotNull null
        val fuzzy = contiguousRanges(title, needle).isEmpty()
        SettingsSearchHit(
            id = entry.id,
            title = title,
            page = label(entry.page),
            ranges = ranges,
            destination = entry.destination,
            fuzzy = fuzzy,
        )
    }.sortedWith(compareBy<SettingsSearchHit> { it.fuzzy }.thenBy { it.ranges.first().first }.thenBy { it.title.length })
}

private fun contiguousRanges(title: String, query: String): List<IntRange> {
    val haystack = title.lowercase()
    val needle = query.lowercase()
    if (needle.isEmpty() || needle.length > title.length) return emptyList()
    val ranges = mutableListOf<IntRange>()
    var from = 0
    while (from <= title.length - needle.length) {
        val at = haystack.indexOf(needle, from)
        if (at < 0) break
        ranges += at until at + needle.length
        from = at + needle.length
    }
    return ranges
}

private fun subsequenceRanges(title: String, query: String): List<IntRange>? {
    val haystack = title.lowercase()
    val needle = query.lowercase()
    val hits = mutableListOf<Int>()
    var from = 0
    for (ch in needle) {
        val at = haystack.indexOf(ch, from)
        if (at < 0) return null
        hits += at
        from = at + 1
    }
    if (hits.isEmpty()) return null
    val ranges = mutableListOf<IntRange>()
    var start = hits.first()
    var end = hits.first()
    for (index in hits.drop(1)) {
        if (index == end + 1) {
            end = index
        } else {
            ranges += start..end
            start = index
            end = index
        }
    }
    ranges += start..end
    return ranges
}

private val hanToLatin: Transliterator? by lazy {
    sequenceOf("Han-Latin; Latin-ASCII", "Han-Latin", "Any-Latin; Latin-ASCII")
        .firstNotNullOfOrNull { id -> runCatching { Transliterator.getInstance(id) }.getOrNull() }
}

private val pinyinCache = ConcurrentHashMap<Char, String>()

/** 汉字转成不带声调、不带空格的拼音。转写不可用时返回空，搜索退回原文匹配。 */
internal fun settingsPinyin(ch: Char): String {
    if (ch.code < 0x3400 || ch.code > 0x9FFF) {
        return if (ch.isLetterOrDigit()) ch.lowercaseChar().toString() else ""
    }
    return pinyinCache.computeIfAbsent(ch) { han ->
        val transliterator = hanToLatin ?: return@computeIfAbsent ""
        val raw = runCatching {
            synchronized(transliterator) { transliterator.transliterate(han.toString()) }
        }.getOrDefault("")
        Normalizer.normalize(raw, Normalizer.Form.NFD).lowercase().filter { it in 'a'..'z' }
    }
}

private fun pinyinRanges(title: String, query: String, pinyinOf: (Char) -> String): List<IntRange>? {
    // 保留汉字。只丢掉空格和标点，这样「毛 boli」仍能连成一次匹配。
    val needle = query.lowercase().filter { it.isLetterOrDigit() }
    if (needle.isEmpty()) return null
    val syllables = Array(title.length) { index ->
        pinyinOf(title[index]).lowercase().filter { it in 'a'..'z' || it in '0'..'9' }
    }
    val covered = sortedSetOf<Int>()
    val path = ArrayList<Int>(needle.length)

    fun dfs(titleIndex: Int, pyOffset: Int, queryIndex: Int): Boolean {
        if (queryIndex == needle.length) {
            covered.addAll(path)
            return true
        }
        if (titleIndex >= title.length) return false
        val syllable = syllables[titleIndex]
        // 空格和标点不占拼音，跳过，避免把「Enter 发送」拦断。
        if (pyOffset == 0 && syllable.isEmpty() && title[titleIndex].code !in 0x3400..0x9FFF) {
            return dfs(titleIndex + 1, 0, queryIndex)
        }
        var matched = false
        val queryChar = needle[queryIndex]
        val literal = pyOffset == 0 && queryChar == title[titleIndex].lowercaseChar()
        if (literal) {
            path += titleIndex
            if (dfs(titleIndex + 1, 0, queryIndex + 1)) matched = true
            path.removeAt(path.lastIndex)
        }
        val sameAsLiteral = literal && syllable.length == 1 && syllable[0] == queryChar
        val pinyinLetter = queryChar in 'a'..'z' || queryChar in '0'..'9'
        if (!sameAsLiteral && pinyinLetter && pyOffset < syllable.length && syllable[pyOffset] == queryChar) {
            path += titleIndex
            val nextOffset = pyOffset + 1
            if (nextOffset == syllable.length) {
                if (dfs(titleIndex + 1, 0, queryIndex + 1)) matched = true
            } else if (dfs(titleIndex, nextOffset, queryIndex + 1)) {
                matched = true
            }
            path.removeAt(path.lastIndex)
        } else if (pyOffset > 0) {
            // 「毛b璃」里的 b 只写了「玻」的声母，后面的汉字要落到下一个字上。
            if (dfs(titleIndex + 1, 0, queryIndex)) matched = true
        }
        return matched
    }

    for (start in title.indices) {
        dfs(start, 0, 0)
        val syllable = syllables[start]
        for (offset in 1 until syllable.length) dfs(start, offset, 0)
    }
    if (covered.isEmpty()) return null
    val ranges = mutableListOf<IntRange>()
    var start = -1
    var end = -1
    for (index in covered) {
        if (start < 0) {
            start = index
            end = index
        } else if (index == end + 1) {
            end = index
        } else {
            ranges += start..end
            start = index
            end = index
        }
    }
    if (start >= 0) ranges += start..end
    return ranges
}

private val settingsSearchEntries = buildList {
    fun page(title: String, screen: Screen, vararg items: String) {
        (listOf(title) + items).forEachIndexed { index, label -> add(SettingsSearchEntry("$screen-$index", label, title, screen)) }
    }
    page("我", Screen.Profile, "显示名称", "更换头像", "移除头像")
    page("提供商", Screen.Providers, "添加提供商", "API 密钥", "添加模型")
    page("模型", Screen.Model, "选择模型", "图片生成模型", "视频生成模型", "流式图片生成", "上下文压缩", "消息时间戳")
    page("工具", Screen.Tools, "工具描述")
    page("搜索", Screen.Search, "搜索提供商", "单次搜索上限", "单次图片搜索上限", "SerpAPI", "TinyFish")
    page("个性化", Screen.SystemPrompt, "系统提示词")
    page("TTS/STT", Screen.Speech, "语音输入", "朗读音色", "朗读速度", "STT 提供商")
    page("记忆", Screen.Memory, "启用记忆")
    page("MCP", Screen.Mcp, "Irio Docs", "GitHub", "Todoist")
    page("外观", Screen.Appearance, "语言", "强调色", "用户气泡不透明度", "输入框圆角", "毛玻璃", "文字缩放", "回车发送", "长文本粘贴为文件")
    page("互连", Screen.Link, "配对", "同步方式")
    page("Linux 沙盒", Screen.LinuxSandbox, "后台命令")
    page("其他", Screen.Other, "导入数据", "导出数据", "自动重试", "最大重试次数", "重试冷却时间")
    page("关于", Screen.About, "发布下载", "鸣谢")
}
