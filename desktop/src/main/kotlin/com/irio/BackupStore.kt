package com.irio

import org.json.JSONObject
import java.io.InputStream
import java.io.OutputStream
import java.util.Base64
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream

data class BackupImportResult(
    val success: Boolean,
    val message: String,
    val conversationCount: Int = 0,
    val providerRestored: Boolean = false,
    val searchRestored: Boolean = false,
    val missing: List<String> = emptyList(),
)

object BackupFileValidation {
    fun isIrioFile(name: String): Boolean = name.lowercase().endsWith(".irio")
}

/** Versioned Android-compatible archive with portable credentials and conversation metadata. */
object BackupStore {
    private const val FORMAT = "irio-backup-v1"
    private const val MAX_ENTRY_BYTES = 32 * 1024 * 1024
    private const val MAX_TOTAL_BYTES = 512L * 1024 * 1024
    private val conversationFile = Regex("conversations/([A-Za-z0-9_-]+)\\.json")
    private val preferenceFiles = setOf("memory.json", "system_prompt.json", "profile/avatar.png")
    private val snapshotNames = setOf("provider_snapshot.json", "search_snapshot.json", "preferences_snapshot.json",
        "github_mcp_snapshot.json", "todoist_mcp_snapshot.json", "stt_snapshot.json")

    fun export(output: OutputStream) {
        val portable = LinkPortableData.snapshot(includeMcpCredentials = true)
        val snapshots = mapOf(
            "provider_snapshot.json" to ProviderStore.snapshot(),
            "search_snapshot.json" to SearchStore.snapshot(),
            "stt_snapshot.json" to SttStore.snapshot(),
            "preferences_snapshot.json" to portable.getJSONObject("preferences"),
            "github_mcp_snapshot.json" to portable.getJSONObject("githubMcp"),
            "todoist_mcp_snapshot.json" to portable.getJSONObject("todoistMcp"),
        )
        ZipOutputStream(output).use { zip ->
            zip.writeEntry("format", FORMAT.toByteArray())
            snapshots.forEach { (name, data) -> zip.writeEntry(name, data.toString().toByteArray()) }
            val files = portable.getJSONObject("files")
            files.keys().forEach { name ->
                zip.writeEntry("files/$name", Base64.getDecoder().decode(files.getString(name)))
            }
            zip.writeEntry("files/conversations/", ByteArray(0))
            ConversationStore.loadAll().forEach { conversation ->
                val name = "conversations/${conversation.id}.json"
                require(conversationFile.matches(name)) { tr("无效的 Irio 文件") }
                zip.writeEntry("files/$name", ConversationStore.conversationJson(conversation).toString().toByteArray())
            }
            ConversationStore.loadLastOpenedId()?.let { zip.writeEntry("files/conversations/last_id.txt", it.toByteArray()) }
        }
    }

