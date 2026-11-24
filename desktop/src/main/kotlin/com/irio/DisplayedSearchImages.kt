package com.irio

import androidx.compose.foundation.Image
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.toComposeImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.composables.ui.components.Text
import com.composables.ui.theme.colors
import com.composables.ui.theme.mutedColor
import com.composeunstyled.theme.Theme
import java.awt.Desktop
import java.io.File
import java.net.URI
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject

@Composable
internal fun DisplayedSearchImages(content: String) {
    val images = remember(content) {
        runCatching {
            val array = JSONObject(content).getJSONArray("images")
            (0 until minOf(array.length(), 5)).mapNotNull(array::optJSONObject)
        }.getOrDefault(emptyList())
    }
    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        for (item in images) {
            val title = item.optString("title")
            val source = item.optString("source_url").takeIf(::validRemoteAttachmentUrl)
            val path = item.optString("file_path")
            val bitmap by produceState<ImageBitmap?>(null, path) {
                value = withContext(Dispatchers.IO) {
                    runCatching {
                        val file = File(path).canonicalFile
                        if (file.parentFile != AppPaths.attachments.canonicalFile || file.length() !in 1L..5 * 1024 * 1024L) return@runCatching null
                        org.jetbrains.skia.Image.makeFromEncoded(file.readBytes()).use { it.toComposeImageBitmap() }
                    }.getOrNull()
                }
            }
            Column(Modifier.width(160.dp).then(if (source != null) Modifier.clickable {
                runCatching { Desktop.getDesktop().browse(URI(source)) }
            } else Modifier), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                bitmap?.let { Image(it, contentDescription = title, modifier = Modifier.fillMaxWidth().height(96.dp), contentScale = ContentScale.Crop) }
                Text(title, color = Theme[colors][mutedColor], fontSize = 13.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}
