package com.irio

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.composables.ui.components.BottomSheet
import com.composables.ui.components.BottomSheetDetent
import com.composables.ui.components.Button
import com.composables.ui.components.ButtonStyle
import com.composables.ui.components.Switch
import com.composables.ui.components.Text
import com.composables.ui.components.rememberBottomSheetState
import com.composables.ui.theme.colors
import com.composables.ui.theme.mutedColor
import com.composables.ui.theme.onPanelColor
import com.composeunstyled.theme.Theme
import java.awt.Desktop
import java.net.URI
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

private enum class McpAction { Install, Enable, Disable, Refresh, Remove }

private data class McpManagementState(
    val installed: Boolean,
    val enabled: Boolean,
    val toolCount: Int,
    val account: String = "",
)

@Composable
internal fun IrioDocsMcpSettings() {
    McpManagement(
        name = "Irio Docs",
        description = tr("查询官方文档与更新日志"),
        details = tr("连接 Irio Docs MCP，在对话中搜索官方文档、读取说明和查询版本更新。仅访问公开资料，无需登录。"),
        read = {
            val installed = IrioDocsMcpStore.loadInstalled()
            McpManagementState(installed, IrioDocsMcpStore.loadEnabled(), if (installed) IrioDocsMcpStore.tools().size else 0)
        },
        update = { action ->
            when (action) {
                McpAction.Install -> IrioDocsMcpStore.install()
                McpAction.Enable -> IrioDocsMcpStore.saveEnabled(true)
                McpAction.Disable -> IrioDocsMcpStore.saveEnabled(false)
                McpAction.Refresh -> IrioDocsMcpStore.saveTools(IrioDocsMcpClient().listTools())
                McpAction.Remove -> IrioDocsMcpStore.remove()
            }
        },
    )
}

@Composable
internal fun TodoistMcpSettings() {
    val store = remember { TodoistMcpStore.of() }
    McpManagement(
        name = "Todoist",
        description = tr("在对话中管理任务与项目"),
        details = tr("连接 Todoist 官方 MCP，在对话中查询和管理任务与项目。安装时会在浏览器中打开授权页面。"),
        read = {
            val installation = store.load()
            val account = installation?.account
            McpManagementState(installation != null, installation?.enabled == true, installation?.tools?.size ?: 0,
                account?.email?.ifBlank { account.name }.orEmpty())
        },
        update = { action ->
            when (action) {
                McpAction.Install -> {
                    val auth = TodoistMcpOAuth().authorize { url -> Desktop.getDesktop().browse(URI(url)) }
                    val token = auth.credential.accessToken
                    val tools = TodoistMcpClient(token).listTools()
                    val account = runCatching { TodoistAccountClient(token).load() }.getOrNull()
                    store.save(TodoistMcpInstallation(auth.clientId, auth.credential, tools, account = account))
                }
                McpAction.Enable -> store.setEnabled(true)
                McpAction.Disable -> store.setEnabled(false)
                McpAction.Refresh -> {
                    val installation = checkNotNull(store.refreshIfNeeded())
                    val token = installation.credential.accessToken
                    checkNotNull(store.updateTools(token, TodoistMcpClient(token).listTools()))
                }
                McpAction.Remove -> store.remove()
            }
        },
    )
}

@Composable
private fun McpManagement(
    name: String,
    description: String,
    details: String,
    read: () -> McpManagementState,
    update: suspend (McpAction) -> Unit,
) {
    val sheet = rememberBottomSheetState()
    var state by remember { mutableStateOf<McpManagementState?>(null) }
    var action by remember { mutableStateOf<McpAction?>(null) }
    var error by remember { mutableStateOf(false) }
    var confirmRemoval by remember { mutableStateOf(false) }
    val content = Theme[colors][onPanelColor]
    val muted = Theme[colors][mutedColor]
    LaunchedEffect(Unit) { state = withContext(Dispatchers.IO) { read() } }
    LaunchedEffect(action) {
        val pending = action ?: return@LaunchedEffect
        error = false
        try {
            state = withContext(Dispatchers.IO) { update(pending); read() }
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            error = true
        } finally {
            action = null
        }
    }
    Row(Modifier.fillMaxWidth().padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(name, color = content, fontWeight = FontWeight.SemiBold)
            Text(description, color = muted, fontSize = 13.sp)
        }
        Button(
            onClick = { sheet.targetDetent = BottomSheetDetent.FullyExpanded },
            enabled = state != null,
            style = ButtonStyle.Ghost,
            shape = ContinuousCapsule,
        ) { Text(tr(if (state?.installed == true) "管理" else "安装")) }
    }
    BottomSheet(state = sheet, onDismissRequest = { sheet.targetDetent = BottomSheetDetent.Hidden }) {
        McpSheetBody {
            val current = state ?: return@McpSheetBody
            Text(name, color = content, fontSize = 24.sp, fontWeight = FontWeight.Bold)
            Text(details, color = muted)
            if (current.installed) {
                if (current.account.isNotBlank()) Text(current.account, color = content)
                Text(tr("工具数量") + " · " + current.toolCount, color = content)
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween) {
                    Text(tr("在对话中启用"), color = content)
                    Switch(checked = current.enabled, enabled = action == null, onCheckedChange = {
                        action = if (it) McpAction.Enable else McpAction.Disable
                    })
                }
                Button(onClick = { action = McpAction.Refresh }, enabled = action == null, modifier = Modifier.fillMaxWidth()) {
                    Text(tr(if (action == McpAction.Refresh) "刷新工具中" else "刷新工具"))
                }
                Button(onClick = { confirmRemoval = true }, enabled = action == null, style = ButtonStyle.Destructive,
                    modifier = Modifier.fillMaxWidth()) { Text(tr("移除集成")) }
            } else {
                Button(onClick = { action = McpAction.Install }, enabled = action == null, modifier = Modifier.fillMaxWidth()) {
                    Text(tr(if (action == McpAction.Install) "验证连接中" else "安装"))
                }
            }
            if (error) Text(tr("操作失败，请重试"), color = irioErrorTextColor())
        }
    }
    IrioAlertDialog(visible = confirmRemoval, onDismissRequest = { confirmRemoval = false }) {
        DialogTitle(tr("移除集成"))
        DialogButtonRow(
            confirmLabel = tr("移除"),
            confirmStyle = ButtonStyle.Destructive,
            onConfirm = { confirmRemoval = false; action = McpAction.Remove },
            onCancel = { confirmRemoval = false },
        )
    }
}
