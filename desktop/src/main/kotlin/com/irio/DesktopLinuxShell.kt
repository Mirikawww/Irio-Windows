package com.irio

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.TimeUnit
import javax.swing.SwingUtilities

internal data class DesktopLinuxJob(val id: String, val command: String)

internal data class DesktopLinuxTracked(
    val id: String,
    val command: String,
    val output: String,
    val truncated: Boolean,
    val running: Boolean,
    val exitCode: Int?,
    val stopped: Boolean,
)

private class RunningLinuxJob(
    val command: String,
    val conversationId: String,
    val process: Process,
) {
    val output = StringBuilder()
    var truncated = false
    var stopped = false
    var notify = true
}

internal data class DesktopLinuxFinished(
    val id: String,
    val command: String,
    val output: String,
    val truncated: Boolean,
    val exitCode: Int,
    val stopped: Boolean,
    val conversationId: String,
)

internal object DesktopLinuxSession {
    private val jobs = ConcurrentHashMap<String, RunningLinuxJob>()
    private val finishedJobs = ArrayDeque<DesktopLinuxTracked>()
    private val jobListeners = CopyOnWriteArrayList<() -> Unit>()
    private var finishedListener: ((DesktopLinuxFinished) -> Unit)? = null
    private const val FINISHED_LIMIT = 20

    fun layout(): LinuxSandboxLayout = LinuxSandboxLayout(File(AppPaths.root, "linux-sandbox"))

    fun home(): File = File(layout().root, "home").apply { mkdirs() }

    fun wslAvailable(): Boolean = runCatching {
        val process = ProcessBuilder("wsl.exe", "-e", "true")
            .redirectErrorStream(true)
            .start()
        val finished = process.waitFor(8, TimeUnit.SECONDS)
        if (!finished) process.destroyForcibly()
        finished && process.exitValue() == 0
    }.getOrDefault(false)

    suspend fun run(
        command: String,
        cancellation: ChatRequestCancellation,
    ): LinuxSandboxCommandProgress = withContext(Dispatchers.IO) {
        val process = ProcessBuilder("wsl.exe", "--cd", home().absolutePath, "--", "sh", "-c", command)
            .redirectErrorStream(true)
            .start()
        readProcess(process, cancellation)
    }

    fun startBackground(command: String, conversationId: String): String? = runCatching {
        val id = UUID.randomUUID().toString().take(8)
        val process = ProcessBuilder("wsl.exe", "--cd", home().absolutePath, "--", "sh", "-c", command)
            .redirectErrorStream(true)
            .start()
        val job = RunningLinuxJob(command, conversationId, process)
        jobs[id] = job
        Thread({ drainBackground(id, job) }, "irio-linux-$id").apply { isDaemon = true }.start()
        notifyLinuxJobs()
        id
    }.getOrNull()

    fun onFinished(listener: (DesktopLinuxFinished) -> Unit): () -> Unit {
        finishedListener = listener
        return { if (finishedListener === listener) finishedListener = null }
    }

    private fun drainBackground(id: String, job: RunningLinuxJob) {
        try {
            val reader = job.process.inputStream.bufferedReader()
            while (true) {
                val line = reader.readLine() ?: break
                if (job.output.length > 12_000) {
                    job.truncated = true
                    continue
                }
                if (job.output.isNotEmpty()) job.output.append('\n')
                job.output.append(line)
            }
        } catch (_: Exception) {
        } finally {
            runCatching { job.process.waitFor() }
            val code = runCatching { job.process.exitValue() }.getOrDefault(-1)
            jobs.remove(id)
            rememberFinished(job.toTracked(id, running = false, exitCode = code))
            notifyLinuxJobs()
            if (job.notify) {
                val finished = DesktopLinuxFinished(
                    id = id,
                    command = job.command,
                    output = job.output.toString(),
                    truncated = job.truncated,
                    exitCode = code,
                    stopped = job.stopped,
                    conversationId = job.conversationId,
                )
                val listener = finishedListener
                if (listener != null) {
                    if (SwingUtilities.isEventDispatchThread()) listener(finished) else SwingUtilities.invokeLater { listener(finished) }
                }
            }
        }
    }

