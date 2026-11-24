plugins {
    alias(libs.plugins.kotlin.jvm)
    alias(libs.plugins.compose.compiler)
    alias(libs.plugins.composeMultiplatform)
}

abstract class GenerateAppBuildTask : org.gradle.api.DefaultTask() {
    @get:org.gradle.api.tasks.Input
    abstract val versionName: org.gradle.api.provider.Property<String>

    @get:org.gradle.api.tasks.Input
    abstract val versionCode: org.gradle.api.provider.Property<Long>

    @get:org.gradle.api.tasks.OutputDirectory
    abstract val outputDirectory: org.gradle.api.file.DirectoryProperty

    @org.gradle.api.tasks.TaskAction
    fun generate() {
        val output = outputDirectory.get().asFile.resolve("com/irio/DesktopAppBuild.kt")
        output.parentFile.mkdirs()
        val escapedName = versionName.get().replace("\\", "\\\\").replace("\"", "\\\"")
        output.writeText(
            """
            package com.irio

            internal object DesktopAppBuild {
                const val versionName = "$escapedName"
                const val versionCode = ${versionCode.get()}L
                const val buildType = "debug"
            }
            """.trimIndent() + "\n",
        )
    }
}

val appBuildGeneratedDir = layout.buildDirectory.dir("generated/appbuild/kotlin")

val generateAppBuild = tasks.register<GenerateAppBuildTask>("generateAppBuild") {
    versionName.set(providers.gradleProperty("irio.versionName"))
    versionCode.set(providers.gradleProperty("irio.versionCode").map(String::toLong))
    outputDirectory.set(appBuildGeneratedDir)
}
kotlin {
    jvmToolchain(21)
    sourceSets.named("main") {
        kotlin.srcDir(appBuildGeneratedDir)
    }
}

tasks.withType(org.jetbrains.kotlin.gradle.tasks.KotlinCompile::class.java).configureEach {
    dependsOn(generateAppBuild)
}

dependencies {
    implementation(compose.desktop.windows_x64)
    implementation(compose.material3)
    implementation("org.jetbrains.compose.material:material-icons-core:1.7.3")
    implementation("org.jetbrains.compose.material:material-icons-extended:1.7.3")
    implementation("com.composables:ui:0.2.0")
    implementation("com.composables:composeunstyled-slider:2.7.0")
    // G2 continuous corners. Desktop uses the CMP artifact; exclude its Compose UI
    // so this module stays on the project's Compose Multiplatform version.
    implementation("io.github.kyant0:shapes-desktop:1.2.1") {
        exclude(group = "org.jetbrains.compose.ui")
    }
    implementation("dev.chrisbanes.haze:haze:2.0.0-rc02")
    implementation("dev.chrisbanes.haze:haze-blur:2.0.0-rc02")
    implementation("com.mikepenz:multiplatform-markdown-renderer:0.45.0")
    implementation("com.mikepenz:multiplatform-markdown-renderer-m3:0.45.0")
    implementation("com.mikepenz:multiplatform-markdown-renderer-code:0.45.0")
    implementation("com.mikepenz:multiplatform-markdown-renderer-coil3:0.45.0")
    implementation("io.coil-kt.coil3:coil-compose:3.6.0")
    implementation("io.coil-kt.coil3:coil-network-okhttp:3.6.0")
    implementation("com.squareup.okhttp3:okhttp:${libs.versions.okhttp.get()}")
    implementation("com.knuddels:jtokkit:1.1.0")

    // 图片预览：双击/双指缩放（PhotoViewer）
    implementation("me.saket.telephoto:zoomable:0.19.0")

    implementation("io.github.swithun-liu:mermaid-compose:0.1.21")

    // LaTeX
    implementation("org.scilab.forge:jlatexmath:1.0.7")
    implementation("org.json:json:20260814")
    implementation("com.ibm.icu:icu4j:78.3")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-swing:1.10.2")
    testImplementation("junit:junit:4.13.2")
    testImplementation("com.squareup.okhttp3:mockwebserver:${libs.versions.okhttp.get()}")
    testImplementation("org.jetbrains.kotlinx:kotlinx-coroutines-test:1.10.2")
}

compose.desktop {
    application {
        mainClass = "com.irio.MainKt"
    }
}

tasks.test {
    environment("IRIO_HOME", layout.buildDirectory.dir("tmp/test-home").get().asFile.absolutePath)
}
