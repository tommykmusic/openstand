# Makes release\OpenStand-Android.apk, the official Android download, by signing the packaged app with the
# project's own key.
#   npm run package:android
#   npm run sign:android
# The first time, it makes the key and asks you to choose a password. Android installs an update only when it is
# signed with the same key, and Google registers an app under its key: keep the key file and the password safe, with
# a backup, and never put either in the repository. Lost, neither can be replaced.
# -Key names another key file. -PasswordVariable names an environment variable that holds the password, for a build
# server; without it, the JDK's keytool and Android's apksigner ask for the password themselves.
param(
    [string] $Key = (Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'OpenStand signing key\openstand.p12'),
    [string] $PasswordVariable
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'android-tools.ps1')
$root = Split-Path $PSScriptRoot -Parent
$built = Join-Path $root 'release\OpenStand-Android-debug-key.apk'
$signed = Join-Path $root 'release\OpenStand-Android.apk'
if (-not (Test-Path -LiteralPath $built)) { throw 'Run "npm run package:android" first.' }
$apksigner = Join-Path (Find-AndroidSdk) 'build-tools\35.0.0\apksigner.bat'
Use-Jdk

if (-not (Test-Path -LiteralPath $Key)) {
    Write-Host "There is no key at $Key yet, so this makes one. Choose a password of at least 6 characters."
    Write-Host 'What you type stays invisible. You will be asked for it once more when the app is signed.'
    $null = New-Item -ItemType Directory -Force -Path (Split-Path $Key)
    $password = if ($PasswordVariable) { @('-storepass:env', $PasswordVariable) } else { @() }
    & (Join-Path $env:JAVA_HOME 'bin\keytool.exe') -genkeypair -keystore $Key -storetype PKCS12 -alias openstand `
        -keyalg RSA -keysize 4096 -validity 20000 -dname 'CN=OpenStand' @password
    if ($LASTEXITCODE -or -not (Test-Path -LiteralPath $Key)) { throw 'No key was made.' }
}

$password = if ($PasswordVariable) { @('--ks-pass', "env:$PasswordVariable") } else { @() }
if (Test-Path -LiteralPath $signed) { Remove-Item -LiteralPath $signed }
& $apksigner sign --ks $Key --ks-key-alias openstand @password --v4-signing-enabled false --out $signed $built
if ($LASTEXITCODE -or -not (Test-Path -LiteralPath $signed)) { throw 'The app was not signed.' }
$report = & $apksigner verify --print-certs $signed
if ($LASTEXITCODE) { throw 'Android signing verification failed.' }
if ($report -match 'Android Debug') { throw 'The app still has the debug signature.' }
$report
Write-Output "Signed: $signed"
Write-Output "Back up $Key and its password now, if you have not yet."
