package com.irio

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test

class BackupPortabilityTest {
    private val mcpFiles get() = listOf(File(AppPaths.root, "mcp/github.json"), File(AppPaths.root, "mcp.key"))

    @Before fun setup() {
        check(File(requireNotNull(System.getenv("IRIO_HOME"))).canonicalFile == AppPaths.root.canonicalFile)
        clean()
    }

    @After fun clean() {
        ConversationStore.deleteAll()
        (mcpFiles + AppPaths.appearanceFile + File(AppPaths.attachments, "backup-test.png")).forEach(File::delete)
        javax.swing.SwingUtilities.invokeAndWait { ThemeStore.reload() }
    }

    @Test fun backupUsesPortableMcpCredentialsAndRestoresWithDestinationKey() {
        val credential = GitHubCredential("fixture-access", refreshToken = "fixture-refresh")
        GitHubMcpStore.of().save(GitHubMcpInstallation(credential, "OAuth", listOf(
            McpTool("search_issues", "Search issues", JSONObject().put("type", "object")),
        )))
        File(AppPaths.attachments, "backup-test.png").writeText("attachment bytes")
        AppPaths.appearanceFile.writeText("""{"bubble_opacity":57}""")
        val conversation = Conversation("backup-test", "Fixture", 10, listOf(ChatMessage(1, "Hello", true)))
        ConversationStore.save(conversation)
        val bytes = ByteArrayOutputStream().also(BackupStore::export).toByteArray()
        val entries = ZipInputStream(ByteArrayInputStream(bytes)).use { zip ->
            generateSequence { zip.nextEntry }.associate { it.name to zip.readBytes().toString(Charsets.UTF_8) }
        }
        assertTrue(entries.containsKey("files/conversations/backup-test.json"))
        assertFalse(entries.keys.any { it.endsWith(".key") || it.contains("attachments/") || it.endsWith("mcp/github.json") })
        assertTrue(entries.getValue("github_mcp_snapshot.json").contains("fixture-refresh"))
        assertFalse(LinkPortableData.snapshot().has("githubMcp"))
        val previousKey = mcpFiles.last().readBytes()
        clean()
        assertTrue(BackupStore.import(ByteArrayInputStream(bytes)).success)
        assertEquals(57, JSONObject(AppPaths.appearanceFile.readText()).getInt("bubble_opacity"))
        assertEquals("Hello", ConversationStore.load("backup-test")!!.messages.single().text)
        assertEquals(credential, GitHubMcpStore.of().load()!!.credential)
        assertFalse(mcpFiles.last().readBytes().contentEquals(previousKey))
        assertFalse(mcpFiles.first().readText().contains("fixture-refresh"))
    }

    @Test fun legacyDesktopArchiveMediaPathsAndDeviceIdentityAreExcludedFromRestore() {
        val backup = archive("format" to "irio-backup-v1", "appearance.json" to """{"bubble_opacity":42}""",
            "attachments/backup-test.png" to "ignore media", "link.json" to "ignore pairing")
        val previousLink = AppPaths.linkFile.takeIf(File::isFile)?.readBytes()?.toList()
        assertTrue(BackupStore.import(ByteArrayInputStream(backup)).success)
        assertEquals(42, JSONObject(AppPaths.appearanceFile.readText()).getInt("bubble_opacity"))
        assertEquals(previousLink, AppPaths.linkFile.takeIf(File::isFile)?.readBytes()?.toList())
        assertFalse(File(AppPaths.attachments, "backup-test.png").exists())
    }

    @Test fun malformedArchiveIsRejectedBeforeReplacingExistingSettings() {
        val path = AppPaths.appearanceFile.apply { writeText("""{"bubble_opacity":31}""") }
        val backup = archive("format" to "irio-backup-v1", "appearance.json" to """{"bubble_opacity":99}""", "../escape.json" to "{}")
        assertThrows(IllegalArgumentException::class.java) { BackupStore.import(ByteArrayInputStream(backup)) }
        assertEquals(31, JSONObject(path.readText()).getInt("bubble_opacity"))
    }

    private fun archive(vararg entries: Pair<String, String>): ByteArray {
        val bytes = ByteArrayOutputStream()
        ZipOutputStream(bytes).use { zip ->
            entries.forEach { (name, data) ->
                zip.putNextEntry(ZipEntry(name))
                zip.write(data.toByteArray())
                zip.closeEntry()
            }
        }
        return bytes.toByteArray()
    }
}
