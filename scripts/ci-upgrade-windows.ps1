# CI only. An old install updated in place. Windows, on a clean machine:
#   1. the REAL published Recon Photos 0.1.0-alpha.1 installer is run, and settings are put where it keeps them;
#   2. the new "legacy" installer (same app id and names, new code) is run over it;
#   3. it must be the same folder, one program entry in Apps, the same two shortcuts, the settings untouched, and the full app
#      tests pass on it, with the sandbox on;
#   4. the fresh-install build (RT Photos) is then installed beside it: two apps, each running, and the new one carrying the old
#      settings across without touching them.
# Proves: same folder, one uninstall entry, shortcuts re-made and pointing at the program, settings kept, the new code running
# under the old names, and both builds side by side. Does NOT prove: taskbar pins, "Open with" entries, anything seen on a real
# desktop, or an old install made by hand rather than by this installer.
param([Parameter(Mandatory)][string]$Version)
$ErrorActionPreference = 'Stop'
$programs = Join-Path $env:LOCALAPPDATA 'Programs'
$startMenu = Join-Path $env:APPDATA 'Microsoft/Windows/Start Menu/Programs'
$desktop = [Environment]::GetFolderPath('Desktop')
$picture = (Get-Item test/pictures/a.jpg).FullName
$uninstallKeys = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall'

