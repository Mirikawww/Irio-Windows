package com.irio

import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import java.io.File

class ProviderCustomModelsTest {
    @Before fun reset() {
        check(File(requireNotNull(System.getenv("IRIO_HOME"))).canonicalFile == AppPaths.root.canonicalFile)
        clean()
    }

    @After fun clean() {
        AppPaths.providersFile.delete()
        AppPaths.keyFile.delete()
    }

    @Test fun manualIdsSurviveRefreshAndPortableSnapshotWithoutChangingSelection() {
        val id = "fixture"
        ProviderStore.saveProvider(ProviderConfig(id, id, "https://example.invalid", "", models = listOf("remote")))
        assertNull(ProviderStore.addCustomModel(id, "custom/a\r\ncustom/b"))
        assertEquals("remote", ProviderStore.loadProvider(id)!!.selectedModel)
        assertNotNull(ProviderStore.addCustomModel(id, "custom/c\ncustom/b"))
        assertFalse(ProviderStore.deleteCustomModel(id, "remote"))

        val refreshed = ProviderStore.loadProvider(id)!!.withRefreshedModels(listOf("remote", "custom/a", "fresh"))
        ProviderStore.saveProvider(refreshed)
        assertEquals(listOf("remote", "custom/a", "fresh", "custom/b"), ProviderStore.loadProvider(id)!!.models)
        val snapshot = ProviderStore.snapshot()
        clean()
        ProviderStore.applySnapshot(snapshot, overwrite = true)
        assertEquals(listOf("custom/a", "custom/b"), ProviderStore.loadProvider(id)!!.customModels)
        assertTrue(ProviderStore.deleteCustomModel(id, "custom/b"))
        assertEquals(listOf("custom/a"), ProviderStore.loadProvider(id)!!.customModels)
    }
}
