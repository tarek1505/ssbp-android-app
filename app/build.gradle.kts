plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("com.google.gms.google-services")
}

android {
    namespace = "com.shopsomoy.ssbpapp"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.shopsomoy.ssbpapp"
        minSdk = 24
        targetSdk = 34
        versionCode = 19
        versionName = "8.3.0"
    }

    signingConfigs {
        create("release") {
            val ksPath = System.getenv("SSBP_KEYSTORE_PATH")
            if (!ksPath.isNullOrEmpty()) {
                storeFile = file(ksPath)
                storePassword = System.getenv("SSBP_KEYSTORE_PASSWORD") ?: "ssbp2026pass"
                keyAlias = System.getenv("SSBP_KEY_ALIAS") ?: "ssbpkey"
                keyPassword = System.getenv("SSBP_KEY_PASSWORD") ?: "ssbp2026pass"
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            isDebuggable = false
            val ksPath = System.getenv("SSBP_KEYSTORE_PATH")
            if (!ksPath.isNullOrEmpty()) {
                signingConfig = signingConfigs.getByName("release")
            }
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }

    lint {
        abortOnError = false
        checkReleaseBuilds = false
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.webkit:webkit:1.11.0")
    implementation("androidx.work:work-runtime-ktx:2.9.0")
    implementation("com.journeyapps:zxing-android-embedded:4.3.0")
    implementation("com.google.zxing:core:3.5.3")
    implementation(platform("com.google.firebase:firebase-bom:33.5.1"))
    implementation("com.google.firebase:firebase-messaging")
}
