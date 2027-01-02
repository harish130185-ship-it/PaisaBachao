import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val keystorePropertiesFile = rootProject.file("keystore.properties")
val keystoreProperties = Properties().apply {
    if (keystorePropertiesFile.isFile) {
        keystorePropertiesFile.inputStream().use { load(it) }
    }
}

fun signingValue(propKey: String, envKey: String): String? =
    (System.getenv(envKey)?.takeIf { it.isNotBlank() }
        ?: keystoreProperties.getProperty(propKey)?.takeIf { it.isNotBlank() })?.trim()

val releaseStoreFilePath = signingValue("storeFile", "PAISABACHAO_STORE_FILE")
val releaseStorePassword = signingValue("storePassword", "PAISABACHAO_STORE_PASSWORD")
val releaseKeyAlias = signingValue("keyAlias", "PAISABACHAO_KEY_ALIAS")
val releaseKeyPassword = signingValue("keyPassword", "PAISABACHAO_KEY_PASSWORD")
val releaseStoreFile = releaseStoreFilePath?.let { path ->
    val candidate = file(path)
    if (candidate.isAbsolute) candidate else rootProject.file(path)
}
val hasReleaseSigning =
    releaseStoreFile != null &&
        releaseStoreFile.isFile &&
        !releaseStorePassword.isNullOrBlank() &&
        !releaseKeyAlias.isNullOrBlank() &&
        !releaseKeyPassword.isNullOrBlank()
val anySigningInputPresent = listOf(
    releaseStoreFilePath,
    releaseStorePassword,
    releaseKeyAlias,
    releaseKeyPassword,
).any { !it.isNullOrBlank() }

if (anySigningInputPresent && !hasReleaseSigning) {
    logger.warn(
        "PaisaBachao: release signing inputs are incomplete or the keystore file was not found; release artifacts will remain unsigned.",
    )
}

android {
    namespace = "in.paisabachao.app"
    compileSdk = 36

    val appLinkHost = (project.findProperty("APP_LINK_HOST") as String?)
        ?.trim()
        ?.removePrefix("https://")
        ?.removePrefix("http://")
        ?.trimEnd('/')
        ?.ifEmpty { "paisabachao.railplus.in" }
        ?: "paisabachao.railplus.in"

    val localPropertiesFile = rootProject.file("local.properties")
    val localProperties = Properties().apply {
        if (localPropertiesFile.isFile) {
            localPropertiesFile.inputStream().use { load(it) }
        }
    }
    val rawGoogleWebClientId = (
        System.getenv("GOOGLE_WEB_CLIENT_ID")?.takeIf { it.isNotBlank() }
            ?: (project.findProperty("GOOGLE_WEB_CLIENT_ID") as String?)?.takeIf { it.isNotBlank() }
            ?: localProperties.getProperty("GOOGLE_WEB_CLIENT_ID")?.takeIf { it.isNotBlank() }
            ?: ""
        ).trim()
    val googleWebClientIdRegex = Regex("^[0-9]+-[A-Za-z0-9_-]+\\.apps\\.googleusercontent\\.com$")
    if (rawGoogleWebClientId.isNotEmpty() && !googleWebClientIdRegex.matches(rawGoogleWebClientId)) {
        throw GradleException(
            "Invalid GOOGLE_WEB_CLIENT_ID format. Expected the public Google Web OAuth client ID ending in .apps.googleusercontent.com (never a client secret).",
        )
    }

    defaultConfig {
        applicationId = "in.paisabachao.app"
        minSdk = 24
        targetSdk = 36
        versionCode = 8
        versionName = "3.0.1"

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        manifestPlaceholders["appLinkHost"] = appLinkHost
        buildConfigField("String", "APP_LINK_HOST", "\"$appLinkHost\"")
        buildConfigField("String", "HOSTED_WEB_ORIGIN", "\"https://$appLinkHost\"")
        buildConfigField("String", "GOOGLE_WEB_CLIENT_ID", "\"$rawGoogleWebClientId\"")
    }

    buildFeatures {
        buildConfig = true
    }

    flavorDimensions += "env"
    productFlavors {
        create("prod") {
            dimension = "env"
            applicationId = "in.paisabachao.app"
            manifestPlaceholders["appLinkHost"] = appLinkHost
            buildConfigField("String", "APP_LINK_HOST", "\"$appLinkHost\"")
            buildConfigField("String", "HOSTED_WEB_ORIGIN", "\"https://$appLinkHost\"")
            buildConfigField("String", "GOOGLE_WEB_CLIENT_ID", "\"$rawGoogleWebClientId\"")
        }
        create("staging") {
            dimension = "env"
            applicationId = "in.paisabachao.app.staging"
            versionNameSuffix = "-staging"
            manifestPlaceholders["appLinkHost"] = "staging.paisabachao.invalid"
            buildConfigField("String", "APP_LINK_HOST", "\"staging.paisabachao.invalid\"")
            buildConfigField("String", "HOSTED_WEB_ORIGIN", "\"https://staging.paisabachao.invalid\"")
            buildConfigField("String", "GOOGLE_WEB_CLIENT_ID", "\"\"")
        }
    }

    sourceSets {
        getByName("main") {
            assets.setSrcDirs(emptyList<String>())
        }
        getByName("prod") {
            assets.setSrcDirs(listOf("src/main/assets"))
        }
        getByName("staging") {
            assets.setSrcDirs(listOf("src/staging/assets"))
        }
    }

    signingConfigs {
        if (hasReleaseSigning) {
            create("release") {
                storeFile = releaseStoreFile
                storePassword = releaseStorePassword
                keyAlias = releaseKeyAlias
                keyPassword = releaseKeyPassword
            }
        }
    }

    buildTypes {
        release {
            if (hasReleaseSigning) {
                signingConfig = signingConfigs.getByName("release")
            }
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro",
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    testOptions {
        unitTests.isReturnDefaultValues = true
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    implementation("androidx.lifecycle:lifecycle-viewmodel-ktx:2.8.7")
    implementation("androidx.webkit:webkit:1.14.0")
    implementation("androidx.credentials:credentials:1.6.0")
    implementation("androidx.credentials:credentials-play-services-auth:1.6.0")
    implementation("com.google.android.libraries.identity.googleid:googleid:1.1.1")
    implementation("com.google.android.play:app-update:2.1.0")

    testImplementation("junit:junit:4.13-beta-3")
}