    fun runningJobs(): List<DesktopLinuxJob> =
        jobs.entries
            .filter { it.value.process.isAlive }
            .map { (id, job) -> DesktopLinuxJob(id, job.command) }
            .sortedBy { it.id }

    fun find(id: String): DesktopLinuxTracked? {
        jobs[id]?.let { job ->
            return job.toTracked(id, running = job.process.isAlive, exitCode = if (job.process.isAlive) null else runCatching { job.process.exitValue() }.getOrNull())
        }
        synchronized(finishedJobs) { return finishedJobs.firstOrNull { it.id == id } }
    }

    fun tracked(): List<DesktopLinuxTracked> {
        val live = jobs.entries.mapNotNull { (id, job) ->
            if (!job.process.isAlive) null else job.toTracked(id, running = true, exitCode = null)
        }.sortedBy { it.id }
        val done = synchronized(finishedJobs) { finishedJobs.toList() }
        return live + done
    }

    private fun rememberFinished(tracked: DesktopLinuxTracked) {
        synchronized(finishedJobs) {
            finishedJobs.removeAll { it.id == tracked.id }
            finishedJobs.addLast(tracked)
            while (finishedJobs.size > FINISHED_LIMIT) finishedJobs.removeFirst()
        }
    }

    fun subscribeJobs(listener: () -> Unit): () -> Unit {
        jobListeners.add(listener)
        return { jobListeners.remove(listener) }
    }

    private fun notifyLinuxJobs() {
        val snapshot = jobListeners.toList()
        val dispatch = { snapshot.forEach { it() } }
        if (SwingUtilities.isEventDispatchThread()) dispatch() else SwingUtilities.invokeLater(dispatch)
    }

    fun listBackground(): String = desktopLinuxBackgroundList(tracked())

    fun statusBackground(id: String): String = desktopLinuxBackgroundStatus(find(id))

    fun stopBackground(id: String, notify: Boolean = true): String {
        val job = jobs[id]
        if (job == null) {
            val done = synchronized(finishedJobs) { finishedJobs.firstOrNull { it.id == id } }
            return if (done != null) tr("后台命令 %s 已经结束。").format(id) else tr("没有这条后台命令。")
        }
        if (!job.process.isAlive) return tr("后台命令 %s 已经结束。").format(id)
        job.notify = notify
        job.stopped = true
        job.process.destroyForcibly()
        return tr("已停止后台命令 %s。").format(id)
    }

    private fun readProcess(
        process: Process,
        cancellation: ChatRequestCancellation,
    ): LinuxSandboxCommandProgress {
        val output = StringBuilder()
        val started = System.nanoTime()
        val limit = TimeUnit.SECONDS.toNanos(120)
        val reader = process.inputStream.bufferedReader()
        try {
            while (true) {
                if (cancellation.isCancelled()) {
                    process.destroyForcibly()
                    throw CancellationException()
                }
                if (System.nanoTime() - started > limit) {
                    process.destroyForcibly()
                    return LinuxSandboxCommandProgress(output.toString(), timedOut = true)
                }
                if (reader.ready()) {
                    val line = reader.readLine() ?: break
                    if (output.isNotEmpty()) output.append('\n')
                    output.append(line)
                    if (output.length > 64_000) {
                        process.destroyForcibly()
                        return LinuxSandboxCommandProgress(output.toString(), truncated = true)
                    }
                } else if (!process.isAlive) {
                    break
                } else {
                    Thread.sleep(30)
                }
            }
            val rest = reader.readText()
            if (rest.isNotEmpty()) {
                if (output.isNotEmpty()) output.append('\n')
                output.append(rest.trimEnd())
            }
            val code = process.waitFor()
            return LinuxSandboxCommandProgress(output.toString(), exitCode = code)
        } finally {
            process.destroy()
        }
    }
}

