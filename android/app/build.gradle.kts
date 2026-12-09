plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "app.lumen.browser"
    compileSdk = 35

    defaultConfig {
        applicationId = "app.lumen.browser"
        minSdk = 29          // Android 10+
        targetSdk = 34
        versionCode = 100
        versionName = "1.0.0"
    }

    // Fester Schlüssel, damit neue APKs ältere ohne Deinstallation aktualisieren.
    // Für eine Veröffentlichung im Play Store einen eigenen, geheimen Schlüssel verwenden.
    signingConfigs {
        create("lumen") {
            storeFile = file("lumen-browser.keystore")
            storeType = "jks"
            storePassword = "lumenbrowser"
            keyAlias = "lumen"
            keyPassword = "lumenbrowser"
        }
    }

    buildTypes {
        getByName("release") {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("lumen")
        }
        getByName("debug") {
            signingConfig = signingConfigs.getByName("lumen")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.webkit:webkit:1.12.1")
}
