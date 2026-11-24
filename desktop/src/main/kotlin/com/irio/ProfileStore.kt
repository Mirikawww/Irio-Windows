package com.irio

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.input.rememberTextFieldState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.toComposeImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.composables.ui.components.Button
import com.composables.ui.components.ButtonStyle
import com.composables.ui.components.Icon
import com.composables.ui.components.Text
import com.composables.ui.theme.colors
import com.composables.ui.theme.onPanelColor
import com.composables.ui.theme.panelColor
import com.composeunstyled.theme.Theme
import java.awt.RenderingHints
import java.awt.image.BufferedImage
import java.io.File
import javax.imageio.ImageIO
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject

internal object ProfileStore {
    private val preferences get() = File(AppPaths.root, "profile/settings.json")
    private val avatarFile get() = File(AppPaths.root, "profile/avatar.png")
    var name by mutableStateOf(readName())
        private set
    var avatar by mutableStateOf(readAvatar())
        private set

    fun saveName(raw: String) {
        val value = raw.trim().replace(Regex("\\s+"), " ").take(32)
        preferences.parentFile.mkdirs()
        preferences.writeText(JSONObject().put("display_name", value).put("display_name_explicit", value.isNotEmpty()).toString())
        name = value
    }

    suspend fun saveAvatar(source: File): Boolean {
        val saved = withContext(Dispatchers.IO) {
            runCatching {
                require(source.length() in 1..32L * 1024 * 1024)
                val image = ImageIO.read(source) ?: return@runCatching null
                val edge = minOf(image.width, image.height)
                val startX = (image.width - edge) / 2
                val startY = (image.height - edge) / 2
                val cropped = BufferedImage(256, 256, BufferedImage.TYPE_INT_ARGB)
                val graphics = cropped.createGraphics()
                try {
                    graphics.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC)
                    graphics.drawImage(image, 0, 0, 256, 256, startX, startY, startX + edge, startY + edge, null)
                } finally { graphics.dispose() }
                avatarFile.parentFile.mkdirs()
                check(ImageIO.write(cropped, "png", avatarFile))
                cropped.toComposeImageBitmap()
            }.getOrNull()
        } ?: return false
        avatar = saved
        return true
    }

    fun clearAvatar() {
        if (!avatarFile.exists() || avatarFile.delete()) avatar = null
    }

    fun reload() {
        name = readName()
        avatar = readAvatar()
    }

    private fun readName() = runCatching { JSONObject(preferences.readText()).optString("display_name").take(32) }.getOrDefault("")
    private fun readAvatar(): ImageBitmap? = runCatching { ImageIO.read(avatarFile)?.toComposeImageBitmap() }.getOrNull()
}

@Composable
internal fun ProfileAvatar(modifier: Modifier = Modifier) {
    Box(modifier.clip(CircleShape).background(Theme[colors][panelColor]), contentAlignment = Alignment.Center) {
        val avatar = ProfileStore.avatar
        if (avatar == null) Icon(IrioIcons.UserRound, contentDescription = null, tint = Theme[colors][onPanelColor], modifier = Modifier.size(20.dp))
        else Image(avatar, contentDescription = null, modifier = Modifier.matchParentSize(), contentScale = ContentScale.Crop)
    }
}

@Composable
internal fun ProfileSettingsScreen(onBack: () -> Unit) {
    val name = rememberTextFieldState(ProfileStore.name)
    val scope = rememberCoroutineScope()
    var error by androidx.compose.runtime.remember { mutableStateOf(false) }
    SettingsPageScaffold(title = tr("我"), onBack = onBack) {
        SettingsSectionCard {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                ProfileAvatar(Modifier.size(48.dp))
                Button(onClick = {
                    val file = FilePickers.pickPhotos().firstOrNull() ?: return@Button
                    scope.launch { error = !ProfileStore.saveAvatar(file) }
                }, style = ButtonStyle.Secondary) { Text(tr("更换头像")) }
                if (ProfileStore.avatar != null) Button(onClick = ProfileStore::clearAvatar, style = ButtonStyle.Ghost) {
                    Text(tr("移除头像"))
                }
            }
            if (error) Text(tr("无法读取头像"), color = irioErrorTextColor())
            ProviderField(tr("显示名称"), name, KeyboardType.Text, trailingSpace = false)
            Button(onClick = { ProfileStore.saveName(name.text.toString()) }, style = ButtonStyle.Secondary) { Text(tr("保存")) }
        }
    }
}
