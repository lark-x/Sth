import java.net.URI
import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

val local = Properties().apply {
    rootProject.file("local.properties").takeIf { it.isFile }?.inputStream()?.use { load(it) }
}
fun setting(key: String) = providers.environmentVariable(key).orNull ?: local.getProperty(key)
val origin = URI(requireNotNull(setting("STH_ANDROID_ORIGIN")) { "请配置 STH_ANDROID_ORIGIN" })
require(origin.scheme == "https" && origin.host?.contains('.') == true &&
    origin.rawUserInfo == null && origin.port in listOf(-1, 443) &&
    origin.rawAuthority in listOf(origin.host, "${origin.host}:443") &&
    origin.rawPath in listOf("", "/") && origin.rawQuery == null && origin.rawFragment == null &&
    origin.host.matches(Regex("[A-Za-z0-9.-]+")) && !origin.host.endsWith(".")) {
    "STH_ANDROID_ORIGIN 必须是单一 HTTPS 域名，使用标准端口，不含路径、查询或凭据。"
}
val workspaceHost = origin.host.lowercase()
val extras = setting("STH_ANDROID_EXTRAS")?.toBooleanStrict() ?: false
val lock = setting("STH_ANDROID_LOCK")?.toBooleanStrict() ?: false
require(!lock || extras) { "应用锁需要开启 STH_ANDROID_EXTRAS" }
val signingFile = setting("STH_KEYSTORE")

android {
    namespace = "io.github.larkx.sth"
    compileSdk = 36
    defaultConfig {
        applicationId = "io.github.larkx.sth"
        minSdk = 29
        targetSdk = 36
        versionCode = (setting("STH_VERSION_CODE") ?: "1").toInt().also { require(it in 1..2100000000) }
        versionName = (setting("STH_VERSION_NAME") ?: "0.1.0").also { require(it.matches(Regex("[0-9]+[.][0-9]+[.][0-9]+"))) }
        buildConfigField("boolean", "EXTRAS", extras.toString())
        buildConfigField("boolean", "LOCK", lock.toString())
        manifestPlaceholders["workspaceHost"] = workspaceHost
        buildConfigField("String", "ORIGIN", "\"https://$workspaceHost\"")
    }
    signingConfigs {
        if (signingFile != null) create("personal") {
            storeFile = rootProject.file(signingFile)
            storePassword = requireNotNull(setting("STH_STORE_PASSWORD"))
            keyAlias = requireNotNull(setting("STH_KEY_ALIAS"))
            keyPassword = requireNotNull(setting("STH_KEY_PASSWORD"))
        }
    }
    buildTypes {
        debug { applicationIdSuffix = ".debug" }
        release { signingConfig = signingConfigs.findByName("personal") }
    }
    sourceSets.getByName("main").java.srcDir(if (extras) "src/extras/java" else "src/online/java")
    if (extras) {
        for (variant in listOf("debug", "release")) {
            sourceSets.getByName(variant).manifest.srcFile("src/extras/AndroidManifest.xml")
        }
    }
    buildFeatures {
        compose = true
        buildConfig = true
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation("androidx.activity:activity-compose:1.10.1")
    implementation("androidx.webkit:webkit:1.14.0")
    implementation(platform("androidx.compose:compose-bom:2025.05.01"))
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.ui:ui")
    testImplementation("junit:junit:4.13.2")
}

// A development host or missing certificate must never produce a distributable APK.
val verifyPersonalRelease by tasks.registering {
    doLast {
        require(workspaceHost.any { it.isLetter() } && !workspaceHost.endsWith(".invalid") && !workspaceHost.endsWith(".example") &&
            !workspaceHost.endsWith(".test") && workspaceHost !in listOf("example.com", "example.net", "example.org")) {
            "发布包必须配置个人工作区域名"
        }
        require(signingFile != null) { "请配置个人签名 STH_KEYSTORE" }
    }
}
tasks.matching { it.name == "preReleaseBuild" }.configureEach { dependsOn(verifyPersonalRelease) }
