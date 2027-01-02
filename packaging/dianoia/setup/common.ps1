# Shared by the setup window, the worker and the uninstaller. Windows PowerShell 5.1.
$BaseCommit = '364f6582025d4c9c85690e1030924699f175b02d'   # Hermes Agent v1.0.7
$BaseUrl = 'https://hermes-assets.nousresearch.com/releases/tag/rc.1-v1.0.7/HermesBundled-1.0.7-win-x64.msix'
$BaseBytes = 1734843491
function Get-Stamp($app) { try { (Get-Content "$app\resources\install-stamp.json" -Raw -ErrorAction Stop | ConvertFrom-Json).commit } catch { '' } }
function Get-HermesHome { $h = [Environment]::GetEnvironmentVariable('HERMES_HOME', 'User'); if (-not $h) { $h = Join-Path $env:LOCALAPPDATA 'hermes' }; if (Test-Path "$h\config.yaml") { $h } else { '' } }
# Hermes Agent on this PC: Store or installer package, or an unpacked copy
function Find-Hermes {
  $at = @(Get-AppxPackage 'NousResearch.Hermes*' | Sort-Object { [version]$_.Version } -Descending | ForEach-Object { Join-Path $_.InstallLocation 'app' })
  $at += "$env:LOCALAPPDATA\Programs\Hermes Agent", "$env:LOCALAPPDATA\Programs\HermesBundled", "$env:ProgramFiles\Hermes Agent"
  foreach ($a in $at) { if (Test-Path "$a\Hermes Agent.exe") { $s = try { Get-Content "$a\resources\install-stamp.json" -Raw | ConvertFrom-Json } catch { $null }; [pscustomobject]@{ App = $a; Commit = $s.commit; Version = $s.displayVersion; Home = (Get-HermesHome) } } }
}
function Get-Of($dir) { Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith("$dir\", 'OrdinalIgnoreCase') } }
function Test-Running($dir) { [bool](Get-Of $dir | Where-Object { $_.Name -in 'Dianoia.exe', 'Hermes Agent.exe' }) }
function Stop-Gateways($dir) { Get-Of $dir | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }; if (Test-Path $dir) { Start-Sleep -Milliseconds 400 } }
function Test-Ours($dir) { Test-Path "$dir\dianoia-setup.txt" }
function Test-Space($dir, $gb) { $d = New-Object IO.DriveInfo ([IO.Path]::GetPathRoot($dir)); if ($d.AvailableFreeSpace -lt $gb * 1GB) { Fail 'space' $gb } }
# An .msix is a zip with escaped names; only its app folder is wanted.
function Expand-Package($msix, $dir) {
  Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
  $zip = [IO.Compression.ZipFile]::OpenRead($msix)
  try {
    $n = 0; $all = $zip.Entries.Count; $root = [IO.Path]::GetFullPath($dir) + '\'
    foreach ($e in $zip.Entries) {
      $n++; if ($n % 1500 -eq 0) { Say (53 + [int](14 * $n / $all)) 'unpack' }
      $name = [Uri]::UnescapeDataString($e.FullName); if (-not $name.StartsWith('app/') -or $name.EndsWith('/')) { continue }
      $to = [IO.Path]::GetFullPath((Join-Path $dir $name.Substring(4))); if (-not $to.StartsWith($root)) { throw "bad name in package: $name" }
      [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($to)) | Out-Null
      [IO.Compression.ZipFileExtensions]::ExtractToFile($e, $to, $true)
    }
  } finally { $zip.Dispose() }
}
$RegKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Dianoia'
function Get-Links { (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Dianoia.lnk'), (Join-Path ([Environment]::GetFolderPath('Programs')) 'Dianoia.lnk') }
function Add-Entries($dir, $data, $lang, $version) {
  $sh = New-Object -ComObject WScript.Shell
  foreach ($l in Get-Links) { $s = $sh.CreateShortcut($l); $s.TargetPath = "$dir\Dianoia.exe"; $s.WorkingDirectory = $dir; $s.IconLocation = "$dir\resources\icon.ico"; $s.Save() }
  New-Item -Force $RegKey | Out-Null
  $v = @{ DisplayName = 'Dianoia'; DisplayVersion = $version; Publisher = 'tak2-08'; InstallLocation = $dir; DisplayIcon = "$dir\resources\icon.ico"; URLInfoAbout = 'https://github.com/tak2-08/dianoia-app'
    UninstallString = "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$dir\uninstall.ps1`" -Data `"$data`" -Lang $lang" }
  foreach ($k in $v.Keys) { Set-ItemProperty $RegKey $k $v[$k] }
  Set-ItemProperty $RegKey EstimatedSize 4700000 -Type DWord; Set-ItemProperty $RegKey NoModify 1 -Type DWord; Set-ItemProperty $RegKey NoRepair 1 -Type DWord
}
