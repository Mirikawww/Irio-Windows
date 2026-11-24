package com.irio

import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.composables.ui.components.Button
import com.composables.ui.components.ButtonStyle
import com.composables.ui.components.ButtonSize
import com.composables.ui.components.Text
import com.composables.ui.theme.colors
import com.composables.ui.theme.mutedColor
import com.composables.ui.theme.onPanelColor
import com.composables.ui.theme.secondaryColor
import com.composeunstyled.theme.Theme
import com.kyant.shapes.RoundedRectangle

@Composable
internal fun DesktopCodeBody(code: String, language: String?, style: TextStyle) {
    val clipboard = LocalClipboardManager.current
    val lines = remember(code) { code.lines() }
    val wrap = ThemeStore.controls.codeWrap
    val numbered = ThemeStore.controls.codeLineNumbers
    val ink = Theme[colors][onPanelColor]
    val muted = Theme[colors][mutedColor]
    Column(Modifier.fillMaxWidth().background(Theme[colors][secondaryColor], RoundedRectangle(12.dp)).padding(8.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(language.orEmpty(), modifier = Modifier.weight(1f), color = muted)
            Button(onClick = { clipboard.setText(AnnotatedString(code)) }, style = ButtonStyle.Ghost, buttonSize = ButtonSize.Small) {
                Text(tr("复制"))
            }
        }
        Column(Modifier.then(if (wrap) Modifier.fillMaxWidth() else Modifier.horizontalScroll(rememberScrollState()))) {
            for ((index, line) in lines.withIndex()) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (numbered) BasicText((index + 1).toString(), Modifier.width(36.dp),
                        style = style.copy(color = muted, textAlign = TextAlign.End))
                    BasicText(line.ifEmpty { " " }, modifier = if (wrap) Modifier.weight(1f) else Modifier,
                        style = style.copy(color = ink), softWrap = wrap)
                }
            }
        }
    }
}
