package com.irio

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.compositeOver
import org.json.JSONObject
import kotlin.math.pow

enum class ResolvedTheme {
    LIGHT,
    DARK,
    AMOLED;

    val isDark: Boolean get() = this != LIGHT
}

enum class ThemePreference(val label: String, val stored: String) {
    SYSTEM("跟随系统", "system"),
    LIGHT("浅色", "light"),
    DARK("深色", "dark"),
    AMOLED("AMOLED", "amoled");

    fun resolve(systemDark: Boolean, autoAmoled: Boolean): ResolvedTheme = when (this) {
        SYSTEM -> when {
            !systemDark -> ResolvedTheme.LIGHT
            autoAmoled -> ResolvedTheme.AMOLED
            else -> ResolvedTheme.DARK
        }
        LIGHT -> ResolvedTheme.LIGHT
        DARK -> ResolvedTheme.DARK
        AMOLED -> ResolvedTheme.AMOLED
    }

    fun isDark(systemDark: Boolean): Boolean = resolve(systemDark, autoAmoled = false).isDark

    companion object {
        fun fromStored(value: String?): ThemePreference =
            entries.firstOrNull { it.stored.equals(value, ignoreCase = true) } ?: SYSTEM
    }
}

enum class AppLanguage(val label: String, val stored: String) {
    ZH_CN("简体中文", "zh-CN"),
    EN("English", "en");

    companion object {
        fun fromStored(value: String?): AppLanguage =
            entries.firstOrNull { it.stored.equals(value, ignoreCase = true) } ?: ZH_CN
    }
}

enum class AccentColor(val label: String, val stored: String, val color: Color) {
    BLACK("黑色", "black", Color.Black),
    BLUE("蓝色", "blue", Color(0xFF3B82F6)),
    PINK("粉色", "pink", Color(0xFFEC4899)),
    CYAN("青色", "cyan", Color(0xFF0E7490)),
    PURPLE("紫色", "purple", Color(0xFF7C3AED)),
    MONET("莫奈", "monet", Color(0xFF6750A4));

    fun onContent(): Color {
        val luminance = color.red * 0.299f + color.green * 0.587f + color.blue * 0.114f
        return if (luminance > 0.6f) Color.Black else Color.White
    }

    /** Pale solid tint for user bubbles. Not the raw accent. */
    fun softened(): Color = color.softened()

    companion object {
        fun fromStored(value: String?): AccentColor =
            entries.firstOrNull { it.stored.equals(value, ignoreCase = true) } ?: BLUE
    }
}

internal fun Color.softened(mix: Float = 0.22f): Color = Color(
    red = red * mix + (1f - mix),
    green = green * mix + (1f - mix),
    blue = blue * mix + (1f - mix),
)

/** [fraction] of this color over [base]. Used for dark user bubbles. */
internal fun Color.mixOver(base: Color, fraction: Float): Color {
    val keep = 1f - fraction
    return Color(
        red = red * fraction + base.red * keep,
        green = green * fraction + base.green * keep,
        blue = blue * fraction + base.blue * keep,
    )
}

internal data class UserBubbleColors(val background: Color, val content: Color)

internal fun userBubbleColors(
    backgroundColor: Color,
    accentColor: Color,
    onPanel: Color,
    onAccent: Color,
    editing: Boolean,
    opacityPercent: Int = 25,
): UserBubbleColors {
    if (editing) return UserBubbleColors(accentColor.copy(alpha = 0.16f), accentColor)
    val opacity = opacityPercent.coerceIn(0, 100)
    val fill = accentColor.copy(alpha = opacity / 100f)
    val content = when (opacity) {
        0 -> onPanel
        100 -> onAccent
        else -> {
            val visibleFill = fill.compositeOver(backgroundColor)
            listOf(onPanel, onAccent, Color.Black, Color.White).maxBy {
                wcagContrastRatio(it, visibleFill)
            }
        }
    }
    return UserBubbleColors(fill, content)
}

