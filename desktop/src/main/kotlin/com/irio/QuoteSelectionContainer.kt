package com.irio

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.text.selection.rememberSelectionState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex
import com.composables.ui.components.Button
import com.composables.ui.components.ButtonSize
import com.composables.ui.components.ButtonStyle
import com.composables.ui.components.Text

@Composable
internal fun QuoteSelectionContainer(
    onQuote: (String) -> Unit,
    content: @Composable () -> Unit,
) {
    val selection = rememberSelectionState()
    val currentOnQuote = rememberUpdatedState(onQuote)
    val excerpt = selection.selectedTexts.joinToString("\n") { it.text }.trim()
    Box {
        if (excerpt.isNotBlank()) {
            Button(
                onClick = {
                    currentOnQuote.value(excerpt)
                    selection.clear()
                },
                style = ButtonStyle.Ghost,
                buttonSize = ButtonSize.Small,
                shape = ContinuousCapsule,
                modifier = Modifier
                    .align(Alignment.TopEnd)
                    .zIndex(1f)
                    .padding(4.dp),
            ) {
                Text(tr("引用"))
            }
        }
        SelectionContainer(state = selection, content = content)
    }
}
