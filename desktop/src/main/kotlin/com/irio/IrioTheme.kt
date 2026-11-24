package com.irio

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import com.kyant.shapes.RoundedRectangle
import com.kyant.shapes.UnevenRoundedRectangle
import com.composables.ui.theme.ColorScheme
import com.composables.ui.theme.ComposablesTheme
import com.composables.ui.theme.LocalColorScheme
import com.composables.ui.theme.alphas
import com.composables.ui.theme.backgroundColor
import com.composables.ui.theme.borderColor
import com.composables.ui.theme.buttonShape
import com.composables.ui.theme.colors
import com.composables.ui.theme.controlColor
import com.composables.ui.theme.defaultIndication as defaultIndicationToken
import com.composables.ui.theme.defaultTextSelectionColors as defaultTextSelectionColorsToken
import com.composables.ui.theme.destructiveColor
import com.composables.ui.theme.dialogShape
import com.composables.ui.theme.disabledAlpha
import com.composables.ui.theme.fieldColor
import com.composables.ui.theme.fieldShape
import com.composables.ui.theme.indications
import com.composables.ui.theme.inverseIndication
import com.composables.ui.theme.largeShape
import com.composables.ui.theme.mediumShape
import com.composables.ui.theme.menuShape
import com.composables.ui.theme.mutedColor
import com.composables.ui.theme.onBackgroundColor
import com.composables.ui.theme.onControlColor
import com.composables.ui.theme.onDestructiveColor
import com.composables.ui.theme.onFieldColor
import com.composables.ui.theme.onPanelColor
import com.composables.ui.theme.onPrimaryColor
import com.composables.ui.theme.onSecondaryColor
import com.composables.ui.theme.onSelectedControlColor
import com.composables.ui.theme.overlayShadow
import com.composables.ui.theme.panelColor
import com.composables.ui.theme.primaryColor
import com.composables.ui.theme.raisedShadow
import com.composables.ui.theme.ringColor
import com.composables.ui.theme.scrimColor
import com.composables.ui.theme.secondaryColor
import com.composables.ui.theme.selectedControlColor
import com.composables.ui.theme.shadows
import com.composables.ui.theme.shapes
import com.composables.ui.theme.sheetShape
import com.composables.ui.theme.smallShape
import com.composables.ui.theme.switchSelectedTrackColor
import com.composables.ui.theme.switchThumbColor
import com.composables.ui.theme.switchTrackColor
import com.composables.ui.theme.textSelectionColors
import com.composables.ui.theme.thumbColor
import com.composeunstyled.LocalContentColor
import com.composeunstyled.LocalTextStyle
import com.composeunstyled.theme.Theme
import com.composeunstyled.theme.ThemeComposable
import com.composeunstyled.theme.buildTheme

@Composable
fun AppTheme(content: @Composable () -> Unit) {
    val preference = ThemeStore.preference
    val resolvedTheme = preference.resolve(
        systemDark = isSystemInDarkTheme(),
        autoAmoled = ThemeStore.autoAmoled,
    )
    val darkTheme = resolvedTheme.isDark
    val colorScheme = if (darkTheme) ColorScheme.Dark else ColorScheme.Light

    CompositionLocalProvider(
        LocalColorScheme provides colorScheme,
        LocalAmoledTheme provides (resolvedTheme == ResolvedTheme.AMOLED),
        LocalResolvedTheme provides resolvedTheme,
    ) {
        ComposablesTheme {
            SurfaceOverride { ProvideAppTextScale(content) }
        }
    }
}

private val LocalAmoledTheme = staticCompositionLocalOf { false }

/**
 * Dynamic, unlike [LocalColorScheme]. A static color scheme does not invalidate
 * skipped message rows, so bubbles and reply text keep the previous theme.
 */
internal val LocalResolvedTheme = compositionLocalOf { ResolvedTheme.LIGHT }

@Composable
internal fun observeIrioTheme() {
    LocalResolvedTheme.current
    ThemeStore.preference
    ThemeStore.autoAmoled
    ThemeStore.accent
}

@Composable
internal fun currentUserBubbleColors(editing: Boolean): UserBubbleColors {
    return userBubbleColors(
        backgroundColor = Theme[colors][backgroundColor],
        accentColor = Theme[colors][primaryColor],
        onPanel = Theme[colors][onPanelColor],
        onAccent = Theme[colors][onPrimaryColor],
        editing = editing,
        opacityPercent = ThemeStore.bubbleOpacity,
    )
}

@Composable
internal fun irioErrorTextColor(): Color =
    if (LocalResolvedTheme.current.isDark) darkErrorTextColor else Theme[colors][destructiveColor]

