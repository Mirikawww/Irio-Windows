package com.irio

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class BundledCatalogTest {
    @Test fun reactionPickerCanLoadBundledUnicodeCatalog() {
        assertEquals("👍", ReactionEmojiCatalog.normalize("👍🏽"))
        assertTrue(ReactionEmojiCatalog.categories.any { "🫩" in it.emojis })
    }

    @Test fun localToolGuideHasAnEnglishTranslationAndAcceptsEnglishSearch() {
        val index = ToolGuideIndex.load()
        val result = JSONObject(ToolGuideIndex.search(index, "get_time"))
        val guide = index.guides.single { it.tool == "get_time" }
        assertEquals("get_time", result.getJSONArray("results").getJSONObject(0).getString("tool"))
        assertTrue(translate(AppLanguage.EN, guide.title) != guide.title)
    }
}
