package com.irio

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.PointerEventType
import androidx.compose.ui.input.pointer.pointerInput
import kotlinx.coroutines.delay
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Window
import androidx.compose.ui.window.application
import androidx.compose.ui.window.rememberWindowState

fun main() {
    application {
        LinkRuntime.ensure()
        Window(
            onCloseRequest = ::exitApplication,
            title = "Irio",
            state = rememberWindowState(width = 1100.dp, height = 760.dp),
        ) {
            AppTheme {
                IrioApp()
            }
        }
    }
}

@Composable
private fun IrioApp() {
    val idleTracker = remember { ChatIdleTracker() }
    LaunchedEffect(idleTracker) {
        while (true) {
            delay(minOf(idleTracker.remainingUntilTimeoutMillis(), CHAT_IDLE_CHECKPOINT_MILLIS))
            idleTracker.persistIfDue()
            idleTracker.checkTimeout()
        }
    }
    DisposableEffect(idleTracker) {
        onDispose { idleTracker.persistNow() }
    }
    var screen by remember { mutableStateOf<Screen>(Screen.Chat) }
    CompositionLocalProvider(LocalChatIdleTracker provides idleTracker) {
        Box(
            Modifier.fillMaxSize()
                .pointerInput(idleTracker) {
                    awaitPointerEventScope {
                        while (true) {
                            val event = awaitPointerEvent(PointerEventPass.Initial)
                            if (event.type == PointerEventType.Press || event.type == PointerEventType.Scroll) {
                                idleTracker.recordInteraction()
                            }
                        }
                    }
                }
                .onPreviewKeyEvent { event ->
                    if (event.type == KeyEventType.KeyDown) idleTracker.recordInteraction()
                    false
                },
        ) {
        ChatScreen(onOpenSettings = { screen = Screen.Settings })
        when (val current = screen) {
            Screen.Chat -> Unit
            Screen.Settings -> SettingsScreen(
                onBack = { screen = Screen.Chat },
                onProviders = { screen = Screen.Providers },
                onLink = { screen = Screen.Link },
                onModel = { screen = Screen.Model },
                onProfile = { screen = Screen.Profile },
                onSearch = { screen = Screen.Search },
                onAbout = { screen = Screen.About },
                onSpeech = { screen = Screen.Speech },
                onAppearance = { screen = Screen.Appearance },
                onMemory = { screen = Screen.Memory },
                onMcp = { screen = Screen.Mcp },
                onLinuxSandbox = { screen = Screen.LinuxSandbox },
                onOther = { screen = Screen.Other },
                onPersonalization = { screen = Screen.SystemPrompt },
                onOpenSearchResult = { screen = it },
            )
            Screen.Profile -> ProfileSettingsScreen { screen = Screen.Settings }
            Screen.Search -> SearchSettingsScreen { screen = Screen.Settings }
            Screen.About -> AboutSettingsScreen { screen = Screen.Settings }
            Screen.Link -> LinkSettingsScreen(
                onBack = { screen = Screen.Settings },
            )
            Screen.Model -> ModelSettingsScreen(
                onBack = { screen = Screen.Settings },
                onTools = { screen = Screen.Tools },
            )
            Screen.Tools -> ToolSettingsScreen(onBack = { screen = Screen.Model })
            Screen.Speech -> SpeechSettingsScreen(
                onBack = { screen = Screen.Settings },
            )
            Screen.SystemPrompt -> SystemPromptSettingsScreen(
                onBack = { screen = Screen.Settings },
            )
            Screen.Appearance -> AppearanceSettingsScreen(
                onBack = { screen = Screen.Settings },
            )
            Screen.Memory -> MemorySettingsScreen(
                onBack = { screen = Screen.Settings },
            )
            Screen.Mcp -> McpSettingsScreen(
                onBack = { screen = Screen.Settings },
            )
            Screen.LinuxSandbox -> LinuxSandboxSettingsScreen(
                onBack = { screen = Screen.Settings },
            )
            Screen.Other -> OtherSettingsScreen(
                onBack = { screen = Screen.Settings },
            )
            Screen.Providers -> ProviderSettingsScreen(
                onBack = { screen = Screen.Settings },
                onOpenProvider = { screen = Screen.ProviderDetail(it) },
            )
            is Screen.ProviderDetail -> ProviderDetailScreen(
                providerId = current.id,
                onBack = { screen = Screen.Providers },
                onDeleted = { screen = Screen.Providers },
            )
        }
    }
    }
}
