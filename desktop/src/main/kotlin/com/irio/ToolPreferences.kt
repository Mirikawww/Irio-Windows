package com.irio

import java.io.File
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import org.json.JSONArray
import org.json.JSONObject

/** Request-scoped tool choices. Tools discovered later are enabled by default. */
data class ToolPreferences(
    val disabledTools: Set<String> = emptySet(),
    val descriptions: Map<String, String> = emptyMap(),
) {
    fun isEnabled(name: String): Boolean = name !in disabledTools
}

internal object ToolPreferencesStore {
    private val file get() = File(AppPaths.root, "tool_preferences.json")

    @Synchronized
    fun load(): ToolPreferences = runCatching {
        val data = JSONObject(file.readText())
        val disabled = data.optJSONArray("disabled") ?: JSONArray()
        val descriptions = data.optJSONObject("descriptions") ?: JSONObject()
        ToolPreferences(
            disabledTools = (0 until disabled.length()).map { disabled.getString(it) }.toSet(),
            descriptions = descriptions.keys().asSequence().associateWith { descriptions.getString(it) },
        )
    }.getOrDefault(ToolPreferences())

    @Synchronized
    fun update(change: (ToolPreferences) -> ToolPreferences): ToolPreferences {
        val next = change(load())
        val target = file
        val temporary = File.createTempFile("tool-preferences", ".tmp", target.parentFile)
        try {
            temporary.writeText(JSONObject().put("disabled", JSONArray(next.disabledTools))
                .put("descriptions", JSONObject(next.descriptions)).toString())
            Files.move(temporary.toPath(), target.toPath(), StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE)
        } finally { temporary.delete() }
        return next
    }
}
