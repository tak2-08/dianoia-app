# Removes the program folder, shortcuts and the entry in Windows' app list. Chats and settings stay unless asked.
param([string]$Data, [string]$Lang = 'en', [switch]$Quiet)
$dir = $PSScriptRoot; . "$dir\common.ps1"; Add-Type -AssemblyName System.Windows.Forms
$ko = $Lang -eq 'ko'; $ask = { param($t, $b) if ($Quiet) { 'No' } else { [Windows.Forms.MessageBox]::Show($t, 'Dianoia', $b, 'Question', 'Button2') } }
if (-not (Test-Ours $dir)) { exit 1 }
if (-not $Quiet -and (& $ask $(if ($ko) { 'Dianoia를 제거할까요? Hermes Agent는 그대로 남아요.' } else { 'Remove Dianoia? Hermes Agent stays.' }) 'OKCancel') -ne 'OK') { exit }
if (Test-Running $dir) { [void][Windows.Forms.MessageBox]::Show($(if ($ko) { 'Dianoia를 닫은 뒤 다시 해 주세요.' } else { 'Close Dianoia first.' }), 'Dianoia'); exit 1 }
Stop-Gateways $dir
$wipe = (& $ask $(if ($ko) { "대화와 설정도 지울까요? 되돌릴 수 없어요.`n$Data" } else { "Delete chats and settings too? This cannot be undone.`n$Data" }) 'YesNo') -eq 'Yes'
foreach ($l in Get-Links) { if ((Test-Path $l) -and (New-Object -ComObject WScript.Shell).CreateShortcut($l).TargetPath -eq "$dir\Dianoia.exe") { Remove-Item $l } }
if ((Get-ItemProperty $RegKey -ErrorAction SilentlyContinue).InstallLocation -eq $dir) { Remove-Item $RegKey -Recurse }
if ($wipe -and $Data -and (Test-Path "$Data\home\config.yaml")) { Remove-Item $Data -Recurse -Force }
# this script lies inside the folder: a last command removes it after we have left
Start-Process cmd.exe -ArgumentList "/c timeout /t 2 /nobreak >nul & rmdir /s /q `"$dir`"" -WindowStyle Hidden -WorkingDirectory $env:TEMP