@Composable
internal fun accentDisplayColor(accent: AccentColor): Color = accent.color

private val SurfaceOverride: ThemeComposable = buildTheme {
    val amoled = LocalAmoledTheme.current
    val darkTheme = LocalColorScheme.current == ColorScheme.Dark
    properties[colors] = mapOf(
        backgroundColor to if (amoled) Color.Black else Theme[colors][backgroundColor],
        onBackgroundColor to Theme[colors][onBackgroundColor],
        panelColor to if (amoled) Color(0xFF121212) else Theme[colors][panelColor],
        onPanelColor to Theme[colors][onPanelColor],
        mutedColor to Theme[colors][mutedColor],
        primaryColor to ThemeStore.accent.color,
        onPrimaryColor to if (ThemeStore.accent == AccentColor.BLACK) {
            if (amoled) Color.Black else Theme[colors][onPrimaryColor]
        } else {
            ThemeStore.accent.onContent()
        },
        secondaryColor to if (amoled) Color(0xFF121212) else Theme[colors][secondaryColor],
        onSecondaryColor to Theme[colors][onSecondaryColor],
        controlColor to if (amoled) Color(0xFF1A1A1A) else Theme[colors][controlColor],
        onControlColor to Theme[colors][onControlColor],
        thumbColor to Theme[colors][thumbColor],
        // Off-track stays monochrome. On-track follows a non-black accent; black
        // keeps the existing monochrome selected track.
        switchTrackColor to if (darkTheme) Color(0xFF3A3A3A) else Theme[colors][switchTrackColor],
        switchSelectedTrackColor to if (ThemeStore.accent == AccentColor.BLACK) {
            if (darkTheme) Color.Black else Theme[colors][switchSelectedTrackColor]
        } else {
            ThemeStore.accent.color
        },
        switchThumbColor to if (darkTheme) Color.White else Theme[colors][switchThumbColor],
        selectedControlColor to if (amoled) Color(0xFF222222) else Theme[colors][selectedControlColor],
        onSelectedControlColor to Theme[colors][onSelectedControlColor],
        // White destructive-button text is 4.98:1 against #D32F2F in dark and AMOLED modes.
        destructiveColor to if (darkTheme) darkDestructiveButtonColor else Theme[colors][destructiveColor],
        onDestructiveColor to if (darkTheme) darkDestructiveButtonContentColor else Theme[colors][onDestructiveColor],
        borderColor to if (amoled) Color(0xFF2A2A2A) else Theme[colors][borderColor],
        fieldColor to if (amoled) Color(0xFF121212) else Theme[colors][fieldColor],
        onFieldColor to Theme[colors][onFieldColor],
        scrimColor to Theme[colors][scrimColor],
        // Text fields draw their own direct border; suppress the library's
        // outer focus ring so focused fields do not get a second outline.
        ringColor to Color.Transparent,
    )
    // Touch geometry is pinned above. These match Composables UI touch radii, with G2 corners.
    properties[shapes] = mapOf(
        smallShape to RoundedRectangle(6.dp),
        mediumShape to RoundedRectangle(12.dp),
        largeShape to RoundedRectangle(16.dp),
        buttonShape to RoundedRectangle(100.dp),
        dialogShape to RoundedRectangle(16.dp),
        sheetShape to UnevenRoundedRectangle(topStart = 24.dp, topEnd = 24.dp),
        menuShape to RoundedRectangle(16.dp),
        fieldShape to RoundedRectangle((if (ThemeStore.controls.inputCornersMessageOnly) DefaultInputCornerRadiusDp
            else ThemeStore.controls.inputCornerRadius).dp),
    )
    properties[shadows] = mapOf(
        raisedShadow to Theme[shadows][raisedShadow],
        overlayShadow to Theme[shadows][overlayShadow],
    )
    properties[alphas] = mapOf(
        disabledAlpha to Theme[alphas][disabledAlpha],
    )
    properties[indications] = mapOf(
        defaultIndicationToken to Theme[indications][defaultIndicationToken],
        inverseIndication to Theme[indications][inverseIndication],
    )
    properties[textSelectionColors] = mapOf(
        defaultTextSelectionColorsToken to Theme[textSelectionColors][defaultTextSelectionColorsToken],
    )
    defaultIndication = Theme[indications][defaultIndicationToken]
    defaultTextStyle = LocalTextStyle.current.let { style ->
        currentAppFont()?.let { style.copy(fontFamily = it) } ?: style
    }
    defaultContentColor = LocalContentColor.current
}