private fun RunningLinuxJob.toTracked(id: String, running: Boolean, exitCode: Int?): DesktopLinuxTracked =
    DesktopLinuxTracked(
        id = id,
        command = command,
        output = output.toString(),
        truncated = truncated,
        running = running,
        exitCode = exitCode,
        stopped = stopped,
    )

internal fun linuxBackgroundTerminalEvent(command: DesktopLinuxTracked): ProcessEvent =
    ProcessEvent(
        id = 0L,
        kind = ProcessEventKind.TOOL,
        content = linuxSandboxTerminalTranscript(
            command = command.command,
            output = command.output,
            exitCode = if (command.running) null else command.exitCode,
            truncated = command.truncated,
        ),
        live = command.running,
        toolName = DesktopLinuxShellTool.NAME,
    )

internal fun desktopLinuxBackgroundList(commands: List<DesktopLinuxTracked>): String {
    if (commands.isEmpty()) return tr("没有后台命令。")
    val running = commands.filter { it.running }
    val done = commands.filter { !it.running }
    return buildString {
        append(tr("运行中 %s 条").format(running.size))
        running.forEach { command ->
            append('\n')
            append(desktopLinuxBackgroundBrief(command))
        }
        if (done.isNotEmpty()) {
            append("\n\n")
            append(tr("已结束 %s 条").format(done.size))
            done.forEach { command ->
                append('\n')
                append(desktopLinuxBackgroundBrief(command))
            }
        }
    }
}

internal fun desktopLinuxBackgroundStatus(command: DesktopLinuxTracked?): String {
    if (command == null) return tr("没有这条后台命令。")
    val state = when {
        command.running -> tr("运行中")
        command.stopped -> tr("已停止")
        else -> tr("已结束")
    }
    return buildString {
        append(tr("编号 %s").format(command.id))
        append('\n')
        append(tr("命令：%s").format(command.command))
        append('\n')
        append(tr("状态：%s").format(state))
        if (!command.running && command.exitCode != null) {
            append('\n')
            append(tr("退出码 %s").format(command.exitCode))
        }
        append('\n')
        append(tr("输出："))
        if (command.output.isNotEmpty()) {
            append('\n')
            append(command.output.trimEnd())
        }
        if (command.truncated) {
            append('\n')
            append(tr("输出已截断"))
        }
    }
}

private fun desktopLinuxBackgroundBrief(command: DesktopLinuxTracked): String {
    val state = when {
        command.running -> tr("运行中")
        command.stopped -> tr("已停止")
        else -> tr("退出码 %s").format(command.exitCode ?: -1)
    }
    return "${command.id}  ${command.command}  $state"
}

internal fun desktopLinuxCompletionText(commands: List<DesktopLinuxFinished>): String = buildString {
    append(tr("后台命令已结束。"))
    commands.forEach { command ->
        append("\n\n")
        append(tr("编号 %s").format(command.id))
        append('\n')
        append(tr("命令：%s").format(command.command))
        append('\n')
        append(tr("状态：%s").format(if (command.stopped) tr("已停止") else tr("已结束")))
        append('\n')
        append(tr("退出码 %s").format(command.exitCode))
        append('\n')
        append(tr("输出："))
        if (command.output.isNotEmpty()) {
            append('\n')
            append(command.output.trimEnd())
        }
        if (command.truncated) {
            append('\n')
            append(tr("输出已截断"))
        }
    }
}

internal object DesktopLinuxShellTool {
    const val NAME = "linux_shell"
    const val BACKGROUND = "linux_background"

