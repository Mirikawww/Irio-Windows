package com.irio

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.input.rememberTextFieldState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.composables.ui.components.Text
import com.composables.ui.theme.colors
import com.composables.ui.theme.mutedColor
import com.composables.ui.theme.onBackgroundColor
import com.composables.ui.theme.primaryColor
import com.composeunstyled.theme.Theme
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Returns true while the settings home is displaying search results. */
@Composable
internal fun SettingsSearchControl(open: (Screen) -> Unit): Boolean {
    val field = rememberTextFieldState()
    ProviderField(tr("搜索设置"), field, KeyboardType.Text)
    val query = field.text.toString().trim().take(80)
    if (query.isEmpty()) return false
    val language = ThemeStore.language
    val hits by produceState<List<SettingsSearchHit>?>(null, query, language) {
        value = withContext(Dispatchers.Default) { searchSettings(query, label = { translate(language, it) }) }
    }
    val primary = Theme[colors][primaryColor]
    val content = Theme[colors][onBackgroundColor]
    hits?.let { results ->
        if (results.isEmpty()) Text(tr("没有匹配的设置"), color = Theme[colors][mutedColor])
        for (hit in results) {
            Column(Modifier.fillMaxWidth().clickable { open(hit.destination) }.padding(horizontal = 8.dp, vertical = 10.dp)) {
                BasicText(buildAnnotatedString {
                    append(hit.title)
                    hit.ranges.forEach { addStyle(SpanStyle(color = primary), it.first, it.last + 1) }
                }, style = TextStyle(color = content, fontSize = 16.sp))
                if (hit.page != hit.title) Text(hit.page, color = Theme[colors][mutedColor], fontSize = 13.sp)
            }
        }
    }
    return true
}
