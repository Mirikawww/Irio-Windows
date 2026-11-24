package com.irio

import java.io.File
import javax.crypto.spec.SecretKeySpec
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class GitHubMcpStoreTest {
    @get:Rule
    val temporaryFolder = TemporaryFolder()

    @Test
    fun oauthRefreshCredentialRoundTripsOnlyInsideEncryptedPayload() {
        val file = File(temporaryFolder.root, "github.json")
        val key = SecretKeySpec(ByteArray(32) { (it + 1).toByte() }, "AES")
        val store = GitHubMcpStore(file, secretKey = { key })
        val installation = GitHubMcpInstallation(
            credential = GitHubCredential(
                accessToken = "access-token-secret",
                expiresAt = 10_000L,
                refreshToken = "refresh-token-secret",
                refreshTokenExpiresAt = 20_000L,
            ),
            auth = "OAuth",
            tools = listOf(McpTool("search_repositories", "Search repositories", org.json.JSONObject().put("type", "object"))),
        )

        store.save(installation)

        val restored = store.load()!!
        assertEquals(installation.credential, restored.credential)
        val serialized = file.readText()
        assertFalse(serialized.contains("access-token-secret"))
        assertFalse(serialized.contains("refresh-token-secret"))
    }
}