    fun description(limit: Int, background: Boolean): String {
        val cap = if (limit == LinuxSandboxStore.COMMANDS_UNLIMITED) "" else tr(" 每次最多 %s 条命令。").format(limit)
        val back = if (background) {
            " " + tr("要留在后台的命令放进 background，不要给普通命令加 &。用 linux_background 列出、查看一条的输出，或按编号停止。")
        } else ""
        return tr("在这台电脑的 WSL Linux 里按顺序运行命令。工作目录会保留，路径是沙箱 home。") +
            " " + tr("调用时传 {\"commands\":[\"第一条\",\"第二条\"]}。") + back + cap
    }
}

internal class DesktopLinuxShellToolProvider : ToolProvider {
    override val id: String = "linux-shell"

    private fun stateFile(): File = DesktopLinuxSession.layout().stateFile

    override fun definitions(protocol: ProviderProtocol): List<JSONObject> {
        val limit = LinuxSandboxStore.loadCommandsPerCall(stateFile())
        val background = LinuxSandboxStore.loadBackgroundEnabled(stateFile())
        return buildList {
            add(schema(protocol, DesktopLinuxShellTool.NAME, DesktopLinuxShellTool.description(limit, background), background))
            if (background) add(schema(protocol, DesktopLinuxShellTool.BACKGROUND, tr("查看或停止 WSL 后台命令。传 {\"action\":\"list\"} 看运行中和已结束的，{\"action\":\"status\",\"id\":\"编号\"} 看一条的输出，或 {\"action\":\"stop\",\"id\":\"编号\"} 停止。"), false))
        }
    }

    override fun handles(name: String): Boolean =
        name == DesktopLinuxShellTool.NAME || name == DesktopLinuxShellTool.BACKGROUND

    override suspend fun execute(call: ChatToolCall, context: ToolExecutionContext): ToolExecutionResult {
        if (call.name == DesktopLinuxShellTool.BACKGROUND) return background(call, context)
        val file = stateFile()
        val limit = LinuxSandboxStore.loadCommandsPerCall(file)
        val backgroundOn = LinuxSandboxStore.loadBackgroundEnabled(file)
        val selection = linuxSandboxSelectCommands(call.arguments, limit, backgroundOn)
        val finished = mutableListOf<String>()
        var transcript = ""
        suspend fun publish(current: String? = null) {
            transcript = linuxSandboxJoinSections(finished + listOfNotNull(current))
            context.onUpdate(ChatStreamUpdate(toolActive = true, toolName = DesktopLinuxShellTool.NAME, toolOutput = transcript))
        }
        return try {
            if (!LinuxSandboxStore.loadEnabled(file) || !DesktopLinuxSession.wslAvailable()) {
                return ToolExecutionResult(tr("Linux 沙盒已关闭，或这台电脑没有可用的 WSL。"))
            }
            if (selection.commands.isEmpty() && selection.background.isEmpty()) {
                val message = if (selection.backgroundIgnored > 0) {
                    tr("后台命令已关闭，未启动 %s 条。").format(selection.backgroundIgnored)
                } else {
                    tr("命令为空")
                }
                return ToolExecutionResult(message)
            }
            for (command in selection.commands) {
                if (context.cancellation.isCancelled()) throw CancellationException()
                val normalized = linuxSandboxNormalizeCommand(command)
                if (normalized == null) {
                    val message = if (command.trim().isEmpty()) tr("命令为空") else tr("命令太长")
                    finished += linuxSandboxTerminalTranscript(command, message)
                    publish()
                    continue
                }
                val progress = DesktopLinuxSession.run(normalized, context.cancellation)
                finished += linuxSandboxTerminalTranscript(
                    command,
                    progress.output,
                    exitCode = progress.exitCode,
                    timedOut = progress.timedOut,
                    truncated = progress.truncated,
                )
                publish()
            }
            for (command in selection.background) {
                if (context.cancellation.isCancelled()) throw CancellationException()
                val normalized = linuxSandboxNormalizeCommand(command)
                if (normalized == null) {
                    val message = if (command.trim().isEmpty()) tr("命令为空") else tr("命令太长")
                    finished += linuxSandboxTerminalTranscript(command, message)
                    publish()
                    continue
                }
                val id = DesktopLinuxSession.startBackground(normalized, context.conversationId)
                val message = if (id != null) tr("已在后台运行，编号 %s").format(id) else tr("无法启动后台命令。")
                finished += linuxSandboxTerminalTranscript(command, message)
                publish()
            }
            if (selection.backgroundIgnored > 0) {
                finished += tr("后台命令已关闭，未启动 %s 条。").format(selection.backgroundIgnored)
                publish()
            }
            if (selection.skipped > 0) {
                finished += tr("已达到单次命令上限，其余 %s 条未运行。").format(selection.skipped)
                publish()
            }
            ToolExecutionResult(transcript)
        } finally {
            context.onUpdate(
                ChatStreamUpdate(toolActive = false, toolName = DesktopLinuxShellTool.NAME, toolContent = transcript),
            )
        }
    }

