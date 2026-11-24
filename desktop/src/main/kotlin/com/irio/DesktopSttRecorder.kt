package com.irio

import java.io.File
import javax.sound.sampled.AudioFileFormat
import javax.sound.sampled.AudioFormat
import javax.sound.sampled.AudioInputStream
import javax.sound.sampled.AudioSystem
import javax.sound.sampled.TargetDataLine
import kotlin.concurrent.thread

/** A recording is opened only by clicking the microphone and released on stop or disposal. */
internal class DesktopSttRecorder {
    private var recording: Recording? = null

    @Synchronized fun start(): Boolean {
        if (recording != null) return false
        val format = AudioFormat(16_000f, 16, 1, true, false)
        val line = runCatching { AudioSystem.getTargetDataLine(format) }.getOrNull() ?: return false
        val file = runCatching { File.createTempFile("irio-stt-", ".wav") }.getOrElse {
            line.close()
            return false
        }
        return runCatching {
            line.open(format)
            line.start()
            val worker = thread(name = "irio-stt-recorder", isDaemon = true) {
                runCatching { AudioSystem.write(AudioInputStream(line), AudioFileFormat.Type.WAVE, file) }
            }
            recording = Recording(line, file, worker)
            true
        }.getOrElse {
            line.close()
            file.delete()
            false
        }
    }

    @Synchronized fun stop(): File? {
        val current = recording ?: return null
        recording = null
        current.line.close()
        current.worker.join(2_000L)
        if (current.worker.isAlive || current.file.length() <= 44) {
            current.file.delete()
            return null
        }
        return current.file
    }

    fun cancel() { stop()?.delete() }

    private data class Recording(val line: TargetDataLine, val file: File, val worker: Thread)
}