    fun import(input: InputStream, overwrite: Boolean = true): BackupImportResult {
        var marker: String? = null
        var lastId: String? = null
        var hasConversations = false
        var total = 0L
        val seen = hashSetOf<String>()
        val conversations = mutableListOf<Conversation>()
        val snapshots = mutableMapOf<String, JSONObject>()
        val files = JSONObject()
        val legacyPrefs = JSONObject()
        ZipInputStream(input).use { zip ->
            while (true) {
                val entry = zip.nextEntry ?: break
                val name = entry.name.removeSuffix("/")
                require(safeRelativeName(name)) { tr("无效的 Irio 文件") }
                val relative = name.removePrefix("files/")
                val modelFile = conversationFile.matchEntire(relative)?.takeUnless { it.groupValues[1] == "index" }
                if (relative == "conversations" && entry.isDirectory) hasConversations = true
                if (!entry.isDirectory && (name == "format" || name in snapshotNames || relative in preferenceFiles ||
                    relative == "conversations/last_id.txt" || modelFile != null || name in legacyPreferenceNames)) {
                    require(seen.add(relative)) { tr("无效的 Irio 文件") }
                    val bytes = zip.readNBytes(MAX_ENTRY_BYTES + 1)
                    total += bytes.size
                    require(bytes.size <= MAX_ENTRY_BYTES && total <= MAX_TOTAL_BYTES) { tr("无效的 Irio 文件") }
                    when {
                        name == "format" -> marker = bytes.toString(Charsets.UTF_8)
                        name in snapshotNames -> snapshots[name] = JSONObject(bytes.toString(Charsets.UTF_8))
                        relative in preferenceFiles -> files.put(relative, Base64.getEncoder().encodeToString(bytes))
                        relative == "conversations/last_id.txt" -> {
                            hasConversations = true
                            lastId = bytes.toString(Charsets.UTF_8).trim()
                        }
                        modelFile != null -> {
                            val conversation = ConversationStore.parseConversation(JSONObject(bytes.toString(Charsets.UTF_8)))
                            require(conversation.id == modelFile.groupValues[1]) { tr("无效的 Irio 文件") }
                            hasConversations = true
                            conversations += conversation
                        }
                        name in legacyPreferenceNames -> {
                            val source = JSONObject(bytes.toString(Charsets.UTF_8))
                            legacyPrefs.put(legacyPreferenceNames.getValue(name), inferTypedPreferences(source))
                        }
                    }
                } else if (!entry.isDirectory) {
                    // Bound ignored members as well so old attachment or cache entries cannot exhaust resources.
                    val buffer = ByteArray(8192)
                    while (true) {
                        val read = zip.read(buffer)
                        if (read < 0) break
                        total += read
                        require(total <= MAX_TOTAL_BYTES) { tr("无效的 Irio 文件") }
                    }
                }
                zip.closeEntry()
            }
        }
        if (marker != FORMAT) return BackupImportResult(false, tr("不是有效的 Irio 导出文件"))
        val portable = LinkPortableData.prepare(JSONObject().put("version", 1)
            .put("preferences", snapshots["preferences_snapshot.json"] ?: legacyPrefs)
            .put("files", files).apply {
                snapshots["github_mcp_snapshot.json"]?.let { put("githubMcp", it) }
                snapshots["todoist_mcp_snapshot.json"]?.let { put("todoistMcp", it) }
            }, includeMcpCredentials = true)
        val restoredId = lastId?.takeIf { id -> conversations.any { it.id == id } }
        if (hasConversations) {
            if (overwrite) ConversationStore.replaceAll(conversations, restoredId)
            else {
                ConversationStore.importCoexist(conversations)
                if (restoredId != null && ConversationStore.loadLastOpenedId() == null) {
                    ConversationStore.saveLastOpenedId(restoredId)
                }
            }
        }
        val providers = snapshots["provider_snapshot.json"]
        val search = snapshots["search_snapshot.json"]
        providers?.let { ProviderStore.applySnapshot(it, overwrite) }
        search?.let { SearchStore.applySnapshot(it, overwrite) }
        snapshots["stt_snapshot.json"]?.let { SttStore.applySnapshot(it, overwrite) }
        portable.apply(overwrite)
        return BackupImportResult(true, tr("恢复完成"), conversations.size, providers != null, search != null,
            buildList {
                if (providers == null) add(tr("提供商数据"))
                if (search == null) add(tr("搜索提供商数据"))
            })
    }

    private fun ZipOutputStream.writeEntry(name: String, contents: ByteArray) {
        putNextEntry(ZipEntry(name))
        write(contents)
        closeEntry()
    }

    private val legacyPreferenceNames = mapOf(
        "appearance.json" to "appearance_settings", "tools.json" to "tool_settings", "speech.json" to "speech_settings",
        "mcp/irio-docs.json" to "irio_docs_mcp",
    )

    private fun inferTypedPreferences(data: JSONObject): JSONObject = JSONObject().apply {
        data.keys().forEach { key ->
            val value = data.get(key)
            val type = when (value) {
                is String -> "string"
                is Boolean -> "boolean"
                is Int -> "int"
                else -> return@forEach
            }
            put(key, JSONObject().put("type", type).put("value", value))
        }
    }
}