    private suspend fun background(call: ChatToolCall, context: ToolExecutionContext): ToolExecutionResult {
        context.onUpdate(ChatStreamUpdate(toolActive = true, toolName = DesktopLinuxShellTool.BACKGROUND))
        return try {
            if (!LinuxSandboxStore.loadBackgroundEnabled(stateFile())) {
                return ToolExecutionResult(tr("后台命令已关闭。"))
            }
            val json = runCatching { JSONObject(call.arguments) }.getOrNull()
            val action = json?.optString("action").orEmpty().trim().lowercase()
            val id = json?.optString("id").orEmpty().trim()
            val message = when (action) {
                "", "list" -> DesktopLinuxSession.listBackground()
                "status" -> DesktopLinuxSession.statusBackground(id)
                "stop" -> DesktopLinuxSession.stopBackground(id, notify = false)
                else -> tr("未知操作")
            }
            ToolExecutionResult(message)
        } finally {
            context.onUpdate(ChatStreamUpdate(toolActive = false, toolName = DesktopLinuxShellTool.BACKGROUND))
        }
    }

    private fun schema(protocol: ProviderProtocol, name: String, description: String, background: Boolean): JSONObject {
        val properties = JSONObject()
        if (name == DesktopLinuxShellTool.BACKGROUND) {
            properties.put(
                "action",
                JSONObject()
                    .put("type", "string")
                    .put("enum", JSONArray().put("list").put("status").put("stop"))
                    .put("description", "list: running count and one line per tracked command. status: one command's detail. stop: stop that command."),
            )
            properties.put(
                "id",
                JSONObject()
                    .put("type", "string")
                    .put("description", "Background command id. Empty string when action is list."),
            )
        } else {
            properties.put("commands", JSONObject().put("type", "array").put("items", JSONObject().put("type", "string")))
            if (background) {
                properties.put("background", JSONObject().put("type", "array").put("items", JSONObject().put("type", "string")))
            }
        }
        val parameters = JSONObject()
            .put("type", "object")
            .put("properties", properties)
            .put("additionalProperties", false)
        if (name == DesktopLinuxShellTool.BACKGROUND) {
            parameters.put("required", JSONArray().put("action").put("id"))
        }
        return when (protocol) {
            ProviderProtocol.CHAT_COMPLETIONS, ProviderProtocol.MINIMAX_VIDEO -> JSONObject().put("type", "function").put(
                "function",
                JSONObject().put("name", name).put("description", description).put("parameters", parameters),
            )
            ProviderProtocol.RESPONSES -> JSONObject().put("type", "function").put("name", name)
                .put("description", description).put("parameters", parameters).put("strict", true)
            ProviderProtocol.ANTHROPIC -> JSONObject().put("name", name).put("description", description).put("input_schema", parameters)
            ProviderProtocol.GEMINI -> GeminiProtocol.declaration(name, description, parameters)
            ProviderProtocol.GEMINI_INTERACTIONS -> GeminiInteractionsProtocol.declaration(name, description, parameters)
        }
    }
}
