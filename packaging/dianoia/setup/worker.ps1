# Does the installation and reports to a file. Used by setup.ps1 (window) and for installs without a window:
#   powershell -ExecutionPolicy Bypass -File worker.ps1 -Dir C:\Apps\Dianoia [-Hermes <folder of Hermes Agent 1.0.7>] [-Lang ko] [-CopyData]
param([Parameter(Mandatory)][string]$Dir, [string]$Hermes, [string]$Lang = 'en', [switch]$CopyData, [string]$Report, [string]$DataDir, [switch]$NoShortcuts, [string]$Url)
$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'
. "$PSScriptRoot\common.ps1"
$files = Join-Path (Split-Path $PSScriptRoot) 'files'
function Say($percent, $step) { $line = @{ percent = $percent; step = $step } | ConvertTo-Json -Compress; if ($Report) { [IO.File]::WriteAllText($Report, $line) } else { Write-Host $line } }
function Fail($code, $detail) { $line = @{ error = $code; detail = "$detail" } | ConvertTo-Json -Compress; if ($Report) { [IO.File]::WriteAllText($Report, $line) } else { Write-Host $line }; exit 1 }
try {
  $Dir = [IO.Path]::GetFullPath($Dir).TrimEnd('\')
  $DataDir = if ($DataDir) { [IO.Path]::GetFullPath($DataDir) } else { Join-Path $env:LOCALAPPDATA 'Dianoia' }
  if (Test-Running $Dir) { Fail 'running' $Dir }
  if ((Test-Path $Dir) -and (Get-ChildItem $Dir -Force | Select-Object -First 1) -and -not (Test-Ours $Dir)) { Fail 'folder' $Dir }
  Stop-Gateways $Dir
  New-Item -ItemType Directory -Force $Dir | Out-Null
  $mark = Join-Path $Dir 'dianoia-setup.txt'; if (-not (Test-Path $mark)) { Set-Content $mark 'copying' }
  # 1. Hermes Agent 1.0.7: kept from an earlier setup, copied from this PC, or the official download
  if ((Get-Content $mark -TotalCount 1) -ne 'base' -or (Get-Stamp $Dir) -ne $BaseCommit) {
    $from = if ($Hermes) { $Hermes } else { (Find-Hermes | Where-Object { $_.Commit -eq $BaseCommit } | Select-Object -First 1).App }
    Test-Space $Dir $(if ($from) { 5 } else { 7 })
    if ($from) {
      if ((Get-Stamp $from) -ne $BaseCommit) { Fail 'version' $from }
      Say 2 'copy'; $total = 4.45e9
      $job = Start-Process robocopy.exe -ArgumentList "`"$($from.TrimEnd('\'))`"", "`"$Dir`"", '/E /MT:16 /R:2 /W:2 /NFL /NDL /NJH /NJS /NP /COPY:DT /DCOPY:T' -PassThru -WindowStyle Hidden; $null = $job.Handle
      $disk = New-Object IO.DriveInfo ([IO.Path]::GetPathRoot($Dir)); $free = $disk.AvailableFreeSpace
      while (-not $job.WaitForExit(700)) { Say ([math]::Min(64, 2 + [int](62 * ($free - $disk.AvailableFreeSpace) / $total))) 'copy' }
      if ($job.ExitCode -ge 8) { Fail 'copy' "robocopy $($job.ExitCode)" }
    } else {
      $pack = Join-Path $Dir 'hermes-1.0.7.msix.part'; Say 1 'download'
      $link = if ($Url) { $Url } else { $BaseUrl }
      $job = Start-Process curl.exe -ArgumentList '-fsSL', '--retry', '5', '--retry-delay', '3', '-C', '-', '-o', "`"$pack`"", $link -PassThru -WindowStyle Hidden; $null = $job.Handle
      while (-not $job.WaitForExit(700)) { $at = if (Test-Path $pack) { (Get-Item $pack).Length } else { 0 }; Say ([math]::Min(50, 1 + [int](49 * $at / $BaseBytes))) 'download' }
      if ($job.ExitCode -ne 0 -and -not ((Test-Path $pack) -and (Get-Item $pack).Length -eq $BaseBytes)) { Fail 'download' "curl $($job.ExitCode)" }
      Say 51 'check'; $msix = Join-Path $Dir 'hermes-1.0.7.msix'; Move-Item -Force $pack $msix
      if (-not $Url) { $sign = Get-AuthenticodeSignature $msix; if ($sign.Status -ne 'Valid' -or $sign.SignerCertificate.Subject -notmatch 'O=Nous Research Inc\.') { Remove-Item $msix; Fail 'signature' $sign.Status } }
      Say 53 'unpack'; Expand-Package $msix $Dir
      Remove-Item $msix
      if ((Get-Stamp $Dir) -ne $BaseCommit) { Fail 'version' $Dir }
    }
    Set-Content $mark 'base'
  }
  # 2. Dianoia on top, done by the Python that comes with the copy
  Say 68 'apply'
  $py = (Get-ChildItem "$Dir\resources\agent-payload\tools\python-3*\python.exe" | Select-Object -First 1).FullName
  $old = if ($CopyData) { (Find-Hermes | Where-Object { $_.Commit -eq $BaseCommit } | Select-Object -First 1).Home } else { '' }
  $log = Join-Path $Dir 'setup.log'; $arguments = @('-I', '-B', "`"$PSScriptRoot\apply.py`"", "`"$Dir`"", "`"$files`"", "`"$(Join-Path $DataDir 'home')`"", $Lang); if ($old) { $arguments += "`"$old`"" }
  $job = Start-Process $py -ArgumentList $arguments -PassThru -WindowStyle Hidden -RedirectStandardOutput $log -RedirectStandardError "$log.err"; $null = $job.Handle
  while (-not $job.WaitForExit(400)) { $last = Get-Content $log -Tail 1 -ErrorAction SilentlyContinue; if ($last -match '^\{') { if ($Report) { [IO.File]::WriteAllText($Report, $last) } } }
  if ($job.ExitCode -ne 0) { Fail 'apply' ((Get-Content "$log.err" -Tail 3) -join ' ') }
  # 3. shortcuts and the entry in Windows' app list
  Copy-Item "$PSScriptRoot\uninstall.ps1", "$PSScriptRoot\common.ps1" $Dir -Force
  if (-not $NoShortcuts) { Add-Entries $Dir $DataDir $Lang (Get-Content "$files\version.txt" -TotalCount 1) }
  Say 100 'done'
} catch { Fail 'other' "$($_.Exception.Message) ($($_.InvocationInfo.ScriptLineNumber))" }
