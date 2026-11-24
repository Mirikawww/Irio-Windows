package com.irio

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.input.InputTransformation
import androidx.compose.foundation.text.input.TextFieldLineLimits
import androidx.compose.foundation.text.input.maxLength
import androidx.compose.foundation.text.input.rememberTextFieldState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.KeyboardArrowDown
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material3.Scaffold
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.composables.ui.components.Button
import com.composables.ui.components.ButtonSize
import com.composables.ui.components.ButtonStyle
import com.composables.ui.components.DropdownMenu
import com.composables.ui.components.DropdownMenuAlignment
import com.composables.ui.components.DropdownMenuItem
import com.composables.ui.components.DropdownMenuPanel
import com.composables.ui.components.Icon
import com.composables.ui.components.IconButton
import com.composables.ui.components.Text
import com.composables.ui.components.Switch
import com.composables.ui.components.TextField
import com.composables.ui.theme.backgroundColor
import com.composables.ui.theme.colors
import com.composables.ui.theme.fieldShape
import com.composables.ui.theme.mutedColor
import com.composables.ui.theme.onBackgroundColor
import com.composables.ui.theme.onPanelColor

import com.composeunstyled.theme.Theme

@Composable
internal fun SearchSettingsScreen(onBack: () -> Unit) {
    var provider by remember { mutableStateOf(SearchStore.loadProvider()) }
    var providerMenuOpen by remember { mutableStateOf(false) }
    val apiKey = rememberTextFieldState(SearchStore.loadApiKey(provider))
    val imageKey = rememberTextFieldState(SearchStore.loadImageApiKey())
    var imageLimit by remember { mutableIntStateOf(SearchStore.loadImageMaxResults()) }
    val latestImageLimit by rememberUpdatedState(imageLimit)
    var maxResults by remember { mutableIntStateOf(SearchStore.loadMaxResults(provider)) }
    fun switchProvider(next: SearchProvider) {
        if (next == provider) {
            providerMenuOpen = false
            return
        }
        SearchStore.saveApiKey(apiKey.text.toString(), provider)
        SearchStore.saveMaxResults(maxResults, provider)
        SearchStore.saveProvider(next)
        provider = next
        providerMenuOpen = false
        apiKey.edit {
            replace(0, length, SearchStore.loadApiKey(next))
        }
        maxResults = SearchStore.loadMaxResults(next)
    }

    val latestProvider by rememberUpdatedState(provider)
    val latestMax by rememberUpdatedState(maxResults)
    DisposableEffect(apiKey) {
        onDispose {
            SearchStore.saveApiKey(apiKey.text.toString(), latestProvider)
            SearchStore.saveMaxResults(latestMax, latestProvider)
            SearchStore.saveImageApiKey(imageKey.text.toString())
            SearchStore.saveImageMaxResults(latestImageLimit)
        }
    }
    SettingsPageScaffold(title = tr("搜索"), onBack = onBack) {
        SettingsSectionCard {
            DropdownMenu(
                expanded = providerMenuOpen,
                onExpandedChange = { providerMenuOpen = it },
                modifier = Modifier.fillMaxWidth(),
                alignment = DropdownMenuAlignment.End,
                panel = {
                    DropdownMenuPanel {
                        SearchProvider.entries.forEach { option ->
                            DropdownMenuItem(
                                onClick = { switchProvider(option) },
                                modifier = Modifier.fillMaxWidth(),
                            ) { Text(tr(option.label), color = Theme[colors][onPanelColor]) }
                        }
                    }
                },
            ) {
                val interactionSource = remember { MutableInteractionSource() }
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable(
                            interactionSource = interactionSource,
                            indication = null,
                            onClick = { providerMenuOpen = !providerMenuOpen },
                        ),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(tr("搜索提供商"), color = Theme[colors][onPanelColor])
                        Text(tr(provider.label), color = Theme[colors][mutedColor], fontSize = 13.sp)
                    }
                    IconButton(
                        onClick = { providerMenuOpen = !providerMenuOpen },
                        style = ButtonStyle.Ghost,
                        buttonSize = ButtonSize.Small,
                        shape = CircleShape,
                        modifier = Modifier.size(32.dp),
                        interactionSource = interactionSource,
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.KeyboardArrowDown,
                            contentDescription = tr("选择搜索提供方"),
                            tint = Theme[colors][onPanelColor],
                            modifier = Modifier.size(20.dp),
                        )
                    }
                }
            }
            ProviderField(
                label = tr("%s API 密钥").format(tr(provider.label)),
                state = apiKey,
                keyboardType = KeyboardType.Password,
                mask = true,
                trailingSpace = false,
            )
            SettingsSlider(
                label = tr("单次搜索上限"),
                value = maxResults,
                valueRange = provider.maxResultsMin..provider.maxResultsMax,
                onValueChange = { maxResults = provider.clampMaxResults(it) },
            )
        }
        SettingsSectionCard {
            ProviderField("SerpAPI", imageKey, KeyboardType.Password, mask = true, trailingSpace = false)
            SettingsSlider(tr("单次图片搜索上限"), imageLimit, SearchStore.IMAGE_RESULTS_MIN..SearchStore.IMAGE_RESULTS_MAX,
                onValueChange = { imageLimit = it })
        }
    }
}