/** Dark destructive buttons keep white text at WCAG AA contrast (4.5:1 or higher). */
internal val darkDestructiveButtonColor = Color(0xFFD32F2F)
internal val darkDestructiveButtonContentColor = Color.White
internal val darkErrorTextColor = Color(0xFFEF5350)

internal fun wcagContrastRatio(first: Color, second: Color): Float {
    fun relativeLuminance(color: Color): Float {
        fun linear(channel: Float): Float =
            if (channel <= 0.04045f) channel / 12.92f else ((channel + 0.055f) / 1.055f).pow(2.4f)
        return 0.2126f * linear(color.red) + 0.7152f * linear(color.green) + 0.0722f * linear(color.blue)
    }
    val firstLuminance = relativeLuminance(first)
    val secondLuminance = relativeLuminance(second)
    return (maxOf(firstLuminance, secondLuminance) + 0.05f) /
        (minOf(firstLuminance, secondLuminance) + 0.05f)
}

internal const val DefaultInputCornerRadiusDp = 16
internal val InputCornerRadiusRange = 0..32

internal data class AppearanceControls(
    val inputCornerRadius: Int = DefaultInputCornerRadiusDp,
    val inputCornersMessageOnly: Boolean = false,
    val glassEnabled: Boolean = true,
    val textScaleMode: TextScaleMode = TextScaleMode.SYSTEM,
    val textScalePercent: Int = DefaultTextScalePercent,
    val enterToSend: Boolean = false,
    val longTextPaste: Boolean = false,
    val longTextPasteThreshold: Int = 10000,
    val imageUpload: ImageUploadOptions = ImageUploadOptions(),
    val showUserAvatar: Boolean = false,
    val font: AppFont = AppFont.SANS,
    val codeWrap: Boolean = false,
    val codeLineNumbers: Boolean = false,
)

object ThemeStore {
    private const val KEY = "theme_preference"
    private const val AUTO_AMOLED_KEY = "auto_amoled"
    private const val ACCENT_KEY = "accent_color"
    private const val LANGUAGE_KEY = "language"
    private const val CONTEXT_RING_KEY = "context_ring"
    private const val GLYPH_FADE_KEY = "glyph_fade"
    private const val MODEL_DIFF_KEY = "model_diff"
    private const val NEW_MESSAGE_SCROLL_KEY = "new_message_scroll"
    private const val COMPOSER_WRAP_ANIMATION_KEY = "composer_wrap_animation"
    private const val THINKING_BLOCK_KEY = "thinking_block"
    private const val MERGE_TOOL_CALLS_KEY = "merge_tool_calls"
    private const val MODEL_PICKER_ON_LEFT_KEY = "model_picker_on_left"

    private const val IMAGE_GENERATION_STREAMING_KEY = "image_generation_streaming"
    private const val BUBBLE_OPACITY_KEY = "bubble_opacity"
    private const val AUTO_RETRY_KEY = "auto_retry"
    private const val RETRY_LIMIT_KEY = "retry_limit"
    private const val RETRY_COOLDOWN_KEY = "retry_cooldown_seconds"

    private val initial = loadInitial()
    internal var controls by mutableStateOf(initial.controls)
        private set
    val textScaleMode get() = controls.textScaleMode
    val textScalePercent get() = controls.textScalePercent
    internal val imageUploadOptions get() = controls.imageUpload

    internal fun saveControls(transform: (AppearanceControls) -> AppearanceControls) {
        val next = transform(controls)
        if (next == controls) return
        controls = next
        updateAppearance {
            it.put("input_corner_radius", next.inputCornerRadius)
            it.put("input_corners_message_only", next.inputCornersMessageOnly)
            it.put("glass_enabled", next.glassEnabled)
            it.put("text_scale_mode", next.textScaleMode.stored)
            it.put("text_scale_percent", next.textScalePercent)
            it.put("enter_to_send", next.enterToSend)
            it.put("long_text_paste", next.longTextPaste)
            it.put("long_text_paste_threshold", next.longTextPasteThreshold)
            it.put("image_upload_compression", next.imageUpload.enabled)
            it.put("image_upload_quality", next.imageUpload.quality)
            it.put("image_upload_format", next.imageUpload.format.stored)
            it.put("show_user_avatar", next.showUserAvatar)
            it.put("app_font", next.font.stored)
            it.put("code_block_wrap", next.codeWrap)
            it.put("code_block_line_numbers", next.codeLineNumbers)
        }
    }
    var imageGenerationStreaming by mutableStateOf(initial.imageGenerationStreaming)
        private set

