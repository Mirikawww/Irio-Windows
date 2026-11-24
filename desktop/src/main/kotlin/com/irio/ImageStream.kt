package com.irio

import java.io.BufferedReader

internal fun readImageSse(reader: BufferedReader, cancelled: () -> Boolean, onEvent: (String, String) -> Boolean) {
    var name = ""
    val data = StringBuilder()
    fun flush(): Boolean {
        val payload = data.toString()
        data.setLength(0)
        val event = name
        name = ""
        return payload.isNotBlank() && onEvent(payload, event)
    }
    while (!cancelled()) {
        val line = reader.readLine() ?: break
        when {
            line.isEmpty() -> if (flush()) return
            line.startsWith("event:") -> name = line.substring(6).trim()
            line.startsWith("data:") -> {
                if (data.isNotEmpty()) data.append('\n')
                data.append(line.substring(5).removePrefix(" "))
            }
        }
    }
    if (!cancelled()) flush()
}
