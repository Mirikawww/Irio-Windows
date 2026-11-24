package com.irio

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.style.TextOverflow
import coil3.compose.AsyncImage
import com.composables.ui.theme.borderColor
import com.composables.ui.theme.backgroundColor
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.input.TextFieldState
import androidx.compose.foundation.text.input.rememberTextFieldState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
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
import com.composables.ui.theme.largeShape
import com.composables.ui.theme.mutedColor
import com.composables.ui.theme.onPanelColor
import com.composables.ui.theme.secondaryColor
import com.composables.ui.theme.shapes
import com.composeunstyled.theme.Theme
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.awt.Desktop
import java.awt.Toolkit
import java.awt.datatransfer.StringSelection
import java.net.URI
import kotlin.coroutines.coroutineContext

@Composable
fun McpSettingsScreen(onBack: () -> Unit) {
    val store = remember { GitHubMcpStore.of() }
    val scope = rememberCoroutineScope()
    val details = rememberBottomSheetState()
    val loginSheet = rememberBottomSheetState()
    val sheets = remember(details, loginSheet) { GitHubMcpSheetState(details, loginSheet) }
    var installation by remember { mutableStateOf<GitHubMcpInstallation?>(null) }
    var accountLoading by remember { mutableStateOf(false) }
    var refreshingTools by remember { mutableStateOf(false) }
    var confirmRemoval by remember { mutableStateOf(false) }
    var loaded by remember { mutableStateOf(false) }
    val login = sheets.login
    val pat = rememberTextFieldState()
    var deviceCode by remember { mutableStateOf<GitHubDeviceCode?>(null) }
    var busy by remember { mutableStateOf(false) }
    var job by remember { mutableStateOf<Job?>(null) }
    var cancellation by remember { mutableStateOf<ChatRequestCancellation?>(null) }
    val content = Theme[colors][onPanelColor]
    val muted = Theme[colors][mutedColor]

    LaunchedEffect(store) {
        installation = withContext(Dispatchers.IO) { store.load() }
        loaded = true
    }
    val accountCancellation = remember(details.targetDetent, installation?.credential?.accessToken) {
        ChatRequestCancellation()
    }
    DisposableEffect(accountCancellation) { onDispose { accountCancellation.cancel() } }
    LaunchedEffect(accountCancellation) {
        val current = installation ?: return@LaunchedEffect
        if (details.targetDetent == BottomSheetDetent.Hidden || current.account != null) return@LaunchedEffect
        accountLoading = true
        try {
            val account = withContext(Dispatchers.IO) {
                GitHubAccountClient(current.credential.accessToken, cancellation = accountCancellation).load()
            }
            val updated = withContext(Dispatchers.IO) { store.updateAccount(current.credential.accessToken, account) }
            val latest = installation
            if (updated != null && latest?.credential?.accessToken == current.credential.accessToken) {
                installation = GitHubMcpInstallation(latest.credential, latest.auth, latest.tools, latest.enabled, account)
            }
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            if (!accountCancellation.isCancelled()) sheets.detailsError = tr("无法读取 GitHub 登录账号")
        } finally {
            accountLoading = false
        }
    }
    fun copyText(value: String) {
        runCatching { Toolkit.getDefaultToolkit().systemClipboard.setContents(StringSelection(value), null) }
    }
    fun openPage(url: String): Boolean = runCatching {
        Desktop.getDesktop().browse(URI(url))
    }.isSuccess
    fun cancelLoginWork() {
        cancellation?.cancel()
        job?.cancel()
        job = null
        cancellation = null
    }
    fun resetLogin() {
        busy = false
        deviceCode = null
        sheets.loginError = null
        pat.edit { replace(0, length, "") }
    }
    suspend fun install(credential: GitHubCredential, kind: GitHubLogin, cancel: ChatRequestCancellation) {
        val saved = withContext(Dispatchers.IO) {
            val tools = GitHubMcpClient(credential.accessToken, cancellation = cancel).listTools()
            val account = GitHubAccountClient(credential.accessToken, cancellation = cancel).load()
            coroutineContext.ensureActive()
            store.save(GitHubMcpInstallation(credential, kind.name, tools, account = account))
            store.load() ?: error(tr("GitHub 安装保存失败，请重试"))
        }
        installation = saved
        job = null
        cancellation = null
        loginSheet.hide()
        resetLogin()
    }
    fun startLogin() {
        val kind = login ?: return
        if (busy) return
        sheets.loginError = null
        busy = true
        val auth = GitHubDeviceAuth()
        val cancel = auth.cancellation
        cancellation = cancel
        job = scope.launch {
            try {
                val credential = if (kind == GitHubLogin.PAT) {
                    val value = pat.text.toString().trim()
                    require(value.isNotEmpty() && value.all { it.code in 33..126 })
                    GitHubCredential(value)
                } else {
                    val code = auth.requestCode()
                    deviceCode = code
                    copyText(code.userCode)
                    auth.awaitToken(code)
                }
                install(credential, kind, cancel)
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (_: Exception) {
                if (cancellation === cancel) {
                    sheets.loginError = tr("GitHub 登录或连接失败，请检查网络、令牌权限和 Device Flow 设置后重试")
                }
            } finally {
                if (cancellation === cancel) busy = false
            }
        }
    }
    DisposableEffect(Unit) { onDispose { cancellation?.cancel(); job?.cancel() } }

    SettingsHazeScaffold(title = "MCP", onBack = onBack, ) { top, bottom ->
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(top = top, bottom = bottom).padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Row(Modifier.fillMaxWidth().padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("GitHub", color = content, fontWeight = FontWeight.SemiBold)
                    Text(tr("在对话中管理代码与协作"), fontSize = 13.sp, lineHeight = 18.sp, color = muted)
                }
                Button(
                    onClick = { details.targetDetent = BottomSheetDetent.FullyExpanded },
                    enabled = loaded,
                    style = ButtonStyle.Ghost,
                    shape = ContinuousCapsule,
                ) {
                    Text(if (installation == null) tr("安装") else tr("管理"))
                }
            }
            TodoistMcpSettings()
            IrioDocsMcpSettings()
        }
    }
    BottomSheet(state = details, onDismissRequest = { details.targetDetent = BottomSheetDetent.Hidden }) {
        McpSheetBody {
            Text("GitHub", Modifier.fillMaxWidth(), color = content, fontSize = 24.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
            Text(
                tr("连接 GitHub 官方 MCP，在对话中查阅仓库和代码、管理 Issue 与 Pull Request、查看 Actions 与发布信息。可用工具和操作范围取决于你的账户权限。"),
                color = content, fontSize = 16.sp, lineHeight = 24.sp,
            )
            Column(Modifier.fillMaxWidth()) {
                Text(tr("信息"), color = content, fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
                GitHubInfoRow(tr("开发者"), "GitHub, Inc.")
                GitHubInfoDivider()
                GitHubInfoRow(tr("官网"), "github.com", onClick = {
                    if (!openPage("https://github.com")) sheets.detailsError = tr("未找到可打开网页的浏览器")
                })
                installation?.let { current ->
                    GitHubInfoDivider()
                    GitHubInfoRow(tr("授权方式"), current.auth)
                    GitHubInfoDivider()
                    GitHubAccountRow(current.account, accountLoading)
                    GitHubInfoDivider()
                    GitHubInfoRow(tr("工具数量"), current.tools.size.toString())
                }
            }
            installation?.let { current ->
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Text(tr("在对话中启用"), Modifier.weight(1f), color = content)
                    Switch(checked = current.enabled, onCheckedChange = { enabled ->
                        scope.launch {
                            installation = withContext(Dispatchers.IO) {
                                store.setEnabled(enabled)
                                store.load()
                            }
                        }
                    })
                }
            }
            if (installation == null) {
                Text(
                    tr("登录后将验证连接并获取工具。启用后，模型可在授权范围内读取或修改 GitHub 数据。"),
                    color = muted,
                    fontSize = 14.sp,
                    lineHeight = 20.sp,
                )
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(onClick = { sheets.openLogin(GitHubLogin.PAT) }, modifier = Modifier.weight(1f), style = ButtonStyle.Ghost, shape = ContinuousCapsule) {
                        Text(tr("使用 PAT 登录"))
                    }
                    Button(onClick = { sheets.openLogin(GitHubLogin.OAuth) }, modifier = Modifier.weight(1f), style = ButtonStyle.Ghost, shape = ContinuousCapsule) {
                        Text(tr("使用 OAuth 登录"))
                    }
                }
            } else {
                Text(
                    tr("移除仅删除本机凭据；如需撤销授权，请前往 GitHub 设置。"),
                    color = muted,
                    fontSize = 14.sp,
                    lineHeight = 20.sp,
                )
                Button(onClick = {
                    refreshingTools = true
                    scope.launch {
                        try {
                            val updated = withContext(Dispatchers.IO) {
                                val current = store.refreshIfNeeded(allowDisabled = true) ?: return@withContext null
                                val tools = GitHubMcpClient(current.credential.accessToken).listTools()
                                store.updateTools(current.credential.accessToken, tools)
                            }
                            if (updated != null) installation = updated
                            else sheets.detailsError = tr("操作失败，请重试")
                        } catch (cancelled: CancellationException) { throw cancelled }
                        catch (_: Exception) { sheets.detailsError = tr("操作失败，请重试") }
                        finally { refreshingTools = false }
                    }
                }, enabled = !refreshingTools, modifier = Modifier.fillMaxWidth()) {
                    Text(tr(if (refreshingTools) "刷新工具中" else "刷新工具"))
                }
                Button(onClick = { confirmRemoval = true }, enabled = !refreshingTools, style = ButtonStyle.Destructive,
                    shape = ContinuousCapsule, modifier = Modifier.fillMaxWidth()) {
                    Text(tr("移除集成"))
                }
            }
            sheets.detailsError?.let { Text(it, color = content) }
        }
    }
    IrioAlertDialog(visible = confirmRemoval, onDismissRequest = { confirmRemoval = false }) {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            DialogTitle(tr("移除集成"))
            DialogButtonRow(
                confirmLabel = tr("移除"),
                confirmStyle = ButtonStyle.Destructive,
                onConfirm = {
                    confirmRemoval = false
                    scope.launch {
                        withContext(Dispatchers.IO) { store.remove() }
                        installation = null
                    }
                },
                onCancel = { confirmRemoval = false },
            )
        }
    }
    if (login != null) {
        BottomSheet(state = loginSheet, onDismissRequest = { cancelLoginWork(); resetLogin() }) {
            McpSheetBody {
                Text(
                    if (login == GitHubLogin.PAT) tr("使用 PAT 登录") else tr("使用 OAuth 登录"),
                    Modifier.fillMaxWidth(),
                    textAlign = TextAlign.Center,
                    color = content,
                    fontSize = 20.sp,
                    fontWeight = FontWeight.Bold,
                )
                if (login == GitHubLogin.PAT) {
                    Column(Modifier.fillMaxWidth()) {
                        Text(tr("必要权限"), color = content, fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
                        GitHubInfoRow("Contents", tr("读写"))
                        GitHubInfoDivider()
                        GitHubInfoRow("Issues", tr("读写"))
                        GitHubInfoDivider()
                        GitHubInfoRow("Pull requests", tr("读写"))
                        GitHubInfoDivider()
                        GitHubInfoRow("Actions", tr("只读"))
                        GitHubInfoDivider()
                        GitHubInfoRow("Email addresses", tr("只读"))
                        GitHubInfoDivider()
                        GitHubInfoRow(tr("经典令牌"), "repo、read:org、user:email")
                    }
                    Text(
                        tr("粘贴 GitHub Personal Access Token。建议使用细粒度令牌，只授予需要的仓库与权限。令牌仅在本机加密保存。"),
                        color = muted,
                        fontSize = 14.sp,
                        lineHeight = 20.sp,
                    )
                    ProviderField(label = "Personal Access Token", state = pat, keyboardType = KeyboardType.Password, mask = true, readOnly = busy, trailingSpace = false)
                    Button(onClick = {
                        if (!openPage("https://github.com/settings/personal-access-tokens")) {
                            sheets.loginError = tr("未找到可打开网页的浏览器")
                        }
                    }, modifier = Modifier.fillMaxWidth(), style = ButtonStyle.Ghost, shape = Theme[shapes][largeShape]) {
                        Text(tr("在 GitHub 创建令牌"))
                    }
                } else {
                    Text(
                        tr("获取授权码后，在 GitHub 网页中输入并确认授权，然后返回 Irio。无需向 Irio 提供 GitHub 密码。"),
                        color = muted,
                        fontSize = 14.sp,
                        lineHeight = 20.sp,
                    )
                    deviceCode?.let { code ->
                        Text(
                            code.userCode,
                            Modifier.fillMaxWidth().clickable { copyText(code.userCode) },
                            color = content,
                            fontWeight = FontWeight.Bold,
                            fontSize = 28.sp,
                            textAlign = TextAlign.Center,
                        )
                        Button(onClick = { copyText(code.userCode) }, modifier = Modifier.fillMaxWidth(), style = ButtonStyle.Ghost, shape = ContinuousCapsule) {
                            Text(tr("复制授权码"))
                        }
                        Button(onClick = {
                            if (!openPage(code.verificationUri)) sheets.loginError = tr("未找到可打开网页的浏览器")
                        }, modifier = Modifier.fillMaxWidth(), style = ButtonStyle.Ghost, shape = ContinuousCapsule) {
                            Text(tr("打开 GitHub 授权"))
                        }
                        Text(tr("等待授权，完成后自动验证 MCP 连接"), color = muted, fontSize = 14.sp, lineHeight = 20.sp)
                    }
                }
                sheets.loginError?.let { Text(it, color = content, fontSize = 14.sp) }
                Button(
                    onClick = { deviceCode = null; startLogin() },
                    enabled = !busy && (login != GitHubLogin.PAT || pat.text.isNotBlank()),
                    modifier = Modifier.fillMaxWidth(),
                    style = ButtonStyle.Ghost,
                    shape = ContinuousCapsule,
                ) {
                    Text(if (busy) tr("验证连接中") else if (login == GitHubLogin.PAT) tr("登录并安装") else tr("获取授权码"))
                }
                Button(onClick = { cancelLoginWork(); resetLogin() }, modifier = Modifier.fillMaxWidth(), style = ButtonStyle.Ghost, shape = ContinuousCapsule) {
                    Text(tr("取消"))
                }
            }
        }
    }
}