    fun saveImageGenerationStreaming(enabled: Boolean) {
        imageGenerationStreaming = enabled
        updateAppearance { it.put(IMAGE_GENERATION_STREAMING_KEY, enabled) }
    }

    var bubbleOpacity by mutableStateOf(initial.bubbleOpacity)
        private set

    fun saveBubbleOpacity(value: Int) {
        val next = value.coerceIn(0, 100)
        if (bubbleOpacity == next) return
        bubbleOpacity = next
        updateAppearance { it.put(BUBBLE_OPACITY_KEY, next) }
    }

    var retryOptions by mutableStateOf(initial.retryOptions)
        private set

    fun saveRetryOptions(options: ChatRetryOptions) {
        retryOptions = ChatRetryOptions(options.enabled, options.limit, options.cooldown)
        updateAppearance {
            it.put(AUTO_RETRY_KEY, options.enabled)
            it.put(RETRY_LIMIT_KEY, options.limit)
            it.put(RETRY_COOLDOWN_KEY, options.cooldown)
        }
    }
    var preference by mutableStateOf(initial.preference)
        private set
    var autoAmoled by mutableStateOf(initial.autoAmoled)
        private set
    var accent by mutableStateOf(initial.accent)
        private set
    var language by mutableStateOf(initial.language)
        private set
    /** 工具栏上的上下文占用圆环。默认关。 */
    var contextRing by mutableStateOf(initial.contextRing)
        private set
    var glyphFade by mutableStateOf(initial.glyphFade)
        private set
    var modelDiff by mutableStateOf(initial.modelDiff)
        private set
    var newMessageScroll by mutableStateOf(initial.newMessageScroll)
        private set
    /** 输入框换行时平滑延展。实验性，默认关。 */
    var composerWrapAnimation by mutableStateOf(initial.composerWrapAnimation)
        private set
    /** 显示思考块（进行中的思考内容和「已思考 x 秒」）。关闭后只剩「思考中」。默认开。 */
    var thinkingBlock by mutableStateOf(initial.thinkingBlock)
        private set
    /** 将同一条回复中的工具结果合并为一行。默认关。 */
    var mergeToolCalls by mutableStateOf(initial.mergeToolCalls)
        private set
    /** 模型切换器位于侧边栏按钮右侧，菜单模型列在左。默认关。 */
    var modelPickerOnLeft by mutableStateOf(initial.modelPickerOnLeft)
        private set

    fun save(value: ThemePreference) {
        if (preference == value) return
        preference = value
        updateAppearance { it.put(KEY, value.stored) }
    }

    fun saveAutoAmoled(enabled: Boolean) {
        if (autoAmoled == enabled) return
        autoAmoled = enabled
        updateAppearance { it.put(AUTO_AMOLED_KEY, enabled) }
    }

    fun saveAccent(value: AccentColor) {
        if (accent == value) return
        accent = value
        updateAppearance { it.put(ACCENT_KEY, value.stored) }
    }

    fun saveLanguage(value: AppLanguage) {
        if (language == value) return
        language = value
        updateAppearance { it.put(LANGUAGE_KEY, value.stored) }
    }

    fun saveGlyphFade(enabled: Boolean) {
        if (glyphFade == enabled) return
        glyphFade = enabled
        updateAppearance { it.put(GLYPH_FADE_KEY, enabled) }
    }

    fun saveModelDiff(enabled: Boolean) {
        if (modelDiff == enabled) return
        modelDiff = enabled
        updateAppearance { it.put(MODEL_DIFF_KEY, enabled) }
    }

    fun saveNewMessageScroll(enabled: Boolean) {
        if (newMessageScroll == enabled) return
        newMessageScroll = enabled
        updateAppearance { it.put(NEW_MESSAGE_SCROLL_KEY, enabled) }
    }

