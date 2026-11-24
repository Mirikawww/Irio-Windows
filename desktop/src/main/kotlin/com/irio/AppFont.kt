package com.irio

import androidx.compose.runtime.Composable
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.platform.Font

internal enum class AppFont(val stored: String) { SANS("sans"), SERIF("serif") }

internal val LoraFontFamily by lazy {
    FontFamily(listOf(FontWeight.Normal, FontWeight.Medium, FontWeight.SemiBold, FontWeight.Bold).flatMap { weight ->
        listOf(
            Font("fonts/lora_variable.ttf", weight, FontStyle.Normal,
                variationSettings = FontVariation.Settings(FontVariation.weight(weight.weight))),
            Font("fonts/lora_italic_variable.ttf", weight, FontStyle.Italic,
                variationSettings = FontVariation.Settings(FontVariation.weight(weight.weight))),
        )
    })
}

@Composable
internal fun currentAppFont(): FontFamily? = if (ThemeStore.controls.font == AppFont.SERIF) LoraFontFamily else null