function Entries($name) { @(Get-ChildItem $uninstallKeys | ForEach-Object { Get-ItemProperty $_.PSPath } | Where-Object { $_.DisplayName -like "$name*" }) }
function Run($exe, $argList) { $p = Start-Process $exe -ArgumentList $argList -Wait -PassThru; if ($p.ExitCode -ne 0) { throw "$exe said $($p.ExitCode)" } }
function Shortcut($name, $target) {
  foreach ($link in (Join-Path $startMenu "$name.lnk"), (Join-Path $desktop "$name.lnk")) {
    if (-not (Test-Path $link)) { throw "the shortcut $link is missing" }
    $got = (New-Object -ComObject WScript.Shell).CreateShortcut($link).TargetPath
    if ($got -ne $target) { throw "the shortcut $link points at $got, not $target" }
  }
}
function Smoke($exe) { Run $exe @('--smoke', "`"$picture`"") }
function Check($exe, $folder, $theme, $look) { $env:RPHOTOS_APP = $exe; node scripts/ci-check-settings.cjs $picture $folder $theme $look; if ($LASTEXITCODE -ne 0) { throw "settings check failed for $exe" } }

Remove-Item -Recurse -Force (Join-Path $env:APPDATA 'RT Photos'), (Join-Path $env:APPDATA 'Recon Photos') -ErrorAction SilentlyContinue   # a clean start

# 1. the real old installer, checked against the checksum published with it
$tag = 'v0.1.0-alpha.1'
$base = "https://github.com/neogentrics/rt-photos/releases/download/$tag"
$old = Join-Path $env:RUNNER_TEMP 'Recon-Photos-Setup-0.1.0-alpha.1.exe'
Invoke-WebRequest "$base/Recon-Photos-Setup-0.1.0-alpha.1.exe" -OutFile $old
$sumsFile = Join-Path $env:RUNNER_TEMP 'SHA256SUMS.txt'
Invoke-WebRequest "$base/SHA256SUMS.txt" -OutFile $sumsFile
$line = Get-Content $sumsFile | Where-Object { $_ -match 'Recon-Photos-Setup-0.1.0-alpha.1.exe' } | Select-Object -First 1
if (-not $line) { throw 'the published checksums do not list the 0.1.0-alpha.1 installer' }
$want = ($line -split '\s+')[0].Trim().ToLower()
if ((Get-FileHash $old -Algorithm SHA256).Hash.ToLower() -ne $want) { throw 'the downloaded 0.1.0-alpha.1 installer does not match its published checksum' }
Run $old @('/S')
$oldExe = Get-ChildItem $programs -Recurse -Filter 'Recon Photos.exe' | Select-Object -First 1
if (-not $oldExe) { throw '0.1.0-alpha.1 was not installed' }
$dir = $oldExe.DirectoryName
$before = Entries 'Recon Photos'
if ($before.Count -ne 1 -or $before[0].DisplayVersion -ne '0.1.0-alpha.1') { throw "expected one 0.1.0-alpha.1 entry in Apps, found $($before.Count)" }
$key = $before[0].PSChildName
Shortcut 'Recon Photos' $oldExe.FullName
Smoke $oldExe.FullName
Write-Host "old install: $dir, entry $key, version $($before[0].DisplayVersion)"

# settings, where the old app keeps them (its settings folder is named after it)
$oldData = Join-Path $env:APPDATA 'Recon Photos'
New-Item -ItemType Directory -Force $oldData | Out-Null
$settings = Join-Path $oldData 'settings.json'
Set-Content $settings '{"theme":"light","look":"crystal","updates":"no"}' -NoNewline
$settingsHash = (Get-FileHash $settings).Hash

# 2. the update: the new installer with the old id, run over it
$legacy = (Get-Item dist-legacy/Recon-Photos-Setup-*.exe).FullName
Run $legacy @('/S')

# 3. what must be true
$exes = @(Get-ChildItem $programs -Recurse -Filter 'Recon Photos.exe')
if ($exes.Count -ne 1 -or $exes[0].DirectoryName -ne $dir) { throw "the program is not in the same single folder: $($exes.FullName)" }
if (Get-ChildItem $programs -Recurse -Filter 'RT Photos.exe') { throw 'an RT Photos program appeared: it was not an update in place' }
$after = Entries 'Recon Photos'
if ($after.Count -ne 1) { throw "expected one entry in Apps, found $($after.Count)" }
if ($after[0].PSChildName -ne $key) { throw 'the entry in Apps is a different one' }
if ($after[0].DisplayVersion -ne $Version) { throw "the entry says version $($after[0].DisplayVersion), not $Version" }
if ((Entries 'RT Photos').Count -ne 0) { throw 'an RT Photos entry appeared' }
Shortcut 'Recon Photos' $exes[0].FullName
if ((Get-FileHash $settings).Hash -ne $settingsHash) { throw 'the settings file changed' }
foreach ($f in 'LICENSE.txt', 'THIRD_PARTY_NOTICES.md', 'LICENSES.chromium.html', 'LGPL-2.1.txt') { if (-not (Test-Path (Join-Path $dir $f))) { throw "$f is missing after the update" } }
Check $exes[0].FullName 'Recon Photos' 'light' 'crystal'
if ((Get-FileHash $settings).Hash -ne $settingsHash) { throw 'the settings file changed when the updated app started' }
$env:RPHOTOS_APP = $exes[0].FullName
# the tests make their own settings folders; the seeded old one must not leak into them
$env:RPHOTOS_OLD_DATA = Join-Path $env:RUNNER_TEMP 'no-old-settings'
$env:RPHOTOS_EXPECT_NAME = 'Recon Photos'
npm run test:app
if ($LASTEXITCODE -ne 0) { throw 'the app tests failed on the updated install' }
Remove-Item Env:RPHOTOS_EXPECT_NAME, Env:RPHOTOS_OLD_DATA
Write-Host "updated in place: $dir, entry $key now $($after[0].DisplayVersion)"

# 4. a fresh install of the new build beside it
$rt = (Get-Item dist/RT-Photos-Setup-*.exe).FullName
Run $rt @('/S')
$rtExe = Get-ChildItem $programs -Recurse -Filter 'RT Photos.exe' | Select-Object -First 1
if (-not $rtExe) { throw 'RT Photos was not installed beside it' }
if ($rtExe.DirectoryName -eq $dir) { throw 'the two builds share a folder' }
if ((Entries 'Recon Photos').Count -ne 1 -or (Entries 'RT Photos').Count -ne 1) { throw 'expected one entry for each build in Apps' }
Shortcut 'Recon Photos' $exes[0].FullName
Shortcut 'RT Photos' $rtExe.FullName
Smoke $exes[0].FullName
Smoke $rtExe.FullName
Check $rtExe.FullName 'RT Photos' 'light' 'crystal'       # carried across from the old folder
if ((Get-FileHash $settings).Hash -ne $settingsHash) { throw 'the old settings file changed when RT Photos started' }
if ((Get-Content (Join-Path $env:APPDATA 'RT Photos/settings.json') -Raw) -ne (Get-Content $settings -Raw)) { throw 'RT Photos did not copy the old settings' }
Check $exes[0].FullName 'Recon Photos' 'light' 'crystal'
Write-Host 'both builds installed side by side, each starts, the old settings are kept and copied'

# leave nothing behind
foreach ($e in $exes[0].DirectoryName, $rtExe.DirectoryName) {
  $un = Get-ChildItem $e -Filter 'Uninstall*.exe' | Select-Object -First 1
  Run $un.FullName @('/S', "_?=$e")
}