    fun saveComposerWrapAnimation(enabled: Boolean) {
        if (composerWrapAnimation == enabled) return
        composerWrapAnimation = enabled
        updateAppearance { it.put(COMPOSER_WRAP_ANIMATION_KEY, enabled) }
    }

    fun saveThinkingBlock(enabled: Boolean) {
        if (thinkingBlock == enabled) return
        thinkingBlock = enabled
        updateAppearance { it.put(THINKING_BLOCK_KEY, enabled) }
    }

    fun saveMergeToolCalls(enabled: Boolean) {
        if (mergeToolCalls == enabled) return
        mergeToolCalls = enabled
        updateAppearance { it.put(MERGE_TOOL_CALLS_KEY, enabled) }
    }

    fun saveModelPickerOnLeft(enabled: Boolean) {
        if (modelPickerOnLeft == enabled) return
        modelPickerOnLeft = enabled
        updateAppearance { it.put(MODEL_PICKER_ON_LEFT_KEY, enabled) }
    }

    fun saveContextRing(enabled: Boolean) {
        if (contextRing == enabled) return
        contextRing = enabled
        updateAppearance { it.put(CONTEXT_RING_KEY, enabled) }
    }

    private fun updateAppearance(update: (JSONObject) -> Unit) {
        val appearance = runCatching { JSONObject(AppPaths.appearanceFile.readText()) }
            .getOrElse { JSONObject() }
        update(appearance)
        AppPaths.appearanceFile.writeText(appearance.toString())
    }

    internal fun reload() {
        val loaded = loadInitial()
        preference = loaded.preference
        autoAmoled = loaded.autoAmoled
        accent = loaded.accent
        language = loaded.language
        contextRing = loaded.contextRing
        glyphFade = loaded.glyphFade
        modelDiff = loaded.modelDiff
        newMessageScroll = loaded.newMessageScroll
        composerWrapAnimation = loaded.composerWrapAnimation
        thinkingBlock = loaded.thinkingBlock
        mergeToolCalls = loaded.mergeToolCalls
        modelPickerOnLeft = loaded.modelPickerOnLeft
        retryOptions = loaded.retryOptions
        bubbleOpacity = loaded.bubbleOpacity
        imageGenerationStreaming = loaded.imageGenerationStreaming
        controls = loaded.controls
    }

