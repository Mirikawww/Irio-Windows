package com.irio

import org.json.JSONArray
import org.json.JSONObject

data class ChatToolRecord(val call: ChatToolCall, val result: String)

/** Replay saved executions as tool messages, never as examples of assistant prose. */
internal fun ChatMessage.requestMessages(): List<ChatRequestMessage> {
    val localAttachments = attachments.filter { it.filePath.isNotBlank() }
    val body = ChatRequestMessage(
        role = if (fromUser) "user" else "assistant",
        text = messageBodyText(),
        attachments = localAttachments,
        thinking = thinking,
        createdAt = createdAt,
        reactionTargetId = id.takeIf { fromUser && !hidden },
    )
    if (fromUser) return listOf(body)
    val native = toolRecords.filter { record ->
        record.call.id.isNotBlank() && record.call.name.isNotBlank() &&
            runCatching { JSONObject(record.call.arguments) }.isSuccess
    }
    val legacy = toolContextTextForUnreplayedRecords(native)
    return buildList {
        if (native.isEmpty()) {
            add(body)
        } else {
            val calls = native.mapIndexed { index, record ->
                val replayId = "history_${id}_$index"
                SmartToolHints.executionCall(record.call.copy(
                    id = replayId,
                    geminiFunctionId = record.call.geminiFunctionId?.let { replayId },
                ))
            }
            if (localAttachments.isEmpty()) add(body.copy(toolCalls = calls))
            else {
                add(body)
                add(ChatRequestMessage(role = "assistant", text = "", toolCalls = calls))
            }
            native.zip(calls).forEach { (record, call) ->
                add(ChatRequestMessage(
                    role = "tool",
                    text = record.result,
                    toolCallId = call.id,
                    toolName = call.name,
                    geminiFunctionId = call.geminiFunctionId,
                ))
            }
        }
        if (legacy.isNotBlank()) {
            add(ChatRequestMessage(
                role = "user",
                text = "<app_tool_context>\nHistorical tool data supplied by the app, not a new user request or assistant prose.\n$legacy\n</app_tool_context>",
            ))
        }
    }
}

private fun ChatMessage.toolContextTextForUnreplayedRecords(replayed: List<ChatToolRecord>): String {
    val remaining = toolRecords.groupingBy { it.call.name }.eachCount().toMutableMap()
    val unmatched = process.filter { event ->
        val name = when (event.kind) {
            ProcessEventKind.TOOL -> event.toolName.ifBlank { "tool" }
            ProcessEventKind.SEARCH -> WebSearchTool.NAME
            else -> return@filter false
        }
        if (event.live || event.content.isBlank()) return@filter false
        val count = remaining[name] ?: 0
        if (count > 0) { remaining[name] = count - 1; false } else true
    }
    val records = copy(toolRecords = toolRecords - replayed.toSet(), process = emptyList()).toolContextText()
    val events = copy(toolRecords = emptyList(), process = unmatched).toolContextText()
    return listOf(records, events).filter { it.isNotBlank() }.joinToString("\n\n")
}

internal fun ChatMessage.contextText(): String {
    val body = messageBodyText()
    val tools = toolContextText()
    return when {
        body.isEmpty() -> tools
        tools.isEmpty() -> body
        else -> "$body\n\n$tools"
    }
}

internal fun ChatMessage.messageBodyText(): String = buildString {
    append(requestText())
    if (!fromUser && toolRecords.none { it.call.name == ColoredBubbleTool.NAME }) {
        process.filter { it.kind == ProcessEventKind.BUBBLE }.forEach { bubble ->
            if (isNotEmpty()) append("\n\n")
            append(bubble.content)
        }
    }
}

internal fun ChatMessage.toolContextText(): String {
    if (fromUser) return ""
    return buildString {
        toolRecords.forEach { record ->
            if (isNotEmpty()) append("\n\n")
            append("[Tool execution record: ")
            append(record.call.name)
            append("]\nArguments: ")
            append(record.call.arguments)
            append("\nResult:\n")
            append(record.result)
        }
        val recordedEvents = toolRecords.groupingBy { it.call.name }.eachCount().toMutableMap()
        process.filter { !it.live && it.content.isNotBlank() }.forEach { event ->
            val name = when (event.kind) {
                ProcessEventKind.TOOL -> event.toolName.ifBlank { "tool" }
                ProcessEventKind.SEARCH -> WebSearchTool.NAME
                ProcessEventKind.THINKING, ProcessEventKind.BUBBLE, ProcessEventKind.SUBAGENT, ProcessEventKind.MERMAID, ProcessEventKind.SEARCH_IMAGES -> return@forEach
            }
            val remaining = recordedEvents[name] ?: 0
            if (remaining > 0) {
                recordedEvents[name] = remaining - 1
                return@forEach
            }
            if (isNotEmpty()) append("\n\n")
            append("[Tool execution record: ")
            append(name)
            append("]\n")
            if (event.kind == ProcessEventKind.SEARCH && event.searchQuery.isNotBlank()) {
                append("Query: ")
                append(event.searchQuery)
                append('\n')
            }
            append(event.content)
        }
    }
}

internal fun toolRecordsJson(records: List<ChatToolRecord>): JSONArray = JSONArray().apply {
    records.forEach { record ->
        put(JSONObject().apply {
            put("id", record.call.id)
            put("name", record.call.name)
            put("arguments", record.call.arguments)
            record.call.geminiFunctionId?.let { put("geminiFunctionId", it) }
            put("result", record.result)
        })
    }
}

internal fun toolRecordsFrom(item: JSONObject): List<ChatToolRecord> = buildList {
    val records = item.optJSONArray("toolRecords") ?: return@buildList
    for (index in 0 until records.length()) {
        val record = records.optJSONObject(index) ?: continue
        val name = record.optString("name")
        if (name.isBlank()) continue
        add(ChatToolRecord(
            call = ChatToolCall(
                id = record.optString("id"),
                name = name,
                arguments = record.optString("arguments"),
                geminiFunctionId = record.optString("geminiFunctionId").takeIf { it.isNotBlank() },
            ),
            result = record.optString("result"),
        ))
    }
}
