// Throwaway spike (ticket 17): innertubex's JVM ("desktop") target on a plain JVM.
plugins {
  kotlin("jvm") version "2.4.20"
  kotlin("plugin.serialization") version "2.4.20"
  application
}

repositories {
  mavenCentral()
  maven("https://jitpack.io")
}

val innertubexVersion = providers.gradleProperty("innertubex").getOrElse("0.8.6")

dependencies {
  // The same artifacts and versions as apps/mobile/modules/wave-native/android/build.gradle,
  // except the desktop variant of innertubex and no Android.
  implementation("com.github.MetrolistGroup.innertubex:innertubex:$innertubexVersion")
  implementation("io.ktor:ktor-client-okhttp:3.6.0")
  implementation(platform("com.squareup.okhttp3:okhttp-bom:5.5.0"))
  implementation("io.ktor:ktor-client-content-negotiation:3.6.0")
  implementation("io.ktor:ktor-serialization-kotlinx-json:3.6.0")
  implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.11.0")
}

kotlin { jvmToolchain(21) }

application { mainClass.set("spike.MainKt") }

// One fat JAR, the shape the desktop would ship.
tasks.register<Jar>("fatJar") {
  archiveFileName.set(if (innertubexVersion == "0.8.6") "yt-jvm-spike.jar" else "yt-jvm-spike-$innertubexVersion.jar")
  manifest { attributes["Main-Class"] = "spike.MainKt" }
  duplicatesStrategy = DuplicatesStrategy.EXCLUDE
  from(sourceSets.main.get().output)
  dependsOn(configurations.runtimeClasspath)
  from({ configurations.runtimeClasspath.get().map { if (it.isDirectory) it else zipTree(it) } }) {
    exclude("META-INF/*.SF", "META-INF/*.DSA", "META-INF/*.RSA", "META-INF/versions/9/module-info.class", "module-info.class")
  }
}

// The phone's Android-free YT files, compiled as they are from apps/mobile (no copy): the test of
// whether a plain Kotlin/JVM module could hold them. Left out: YtPages, YtPlaylistWrites and
// YtStreamCache, which need the Android-bound YtClient or YtStream (YtStreamResolver.kt).
val phoneYt = listOf(
  "YtAccountMenu.kt", "YtAlbumParser.kt", "YtArtistParser.kt", "YtFailure.kt", "YtHomeParser.kt",
  "YtLibraryParser.kt", "YtLikes.kt", "YtLookupLog.kt", "YtLoudness.kt", "YtMedia.kt", "YtMediaUrls.kt",
  "YtOwnPlaylistParser.kt", "YtPlayerRecorder.kt", "YtPlaylistParser.kt",
  "YtRadioParser.kt", "YtRefusal.kt", "YtSearchParser.kt", "YtSession.kt", "YtSessionStore.kt",
  "YtSignInPage.kt", "YtStreams.kt", "YtWatchParser.kt", "potoken/YtBotGuard.kt",
)
sourceSets.main {
  kotlin.srcDir("../../apps/mobile/modules/wave-native/android/src/main/java")
  kotlin.include("spike/**")
  phoneYt.forEach { kotlin.include("expo/modules/wavenative/yt/$it") }
}
