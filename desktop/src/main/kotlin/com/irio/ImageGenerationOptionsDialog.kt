package com.irio

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.input.rememberTextFieldState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.composables.ui.components.Button
import com.composables.ui.components.ButtonStyle
import com.composables.ui.components.Text

@Composable
internal fun ImageGenerationOptionsDialog(providerId: String, model: String, onClose: () -> Unit) {
    var options by remember(providerId, model) { mutableStateOf(ImageGenerationStore.load(providerId, model)) }
    val ratioInput = rememberTextFieldState(options.aspectRatio?.label.orEmpty())
    var invalidRatio by remember { mutableStateOf(false) }
    IrioAlertDialog(visible = true, onDismissRequest = onClose) {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            DialogTitle(tr("图片生成参数"))
            ImageOptionChoices(tr("分辨率"), ImageResolution.entries, options.resolution, { it.label }) {
                options = options.copy(resolution = it)
            }
            ProviderField(tr("宽高比（留空为自动）"), ratioInput, KeyboardType.Text, trailingSpace = false)
            if (invalidRatio) Text(tr("宽高比无效"), color = irioErrorTextColor())
            ImageOptionChoices(tr("背景"), ImageBackground.entries, options.background, { tr(it.label) }) {
                options = options.copy(background = it)
            }
            ImageOptionChoices(tr("质量"), ImageQuality.entries, options.quality, { tr(it.label) }) {
                options = options.copy(quality = it)
            }
            DialogButtonRow(
                confirmLabel = tr("保存"),
                onConfirm = {
                    val input = ratioInput.text.toString().trim()
                    val ratio = ImageAspectRatio.parse(input)
                    invalidRatio = input.isNotEmpty() && ratio == null
                    if (!invalidRatio) {
                        ImageGenerationStore.save(providerId, model, options.copy(aspectRatio = ratio))
                        onClose()
                    }
                },
                onCancel = onClose,
            )
        }
    }
}

@Composable
private fun <T> ImageOptionChoices(label: String, choices: List<T>, chosen: T, itemLabel: (T) -> String, onChoose: (T) -> Unit) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(label, Modifier.weight(1f))
        choices.forEach { item ->
            Button(onClick = { onChoose(item) }, style = if (item == chosen) ButtonStyle.Secondary else ButtonStyle.Ghost) {
                Text(itemLabel(item))
            }
        }
    }
}
