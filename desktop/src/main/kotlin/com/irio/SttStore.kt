package com.irio

import java.io.File
import java.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

enum class SttProviderKind(val label: String) {
    GROQ("Groq"),
    DEEPGRAM("Deepgram"),
    GLADIA("Gladia"),
    ASSEMBLYAI("AssemblyAI"),
}

data class SttProviderConfig(
    val id: String,
    val kind: SttProviderKind,
    val name: String,
    val apiKey: String,
    val model: String,
    val enabled: Boolean = true,
    val language: String = "en",
)

object SttStore {
    private const val PROVIDERS = "providers"
    private const val ACTIVE_ID = "active_id"

    private val file get() = File(AppPaths.root, "stt.json")
    private fun preferences(): JSONObject = runCatching { JSONObject(file.readText()) }.getOrElse { JSONObject() }

    fun loadProviders(): List<SttProviderConfig> {
        val raw = preferences().optString(PROVIDERS, "[]")
        return runCatching {
            val array = JSONArray(raw)
            buildList {
                for (index in 0 until array.length()) {
                    val item = array.optJSONObject(index) ?: continue
                    val key = decrypt(item.optString("encrypted_key")) ?: continue
                    val kind = runCatching { SttProviderKind.valueOf(item.optString("kind")) }
                        .getOrDefault(SttProviderKind.GROQ)
                    add(
                        SttProviderConfig(
                            id = item.optString("id").ifBlank { UUID.randomUUID().toString() },
                            kind = kind,
                            name = item.optString("name").ifBlank { kind.label },
                            apiKey = key,
                            model = item.optString("model").ifBlank { defaultModel(kind) },
                            enabled = item.optBoolean("enabled", true),
                            language = item.optString("language").ifBlank { "en" },
                        )
                    )
                }
            }
        }.getOrDefault(emptyList())
    }

    fun loadActiveProvider(): SttProviderConfig? {
        val providers = loadProviders()
        val activeId = preferences().optString(ACTIVE_ID)
        return providers.firstOrNull { it.id == activeId && it.enabled && it.apiKey.isNotBlank() }
            ?: providers.firstOrNull { it.enabled && it.apiKey.isNotBlank() }
    }

    fun saveProvider(config: SttProviderConfig) {
        val normalized = config.copy(apiKey = normalizeSttApiKey(config.apiKey))
        val providers = loadProviders().toMutableList()
        val index = providers.indexOfFirst { it.id == normalized.id }
        if (index >= 0) providers[index] = normalized else providers += normalized
        val active = preferences().optString(ACTIVE_ID)
            ?.takeIf { id -> providers.any { it.id == id } }
            ?: normalized.id
        persist(providers, active)
    }

    fun saveProviderEnabled(id: String, enabled: Boolean) {
        val providers = loadProviders().map {
            if (it.id == id) it.copy(enabled = enabled) else it
        }
        val active = loadActiveProvider()?.id
            ?: providers.firstOrNull { it.enabled }?.id.orEmpty()
        persist(providers, active)
    }

    fun saveActiveProvider(id: String) {
        if (loadProviders().any { it.id == id && it.enabled }) {
            file.writeText(preferences().put(ACTIVE_ID, id).toString())
        }
    }

    fun deleteProvider(id: String) {
        val remaining = loadProviders().filterNot { it.id == id }
        val active = remaining.firstOrNull { it.enabled }?.id.orEmpty()
        persist(remaining, active)
    }

    fun snapshot(): JSONObject = JSONObject().apply {
        put("providers", JSONArray().apply {
            loadProviders().forEach { provider ->
                put(
                    JSONObject().apply {
                        put("id", provider.id)
                        put("kind", provider.kind.name)
                        put("name", provider.name)
                        put("apiKey", provider.apiKey)
                        put("model", provider.model)
                        put("enabled", provider.enabled)
                        put("language", provider.language)
                    },
                )
            }
        })
        put("activeId", preferences().optString(ACTIVE_ID))
    }

