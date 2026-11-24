package com.irio

import java.io.File
import org.jetbrains.skia.EncodedImageFormat
import org.jetbrains.skia.Image

internal enum class ImageUploadFormat(val stored: String, val label: String, val mime: String, val format: EncodedImageFormat) {
    WEBP("webp", "WebP", "image/webp", EncodedImageFormat.WEBP),
    JPEG("jpeg", "JPEG", "image/jpeg", EncodedImageFormat.JPEG),
}

internal data class ImageUploadOptions(
    val enabled: Boolean = true,
    val quality: Int = 90,
    val format: ImageUploadFormat = ImageUploadFormat.WEBP,
)

internal data class PreparedImage(val mime: String, val bytes: ByteArray)

/** Encodes still images only. Attachments on disk and animated images retain their original data. */
internal fun ChatAttachment.prepareImageUpload(options: ImageUploadOptions = ThemeStore.imageUploadOptions): PreparedImage {
    val file = File(filePath)
    val bytes = file.readBytes()
    if (!options.enabled || !isImage || bytes.size > 50 * 1024 * 1024 || isAnimatedImage(bytes)) {
        return PreparedImage(mimeType, bytes)
    }
    val converted = runCatching {
        Image.makeFromEncoded(bytes).use { image ->
            require(image.width.toLong() * image.height <= 24_000_000)
            image.encodeToData(options.format.format, options.quality.coerceIn(40, 100))?.use { it.bytes }
        }
    }.getOrNull()
    return if (converted == null) PreparedImage(mimeType, bytes) else PreparedImage(options.format.mime, converted)
}

private fun isAnimatedImage(bytes: ByteArray): Boolean {
    fun marker(index: Int, text: String): Boolean = bytes.size >= index + text.length &&
        text.indices.all { bytes[index + it] == text[it].code.toByte() }
    if (marker(0, "GIF")) return true
    if (marker(8, "WEBP") && marker(12, "VP8X") && bytes.size > 20 && bytes[20].toInt() and 2 != 0) return true
    return marker(1, "PNG") && bytes.asSequence().take(1024).windowed(4).any {
        it[0] == 'a'.code.toByte() && it[1] == 'c'.code.toByte() && it[2] == 'T'.code.toByte() && it[3] == 'L'.code.toByte()
    }
}
