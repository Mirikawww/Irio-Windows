package com.irio

import org.json.JSONObject
import java.io.File
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.util.Base64
import javax.swing.SwingUtilities

internal fun JSONObject.getOptionalObject(name: String): JSONObject? =
    if (has(name)) getJSONObject(name) else null

/** The Windows subset of the portable preferences and files understood by Android. */
internal object LinkPortableData {
    private data class PreferenceGroup(val file: String, val keys: Map<String, String>)

    private val groups = mapOf(
        "appearance_settings" to PreferenceGroup("appearance.json", mapOf(
            "theme_preference" to "string", "accent_color" to "string", "language" to "string",
            "auto_amoled" to "boolean", "context_ring" to "boolean", "glyph_fade" to "boolean",
            "model_diff" to "boolean", "new_message_scroll" to "boolean", "composer_wrap_animation" to "boolean",
            "thinking_block" to "boolean", "merge_tool_calls" to "boolean", "model_picker_on_left" to "boolean",
            "input_corner_radius" to "int", "input_corners_message_only" to "boolean", "glass_enabled" to "boolean",
            "text_scale_mode" to "string", "text_scale_percent" to "int", "enter_to_send" to "boolean",
            "long_text_paste" to "boolean", "long_text_paste_threshold" to "int", "image_generation_streaming" to "boolean",
            "app_font" to "string", "code_block_wrap" to "boolean", "code_block_line_numbers" to "boolean",
            "show_user_avatar" to "boolean", "image_upload_compression" to "boolean", "image_upload_quality" to "int",
            "image_upload_format" to "string", "auto_retry" to "boolean", "retry_limit" to "int", "retry_cooldown_seconds" to "int", "bubble_opacity" to "int",
        )),
        "tool_settings" to PreferenceGroup("tools.json", mapOf(
            "video_gen_model" to "string", "max_tool_rounds" to "int", "image_gen_model" to "string", "title_model" to "string",
            "message_timestamps" to "boolean", "context_compression" to "boolean", "context_compression_trigger" to "int",
            "context_compression_target" to "int", "visualize_context" to "boolean", "context_compression_model" to "string",
            "smart_tool_hints" to "boolean", "subagents" to "boolean", "subagent_model" to "string",
        )),
        "speech_settings" to PreferenceGroup("speech.json", mapOf("auto_read" to "boolean", "voice_id" to "string", "speech_rate" to "int")),
        "profile_settings" to PreferenceGroup("profile/settings.json", mapOf("display_name" to "string", "display_name_explicit" to "boolean")),
        "irio_docs_mcp" to PreferenceGroup("mcp/irio-docs.json", mapOf(
            "installed" to "boolean", "enabled" to "boolean", "tools" to "string",
        )),
    )
    private val portableFiles = setOf("memory.json", "system_prompt.json")
    private const val avatarPath = "profile/avatar.png"
    private val modelOptionGroups = mapOf("image_generation_settings" to "image_generation.json", "video_generation_settings" to "video_generation.json")

    fun snapshot(includeMcpCredentials: Boolean = false): JSONObject = JSONObject()
        .put("version", 1)
        .put("preferences", preferencesSnapshot())
        .put("files", JSONObject().apply {
            for (name in portableFiles + avatarPath) {
                val file = target(name)
                if (file.isFile) put(name, Base64.getEncoder().encodeToString(file.readBytes()))
            }
        })
        .apply {
            if (includeMcpCredentials) {
                put("githubMcp", GitHubMcpStore.of().snapshot())
                put("todoistMcp", TodoistMcpStore.of().snapshot())
            }
        }

    fun preferencesSnapshot(): JSONObject = JSONObject().apply {
        groups.forEach { (name, group) ->
            val data = readObject(target(group.file))
            val fields = JSONObject()
            group.keys.forEach { (key, type) ->
                if (data.has(key)) fields.put(key, JSONObject().put("type", type).put("value", data.get(key)))
            }
            if (fields.length() > 0) put(name, fields)
        }
        modelOptionGroups.forEach { (group, file) ->
            val options = readObject(target(file))
            if (options.length() > 0) put(group, JSONObject().apply {
                options.keys().forEach { key -> put(key, JSONObject().put("type", "string").put("value", options.getJSONObject(key).toString())) }
            })
        }
        val tools = ToolPreferencesStore.load()
        val fields = JSONObject()
        tools.disabledTools.forEach { fields.put("enabled:$it", JSONObject().put("type", "boolean").put("value", false)) }
        tools.descriptions.forEach { (tool, description) ->
            fields.put("description:$tool", JSONObject().put("type", "string").put("value", description))
        }
        if (fields.length() > 0) put("tool_preferences", fields)
    }

    fun prepare(payload: JSONObject, includeMcpCredentials: Boolean = false): Prepared {
        require(payload.get("version") == 1) { "Unsupported Link portable data version" }
        val preferences = decodePreferences(payload.getJSONObject("preferences"))
        val files = payload.getJSONObject("files")
        val portable = files.keys().asSequence().mapNotNull { name ->
            require(safeRelativeName(name)) { "Invalid Link portable file path" }
            if (name !in portableFiles) return@mapNotNull null
            target(name)
            val json = JSONObject(Base64.getDecoder().decode(files.getString(name)).toString(Charsets.UTF_8))
            name to json
        }.toMap()
        val github = if (includeMcpCredentials) payload.getOptionalObject("githubMcp")?.also(GitHubMcpStore::validateSnapshot) else null
        val todoist = if (includeMcpCredentials) payload.getOptionalObject("todoistMcp")?.also(TodoistMcpStore::validateSnapshot) else null
        val avatar = if (files.has(avatarPath)) {
            target(avatarPath)
            val bytes = Base64.getDecoder().decode(files.getString(avatarPath))
            require(bytes.size in 1..2 * 1024 * 1024) { "Invalid portable avatar" }
            val valid = org.jetbrains.skia.Image.makeFromEncoded(bytes).use { it.width in 1..1024 && it.height in 1..1024 }
            require(valid) { "Invalid portable avatar" }
            bytes
        } else null
        return Prepared(preferences + portable, github, todoist, avatar)
    }

