package com.irio

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.composables.ui.components.Switch
import com.composables.ui.components.Text
import com.composables.ui.theme.colors
import com.composables.ui.theme.onPanelColor
import com.composables.ui.theme.panelColor
import com.composeunstyled.theme.Theme
import com.kyant.shapes.RoundedRectangle

@Composable
internal fun DesktopAppearanceControls() {
    val options = ThemeStore.controls
    Text(tr("输入框圆角"), modifier = Modifier.fillMaxWidth()
        .background(Theme[colors][panelColor], RoundedRectangle(options.inputCornerRadius.dp))
        .padding(12.dp), color = Theme[colors][onPanelColor])
    SettingsSlider(tr("输入框圆角"), options.inputCornerRadius, InputCornerRadiusRange,
        onValueChange = { value -> ThemeStore.saveControls { it.copy(inputCornerRadius = value) } }, valueLabel = { "$it dp" })
    AnimatedVisibility(options.inputCornerRadius != DefaultInputCornerRadiusDp) {
        AppearanceToggle("只调整消息输入框", options.inputCornersMessageOnly) { value ->
            ThemeStore.saveControls { it.copy(inputCornersMessageOnly = value) }
        }
    }
    AppearanceToggle("毛玻璃", options.glassEnabled) { value -> ThemeStore.saveControls { it.copy(glassEnabled = value) } }
    AppearanceToggle("自定义文字缩放", options.textScaleMode == TextScaleMode.CUSTOM) { value ->
        ThemeStore.saveControls { it.copy(textScaleMode = if (value) TextScaleMode.CUSTOM else TextScaleMode.SYSTEM) }
    }
    AnimatedVisibility(options.textScaleMode == TextScaleMode.CUSTOM) {
        SettingsSlider(tr("文字缩放"), options.textScalePercent, TextScalePercentRange,
            onValueChange = { value -> ThemeStore.saveControls { it.copy(textScalePercent = value) } }, valueLabel = { "$it%" })
    }
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
        Text(tr("非衬线体"), color = Theme[colors][onPanelColor])
        Text(tr("衬线体"), color = Theme[colors][onPanelColor], fontFamily = LoraFontFamily)
    }
    AppearanceToggle("使用衬线体", options.font == AppFont.SERIF) { value ->
        ThemeStore.saveControls { it.copy(font = if (value) AppFont.SERIF else AppFont.SANS) }
    }
    AppearanceToggle("代码块自动换行", options.codeWrap) { value -> ThemeStore.saveControls { it.copy(codeWrap = value) } }
    AppearanceToggle("代码块行号", options.codeLineNumbers) { value -> ThemeStore.saveControls { it.copy(codeLineNumbers = value) } }
    AppearanceToggle("显示用户头像", options.showUserAvatar) { value -> ThemeStore.saveControls { it.copy(showUserAvatar = value) } }
    AppearanceToggle("上传图片压缩", options.imageUpload.enabled) { value ->
        ThemeStore.saveControls { it.copy(imageUpload = it.imageUpload.copy(enabled = value)) }
    }
    AnimatedVisibility(options.imageUpload.enabled) {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            SettingsSlider(tr("图片压缩质量"), options.imageUpload.quality, 40..100,
                onValueChange = { value -> ThemeStore.saveControls { it.copy(imageUpload = it.imageUpload.copy(quality = value)) } },
                valueLabel = { "$it%" })
            AppearanceToggle("转换为 JPEG", options.imageUpload.format == ImageUploadFormat.JPEG) { value ->
                val format = if (value) ImageUploadFormat.JPEG else ImageUploadFormat.WEBP
                ThemeStore.saveControls { it.copy(imageUpload = it.imageUpload.copy(format = format)) }
            }
        }
    }
    AppearanceToggle("回车发送", options.enterToSend) { value -> ThemeStore.saveControls { it.copy(enterToSend = value) } }
    AppearanceToggle("长文本粘贴为文件", options.longTextPaste) { value -> ThemeStore.saveControls { it.copy(longTextPaste = value) } }
    AnimatedVisibility(options.longTextPaste) {
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            SettingsSlider(tr("长文本长度"), options.longTextPasteThreshold / 1000, 1..50,
                onValueChange = { value -> ThemeStore.saveControls { it.copy(longTextPasteThreshold = value * 1000) } },
                valueLabel = { (it * 1000).toString() })
        }
    }
}

@Composable
private fun AppearanceToggle(label: String, value: Boolean, onChange: (Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(tr(label), Modifier.weight(1f), color = Theme[colors][onPanelColor])
        Switch(checked = value, onCheckedChange = onChange)
    }
}
