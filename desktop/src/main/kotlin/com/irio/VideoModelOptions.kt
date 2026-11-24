package com.irio

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.composables.ui.components.Button
import com.composables.ui.components.ButtonStyle
import com.composables.ui.components.Text

@Composable
internal fun VideoModelOptions(model: String, options: VideoGenerationOptions, onChange: (VideoGenerationOptions) -> Unit) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(tr("分辨率"), Modifier.weight(1f))
            val available = VideoGenerationOptions.resolutionsFor(model)
            Button(style = ButtonStyle.Ghost, onClick = {
                val next = available[(available.indexOf(options.resolution) + 1) % available.size]
                onChange(options.copy(resolution = next))
            }) { Text(options.resolution) }
        }
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(tr("宽高比"), Modifier.weight(1f))
            val ratios = VideoGenerationOptions.ratios
            Button(style = ButtonStyle.Ghost, onClick = {
                val next = ratios[(ratios.indexOf(options.ratio) + 1) % ratios.size]
                onChange(options.copy(ratio = next))
            }) { Text(options.ratio) }
        }
        SettingsSlider(tr("视频时长"), options.duration, VideoGenerationOptions.durationsFor(model),
            onValueChange = { onChange(options.copy(duration = it)) }, valueLabel = { "${it}s" })
    }
}