    private fun loadInitial(): LoadedAppearance {
        val appearance = runCatching { JSONObject(AppPaths.appearanceFile.readText()) }.getOrNull()
        val controls = AppearanceControls(
            inputCornerRadius = (appearance?.optInt("input_corner_radius", DefaultInputCornerRadiusDp)
                ?: DefaultInputCornerRadiusDp).coerceIn(InputCornerRadiusRange),
            inputCornersMessageOnly = appearance?.optBoolean("input_corners_message_only") ?: false,
            glassEnabled = appearance?.optBoolean("glass_enabled", true) ?: true,
            textScaleMode = TextScaleMode.fromStored(appearance?.optString("text_scale_mode")),
            textScalePercent = (appearance?.optInt("text_scale_percent", DefaultTextScalePercent)
                ?: DefaultTextScalePercent).coerceIn(TextScalePercentRange),
            enterToSend = appearance?.optBoolean("enter_to_send") ?: false,
            longTextPaste = appearance?.optBoolean("long_text_paste") ?: false,
            imageUpload = ImageUploadOptions(
                appearance?.optBoolean("image_upload_compression", true) ?: true,
                (appearance?.optInt("image_upload_quality", 90) ?: 90).coerceIn(40, 100),
                ImageUploadFormat.entries.firstOrNull { it.stored == appearance?.optString("image_upload_format") } ?: ImageUploadFormat.WEBP,
            ),
            showUserAvatar = appearance?.optBoolean("show_user_avatar") ?: false,
            font = AppFont.entries.firstOrNull { it.stored == appearance?.optString("app_font") } ?: AppFont.SANS,
            codeWrap = appearance?.optBoolean("code_block_wrap") ?: false,
            codeLineNumbers = appearance?.optBoolean("code_block_line_numbers") ?: false,
            longTextPasteThreshold = (appearance?.optInt("long_text_paste_threshold", 10000) ?: 10000).coerceIn(1000, 50000),
        )
        val imageStreaming = appearance?.optBoolean(IMAGE_GENERATION_STREAMING_KEY, false) ?: false
        val bubbleOpacity = (appearance?.optInt(BUBBLE_OPACITY_KEY, 25) ?: 25).coerceIn(0, 100)
        val retry = ChatRetryOptions(
            enabled = appearance?.optBoolean(AUTO_RETRY_KEY, true) ?: true,
            maxRetries = (appearance?.optInt(RETRY_LIMIT_KEY, 5) ?: 5).coerceIn(1, 20),
            cooldownSeconds = (appearance?.optInt(RETRY_COOLDOWN_KEY, 10) ?: 10).coerceIn(0, 300),
        )
        val fromAppearance = appearance?.optString(KEY)?.takeIf { it.isNotBlank() }
        val autoAmoled = appearance?.optBoolean(AUTO_AMOLED_KEY, false) ?: false
        val accent = AccentColor.fromStored(appearance?.optString(ACCENT_KEY)?.takeIf { it.isNotBlank() })
        val language = AppLanguage.fromStored(appearance?.optString(LANGUAGE_KEY)?.takeIf { it.isNotBlank() })
        val contextRing = appearance?.optBoolean(CONTEXT_RING_KEY, false) ?: false
        val glyphFade = appearance?.optBoolean(GLYPH_FADE_KEY, false) ?: false
        val modelDiff = appearance?.optBoolean(MODEL_DIFF_KEY, false) ?: false
        val newMessageScroll = appearance?.optBoolean(NEW_MESSAGE_SCROLL_KEY, false) ?: false
        val composerWrapAnimation = appearance?.optBoolean(COMPOSER_WRAP_ANIMATION_KEY, false) ?: false
        val thinkingBlock = appearance?.optBoolean(THINKING_BLOCK_KEY, true) ?: true
        val mergeToolCalls = appearance?.optBoolean(MERGE_TOOL_CALLS_KEY, false) ?: false
        val modelPickerOnLeft = appearance?.optBoolean(MODEL_PICKER_ON_LEFT_KEY, false) ?: false
        if (fromAppearance != null) {
            return LoadedAppearance(
                ThemePreference.fromStored(fromAppearance),
                autoAmoled,
                accent,
                language,
                glyphFade,
                modelDiff,
                newMessageScroll,
                contextRing,
                thinkingBlock,
                composerWrapAnimation,
                mergeToolCalls,
                modelPickerOnLeft,
                retry,
                bubbleOpacity,
                imageStreaming,
                controls,
            )
        }
        val legacy = runCatching {
            JSONObject(AppPaths.providersFile.readText()).optString(KEY)
        }.getOrNull()?.takeIf { it.isNotBlank() }
        val preference = ThemePreference.fromStored(legacy)
        if (legacy != null) {
            updateAppearance { it.put(KEY, preference.stored) }
        }
        return LoadedAppearance(
            preference,
            autoAmoled,
            accent,
            language,
            glyphFade,
            modelDiff,
            newMessageScroll,
            contextRing,
            thinkingBlock,
            composerWrapAnimation,
            mergeToolCalls,
            modelPickerOnLeft,
            retry,
            bubbleOpacity,
            imageStreaming,
            controls,
            )
    }

    private data class LoadedAppearance(
        val preference: ThemePreference,
        val autoAmoled: Boolean,
        val accent: AccentColor,
        val language: AppLanguage,
        val glyphFade: Boolean,
        val modelDiff: Boolean,
        val newMessageScroll: Boolean,
        val contextRing: Boolean,
        val thinkingBlock: Boolean,
        val composerWrapAnimation: Boolean,
        val mergeToolCalls: Boolean,
        val modelPickerOnLeft: Boolean,
        val retryOptions: ChatRetryOptions,
        val bubbleOpacity: Int,
        val imageGenerationStreaming: Boolean,
        val controls: AppearanceControls,
    )
}