    private fun decodePreferences(preferences: JSONObject): Map<String, JSONObject> = buildMap {
        groups.forEach { (name, group) ->
            val fields = preferences.getOptionalObject(name) ?: return@forEach
            target(group.file)
            put(group.file, JSONObject().apply {
                group.keys.forEach { (key, type) ->
                    if (fields.has(key)) put(key, typedValue(fields.getJSONObject(key), type))
                }
            })
        }
        modelOptionGroups.forEach { (group, file) ->
            val values = preferences.getOptionalObject(group) ?: return@forEach
            target(file)
            put(file, JSONObject().apply {
                values.keys().forEach { key -> put(key, JSONObject(typedValue(values.getJSONObject(key), "string") as String)) }
            })
        }
        preferences.getOptionalObject("tool_preferences")?.let { fields ->
            val enabled = JSONObject()
            val descriptions = JSONObject()
            fields.keys().forEach { key ->
                val tool = key.substringAfter(':', "")
                if (tool.isBlank()) return@forEach
                when {
                    key.startsWith("enabled:") -> enabled.put(tool, typedValue(fields.getJSONObject(key), "boolean"))
                    key.startsWith("description:") -> descriptions.put(tool, typedValue(fields.getJSONObject(key), "string"))
                }
            }
            put("tool_preferences.json", JSONObject().put("enabled", enabled).put("descriptions", descriptions))
        }
    }

    private fun typedValue(field: JSONObject, type: String): Any {
        val value = field.get("value")
        require(field.getString("type") == type && when (type) {
            "string" -> value is String
            "boolean" -> value is Boolean
            "int" -> value is Int
            else -> false
        }) { "Invalid portable preference" }
        return value
    }

    internal class Prepared(
        private val incoming: Map<String, JSONObject>,
        private val github: JSONObject?,
        private val todoist: JSONObject?,
        private val avatar: ByteArray?,
    ) {
        fun apply(overwrite: Boolean) {
            val writes = incoming.filterKeys { it != "tool_preferences.json" }.map { (name, data) ->
                val path = target(name)
                val local = readObject(path)
                if (overwrite) groups.values.firstOrNull { it.file == name }?.keys?.keys?.forEach(local::remove)
                data.keys().forEach { key -> if (overwrite || !local.has(key)) local.put(key, data.get(key)) }
                path to local
            }
            writes.forEach { (path, data) -> writeObject(path, data.toString().toByteArray()) }
            if (avatar != null) {
                val destination = target(avatarPath)
                if (overwrite || !destination.isFile) writeObject(destination, avatar)
            }
            incoming["tool_preferences.json"]?.let { choices ->
                val enabled = choices.getJSONObject("enabled")
                val descriptions = choices.getJSONObject("descriptions")
                ToolPreferencesStore.update { old ->
                    val disabled = if (overwrite) mutableSetOf() else old.disabledTools.toMutableSet()
                    enabled.keys().forEach { name -> if (!enabled.getBoolean(name)) disabled.add(name) }
                    val overrides = if (overwrite) mutableMapOf() else old.descriptions.toMutableMap()
                    descriptions.keys().forEach { name -> overrides.putIfAbsent(name, descriptions.getString(name)) }
                    ToolPreferences(disabled, overrides)
                }
            }
            github?.let { GitHubMcpStore.of().applySnapshot(it, overwrite) }
            todoist?.let { TodoistMcpStore.of().applySnapshot(it, overwrite) }
            val reload = {
                if (incoming.containsKey("appearance.json")) ThemeStore.reload()
                if (avatar != null || incoming.containsKey("profile/settings.json")) ProfileStore.reload()
            }
            if (SwingUtilities.isEventDispatchThread()) reload() else SwingUtilities.invokeLater(reload)
        }
    }

    private fun target(relative: String): File {
        val root = AppPaths.root.canonicalFile
        val path = File(root, relative)
        require(path.canonicalFile.toPath().startsWith(root.toPath()) && !path.isDirectory) { "Invalid portable data target" }
        var parent: File? = path
        while (parent != null && parent != root) {
            require(!Files.isSymbolicLink(parent.toPath())) { "Portable data cannot use symbolic links" }
            parent = parent.parentFile
        }
        return path
    }

    private fun readObject(file: File): JSONObject = if (file.isFile) JSONObject(file.readText()) else JSONObject()

    private fun writeObject(file: File, bytes: ByteArray) {
        file.parentFile.mkdirs()
        val stage = File.createTempFile("portable-", ".tmp", file.parentFile)
        try {
            stage.writeBytes(bytes)
            Files.move(stage.toPath(), file.toPath(), StandardCopyOption.REPLACE_EXISTING)
        } finally {
            stage.delete()
        }
    }
}

internal fun safeRelativeName(path: String): Boolean =
    path.isNotBlank() && !path.startsWith('/') && ':' !in path && '\\' !in path &&
        path.split('/').none { it.isEmpty() || it == "." || it == ".." }