    fun applySnapshot(json: JSONObject, overwrite: Boolean) {
        val incoming = parseSnapshot(json)
        if (incoming.isEmpty() && json.optJSONArray("providers")?.length() ?: 0 > 0) return
        if (overwrite) {
            persist(incoming, json.optString("activeId"))
        } else {
            val local = loadProviders().toMutableList()
            incoming.forEach { provider ->
                if (local.none { it.id == provider.id }) local += provider
            }
            persist(local, preferences().optString(ACTIVE_ID))
        }
    }

    private fun parseSnapshot(json: JSONObject): List<SttProviderConfig> {
        val array = json.optJSONArray("providers") ?: JSONArray()
        return buildList {
            for (index in 0 until array.length()) {
                val item = array.optJSONObject(index) ?: continue
                val apiKey = normalizeSttApiKey(item.optString("apiKey"))
                if (apiKey.isBlank()) continue
                val kind = runCatching { SttProviderKind.valueOf(item.optString("kind")) }
                    .getOrDefault(SttProviderKind.GROQ)
                add(
                    SttProviderConfig(
                        id = item.optString("id").ifBlank { UUID.randomUUID().toString() },
                        kind = kind,
                        name = item.optString("name").ifBlank { kind.label },
                        apiKey = apiKey,
                        model = item.optString("model").ifBlank { defaultModel(kind) },
                        enabled = item.optBoolean("enabled", true),
                        language = item.optString("language").ifBlank { "en" },
                    ),
                )
            }
        }
    }

    private fun persist(providers: List<SttProviderConfig>, activeId: String) {
        val array = JSONArray().apply {
            providers.forEach { provider ->
                put(
                    JSONObject().apply {
                        put("id", provider.id)
                        put("kind", provider.kind.name)
                        put("name", provider.name)
                        put("encrypted_key", encrypt(provider.apiKey))
                        put("model", provider.model)
                        put("enabled", provider.enabled)
                        put("language", provider.language)
                    },
                )
            }
        }
        file.writeText(JSONObject().put(PROVIDERS, array.toString()).put(ACTIVE_ID, activeId).toString())
    }

    fun models(kind: SttProviderKind): List<String> = when (kind) {
        SttProviderKind.GROQ -> listOf("whisper-large-v3-turbo", "whisper-large-v3")
        SttProviderKind.DEEPGRAM -> listOf(
            "nova-3", "nova-3-medical", "nova-3-pharma",
            "nova-2", "nova-2-meeting", "nova-2-phonecall", "nova-2-finance",
            "nova-2-conversationalai", "nova-2-voicemail", "nova-2-video",
            "nova-2-medical", "nova-2-drivethru", "nova-2-automotive", "nova-2-atc",
            "nova", "nova-phonecall", "nova-medical",
            "enhanced", "enhanced-meeting", "enhanced-phonecall", "enhanced-finance",
            "base", "base-meeting", "base-phonecall", "base-finance",
            "base-conversationalai", "base-voicemail", "base-video",
            "whisper-tiny", "whisper-base", "whisper-small", "whisper-medium", "whisper-large",
        )
        SttProviderKind.GLADIA -> listOf("solaria-1", "solaria-3")
        SttProviderKind.ASSEMBLYAI -> listOf("universal-3-6-pro", "universal-3-5-pro", "universal-2")
    }

    fun defaultModel(kind: SttProviderKind): String = models(kind).first()

    private fun secretKey(): SecretKey = mcpSecretKey()

    private fun encrypt(value: String): String {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, secretKey())
        val encrypted = cipher.doFinal(value.toByteArray(Charsets.UTF_8))
        return Base64.getEncoder().encodeToString(cipher.iv) + ":" +
            Base64.getEncoder().encodeToString(encrypted)
    }

    private fun decrypt(value: String): String? {
        if (value.isBlank()) return null
        return runCatching {
            val parts = value.split(':', limit = 2)
            require(parts.size == 2)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(
                Cipher.DECRYPT_MODE,
                secretKey(),
                GCMParameterSpec(128, Base64.getDecoder().decode(parts[0])),
            )
            String(cipher.doFinal(Base64.getDecoder().decode(parts[1])), Charsets.UTF_8)
        }.getOrNull()
    }
}

internal fun normalizeSttApiKey(value: String): String {
    val trimmed = value.trim()
    return if (trimmed.startsWith("Bearer ", ignoreCase = true)) {
        trimmed.substring(7).trim()
    } else {
        trimmed
    }
}
