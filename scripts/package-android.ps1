# Builds release\OpenStand-Android-debug-key.apk, signed with this computer's debug key: for your own device.
# scripts\sign-android.ps1 makes the official release\OpenStand-Android.apk from it.
#   npm run package:android
# Needs JDK 17 or later and the Android SDK (Platform 35, Build Tools 35). JAVA_HOME and ANDROID_HOME name their
# folders where Android Studio's own are not found. android\gradlew downloads Gradle the first time.
param([switch] $SkipWebBuild)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'android-tools.ps1')
$root = Split-Path $PSScriptRoot -Parent
$sdk = Find-AndroidSdk
Use-Jdk

Push-Location $root
try {
    if (-not $SkipWebBuild) {
        & npm.cmd run build
        if ($LASTEXITCODE) { throw 'The web build failed.' }
    }
    if (-not (Test-Path -LiteralPath 'dist\index.html')) { throw 'Build the web player before packaging Android.' }
    & '.\android\gradlew.bat' --project-dir android --console plain assembleRelease
    if ($LASTEXITCODE) { throw 'Gradle could not package the app.' }
    $null = New-Item -ItemType Directory -Force -Path release
    $apk = 'release\OpenStand-Android-debug-key.apk'
    Copy-Item -LiteralPath 'android\app\build\outputs\apk\release\app-release.apk' -Destination $apk -Force
    & (Join-Path $sdk 'build-tools\35.0.0\apksigner.bat') verify --verbose $apk
    if ($LASTEXITCODE) { throw 'Android signing verification failed.' }
    Write-Output (Get-Item -LiteralPath $apk).FullName
} finally {
    Pop-Location
}
