package com.irio

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.UriHandler

@Composable
internal fun WithPronunciationLinks(recordings: Map<String, PronunciationRecording>, content: @Composable () -> Unit) {
    val fallback = LocalUriHandler.current
    val handler = remember(recordings, fallback) {
        object : UriHandler {
            override fun openUri(uri: String) {
                if (uri.startsWith("irio-pronunciation:")) {
                    recordings[uri.removePrefix("irio-pronunciation:")]?.audioUrl?.let(fallback::openUri)
                } else fallback.openUri(uri)
            }
        }
    }
    CompositionLocalProvider(LocalUriHandler provides handler, content = content)
}