@Composable
internal fun McpSheetBody(content: @Composable ColumnScope.() -> Unit) {
    val maxHeight = with(LocalDensity.current) { (LocalWindowInfo.current.containerSize.height * 0.85f).toDp() }
    Column(
        Modifier.fillMaxWidth().heightIn(max = maxHeight).verticalScroll(rememberScrollState()).padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
        content = content,
    )
}

@Composable
private fun GitHubAccountRow(account: GitHubMcpAccount?, loading: Boolean) {
    val content = Theme[colors][onPanelColor]
    val muted = Theme[colors][mutedColor]
    Row(Modifier.fillMaxWidth().padding(vertical = 16.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(tr("登录账号"), Modifier.weight(1f), color = muted, fontSize = 16.sp, lineHeight = 20.sp)
        Row(Modifier.weight(2f), horizontalArrangement = Arrangement.End, verticalAlignment = Alignment.CenterVertically) {
            if (account != null) {
                Box(
                    Modifier.size(24.dp).clip(ContinuousCapsule).background(Theme[colors][secondaryColor]),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(account.login.take(1).uppercase(), color = muted, fontSize = 14.sp)
                    if (account.avatarUrl.isNotBlank()) {
                        AsyncImage(
                            model = account.avatarUrl,
                            contentDescription = tr("GitHub 头像"),
                            contentScale = ContentScale.Crop,
                            modifier = Modifier.matchParentSize(),
                        )
                    }
                }
                Spacer(Modifier.width(8.dp))
            }
            val label = when {
                account == null -> tr(if (loading) "读取中" else "账号暂不可用")
                account.email.isNotBlank() -> account.email
                else -> "${account.login} · ${tr("邮箱未授权")}"
            }
            Text(
                label,
                modifier = Modifier.weight(1f, fill = false),
                color = content,
                fontSize = 16.sp,
                lineHeight = 20.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
private fun GitHubInfoRow(subtitle: String, label: String, onClick: (() -> Unit)? = null) {
    val labelColor = if (onClick != null) {
        if (Theme[colors][backgroundColor].luminance() < 0.5f) Color(0xFF93C5FD) else Color(0xFF2563EB)
    } else {
        Theme[colors][onPanelColor]
    }
    Row(
        Modifier.fillMaxWidth()
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
            .padding(vertical = 16.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(subtitle, Modifier.weight(1f), color = Theme[colors][mutedColor], fontSize = 16.sp, lineHeight = 20.sp)
        Text(label, color = labelColor, fontSize = 16.sp, lineHeight = 20.sp)
    }
}

@Composable
private fun GitHubInfoDivider() {
    Box(Modifier.fillMaxWidth().height(1.dp).background(Theme[colors][borderColor]))
}
