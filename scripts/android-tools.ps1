# Where the Android scripts find the SDK and the JDK.

# The SDK's folder, also set as ANDROID_HOME for Gradle.
function Find-AndroidSdk {
    $sdk = @($env:ANDROID_HOME, $env:ANDROID_SDK_ROOT, (Join-Path $env:LOCALAPPDATA 'Android\Sdk')) |
        Where-Object { $_ -and (Test-Path -LiteralPath (Join-Path $_ 'platforms\android-35\android.jar')) -and
            (Test-Path -LiteralPath (Join-Path $_ 'build-tools\35.0.0\apksigner.bat')) } | Select-Object -First 1
    if (-not $sdk) { throw 'Install Android SDK Platform 35 and Build Tools 35.0.0, and set ANDROID_HOME to the SDK folder.' }
    $env:ANDROID_HOME = $sdk
    $env:ANDROID_SDK_ROOT = $sdk
    return $sdk
}

# Sets JAVA_HOME to a JDK: the one it names, Android Studio's, or the one on PATH.
function Use-Jdk {
    $onPath = Get-Command javac.exe -ErrorAction SilentlyContinue
    $jdk = @($env:JAVA_HOME, (Join-Path $env:ProgramFiles 'Android\Android Studio\jbr'),
        $(if ($onPath) { Split-Path (Split-Path $onPath.Source) })) |
        Where-Object { $_ -and (Test-Path -LiteralPath (Join-Path $_ 'bin\javac.exe')) } | Select-Object -First 1
    if (-not $jdk) { throw 'Install JDK 17 or later, and set JAVA_HOME to its folder.' }
    $env:JAVA_HOME = $jdk
}
