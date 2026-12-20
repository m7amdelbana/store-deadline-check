plugins {
    id("com.android.application")
}

android {
    namespace = "com.example.shop"
    ndkVersion = "27.0.12077973"
    defaultConfig {
        applicationId = "com.example.shop"
        targetSdk = libs.versions.target.sdk.get().toInt()
    }
    externalNativeBuild {
        cmake { path = file("src/main/cpp/CMakeLists.txt") }
    }
    buildTypes {
        release { isMinifyEnabled = true }
    }
}

dependencies {
    implementation(libs.play.billing)
}
