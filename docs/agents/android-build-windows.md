# Android builds on the owner's Windows machine

- `JAVA_HOME=C:\tools\jdk-17.0.20.1+1`; SDK in `%LOCALAPPDATA%\Android\Sdk`.
- `expo prebuild --clean --platform android --no-install` in `apps/mobile`, then in `android/`
  a `local.properties` with forward slashes (`sdk.dir=…`, `cmake.dir=C:/tools/cmake-3.22.1`: its
  Ninja handles pnpm's long paths) and `./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a`.
- After a `packages/core` change, delete `android/app/build/generated/assets/react` to rebundle.
- About twenty `wave-native` JVM tests fail only on Windows (path separators, file replacement); CI runs them.
