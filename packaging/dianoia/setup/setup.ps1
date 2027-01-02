# The setup window. -Shot <png> draws it into a picture and leaves (for checks).
param([string]$Shot, [string]$Lang, [string]$State)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\common.ps1"
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type -Namespace W -Name Dpi -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); [DllImport("dwmapi.dll")] public static extern int DwmSetWindowAttribute(IntPtr h, int a, ref int v, int s);'
[void][W.Dpi]::SetProcessDPIAware(); [Windows.Forms.Application]::EnableVisualStyles()
if (-not $Lang) { $Lang = if ((Get-UICulture).Name -like 'ko*') { 'ko' } else { 'en' } }
$ko = $Lang -eq 'ko'
$T = if ($ko) { @{
  title = 'Dianoia 설치'; sub = 'Hermes Agent 1.0.7을 복사해 그 위에 Dianoia를 올려요. 원래 Hermes Agent는 그대로 남아요.'
  found = '이 PC의 Hermes Agent 1.0.7을 써요. 내려받을 것은 없어요.'; get = '공식 Hermes Agent 1.0.7을 내려받아요(1.7 GB).'; newer = '이 PC의 Hermes Agent는 {0}이라, 맞는 1.0.7을 공식 주소에서 내려받아요(1.7 GB).'; again = '설치된 Dianoia를 새 버전으로 바꿔요. 대화와 설정은 그대로예요.'
  place = '설치 위치'; change = '바꾸기'; data = '지금 쓰던 대화와 설정도 가져오기'; dataNote = '로그인한 계정은 Dianoia에서 다시 로그인해야 해요.'
  go = '설치'; update = '업데이트'; close = '닫기'; open = 'Dianoia 열기'; retry = '다시 시도'; done = '설치가 끝났어요.'; free = '필요 공간 {0} GB, 남은 공간 {1} GB'
  copy = 'Hermes Agent 복사 중'; download = 'Hermes Agent 내려받는 중'; check = '서명 확인 중'; unpack = '압축 푸는 중'; apply = 'Dianoia 적용 중'; cancel = '설치를 멈출까요? 다시 실행하면 이어서 할 수 있어요.'
  e_running = 'Dianoia가 열려 있어요. 닫은 뒤 다시 시도해 주세요.'; e_folder = '이 폴더에는 다른 파일이 있어요. 빈 폴더를 골라 주세요.'; e_space = '공간이 모자라요. 다른 드라이브를 골라 주세요.'; e_download = '내려받지 못했어요. 인터넷 연결을 확인해 주세요. 다시 시도하면 이어서 받아요.'; e_signature = '내려받은 파일의 서명이 맞지 않아 지웠어요.'; e_version = 'Hermes Agent 1.0.7이 아니에요.'; e_other = '설치하지 못했어요.'
} } else { @{
  title = 'Install Dianoia'; sub = 'Copies Hermes Agent 1.0.7 and puts Dianoia on top. Your Hermes Agent stays as it is.'
  found = 'Uses the Hermes Agent 1.0.7 on this PC. Nothing to download.'; get = 'Downloads the official Hermes Agent 1.0.7 (1.7 GB).'; newer = 'This PC has Hermes Agent {0}. The matching 1.0.7 is downloaded from its official address (1.7 GB).'; again = 'Updates the installed Dianoia. Chats and settings stay.'
  place = 'Install to'; change = 'Change'; data = 'Bring my chats and settings'; dataNote = 'Accounts need to be signed in again in Dianoia.'
  go = 'Install'; update = 'Update'; close = 'Close'; open = 'Open Dianoia'; retry = 'Try again'; done = 'Dianoia is installed.'; free = 'Needs {0} GB, {1} GB free'
  copy = 'Copying Hermes Agent'; download = 'Downloading Hermes Agent'; check = 'Checking the signature'; unpack = 'Unpacking'; apply = 'Applying Dianoia'; cancel = 'Stop the installation? Running it again carries on.'
  e_running = 'Dianoia is open. Close it and try again.'; e_folder = 'This folder holds other files. Choose an empty one.'; e_space = 'Not enough space. Choose another drive.'; e_download = 'The download failed. Check your connection; trying again carries on where it stopped.'; e_signature = 'The signature of the downloaded file did not match, so it was deleted.'; e_version = 'This is not Hermes Agent 1.0.7.'; e_other = 'The installation failed.'
} }
$hermes = @(Find-Hermes); $base = $hermes | Where-Object { $_.Commit -eq $BaseCommit } | Select-Object -First 1
$had = try { (Get-ItemProperty $RegKey -ErrorAction Stop).InstallLocation } catch { '' }
$script:dir = if ($had -and (Test-Ours $had)) { $had } else { Join-Path $env:LOCALAPPDATA 'Programs\Dianoia' }
$again = { (Test-Ours $script:dir) -and (Get-Content "$($script:dir)\dianoia-setup.txt" -TotalCount 1) -eq 'base' }
$script:run = $null; $script:report = Join-Path ([IO.Path]::GetTempPath()) "dianoia-setup-$PID.json"; $script:done = $false

$light = try { (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize' -ErrorAction Stop).AppsUseLightTheme -ne 0 } catch { $true }
$c = if ($light) { @{ back = '#FFFFFF'; text = '#1A1A1C'; soft = '#66666B'; line = '#DDDDE0' } } else { @{ back = '#17171A'; text = '#F2F2F3'; soft = '#A2A2A8'; line = '#3A3A40' } }
$col = { param($h) [Drawing.ColorTranslator]::FromHtml($h) }; $orange = & $col '#FF6600'
$g = [Drawing.Graphics]::FromHwnd([IntPtr]::Zero); $k = $g.DpiX / 96; $g.Dispose(); $px = { param($n) [int]($n * $k) }
$face = if ($ko) { 'Malgun Gothic' } else { 'Segoe UI' }; $font = { param($s, $b) New-Object Drawing.Font $face, $s, $(if ($b) { [Drawing.FontStyle]::Bold } else { [Drawing.FontStyle]::Regular }) }
$w = New-Object Windows.Forms.Form -Property @{ Text = 'Dianoia'; ClientSize = New-Object Drawing.Size (& $px 520), (& $px 372); FormBorderStyle = 'FixedSingle'; MaximizeBox = $false; StartPosition = 'CenterScreen'; BackColor = (& $col $c.back); ForeColor = (& $col $c.text); AutoScaleMode = 'None' }
try { $w.Icon = New-Object Drawing.Icon (Join-Path (Split-Path $PSScriptRoot) 'files\icon.ico') } catch {}
$label = { param($text, $x, $y, $wide, $high, $size, $bold, $colour) $l = New-Object Windows.Forms.Label -Property @{ Text = $text; Location = New-Object Drawing.Point (& $px $x), (& $px $y); Size = New-Object Drawing.Size (& $px $wide), (& $px $high); Font = (& $font $size $bold); ForeColor = (& $col $colour); UseMnemonic = $false }; $w.Controls.Add($l); $l }
$button = { param($text, $x, $y, $wide, $main) $b = New-Object Windows.Forms.Button -Property @{ Text = $text; Location = New-Object Drawing.Point (& $px $x), (& $px $y); Size = New-Object Drawing.Size (& $px $wide), (& $px 34); FlatStyle = 'Flat'; Font = (& $font 9.5 $main); UseVisualStyleBackColor = $false }
  if ($main) { $b.BackColor = $orange; $b.ForeColor = [Drawing.Color]::White; $b.FlatAppearance.BorderSize = 0 } else { $b.BackColor = (& $col $c.back); $b.ForeColor = (& $col $c.text); $b.FlatAppearance.BorderColor = (& $col $c.line) }; $w.Controls.Add($b); $b }
$null = & $label $T.title 28 26 460 34 16 $true $c.text
$null = & $label $T.sub 29 64 462 40 9.5 $false $c.soft
$null = & $label $T.place 29 122 300 20 9 $true $c.text
$where = & $label '' 29 144 366 20 9.5 $false $c.text; $where.AutoEllipsis = $true
$space = & $label '' 29 164 366 18 8.5 $false $c.soft
$pick = & $button $T.change 404 142 88 $false
$how = & $label '' 29 200 462 38 9.5 $false $c.soft
$bring = New-Object Windows.Forms.CheckBox -Property @{ Text = $T.data; Location = New-Object Drawing.Point (& $px 30), (& $px 240); Size = New-Object Drawing.Size (& $px 460), (& $px 24); Font = (& $font 9.5 $false); Checked = $true; UseMnemonic = $false }; $w.Controls.Add($bring)
$bringNote = & $label $T.dataNote 48 264 440 18 8.5 $false $c.soft
$rail = New-Object Windows.Forms.Panel -Property @{ Location = New-Object Drawing.Point (& $px 30), (& $px 300); Size = New-Object Drawing.Size (& $px 460), (& $px 4); BackColor = (& $col $c.line); Visible = $false }; $w.Controls.Add($rail)
$bar = New-Object Windows.Forms.Panel -Property @{ Location = New-Object Drawing.Point 0, 0; Size = New-Object Drawing.Size 0, (& $px 4); BackColor = $orange }; $rail.Controls.Add($bar)
$note = & $label '' 29 318 300 40 9.5 $false $c.soft
$go = & $button $T.go 388 318 104 $true; $close = & $button $T.close 290 318 90 $false; $w.AcceptButton = $go; $w.CancelButton = $close
function Show-Place {
  $up = & $again; $where.Text = $script:dir; $need = if ($up) { 1 } elseif ($base) { 5 } else { 7 }
  $free = try { [math]::Floor((New-Object IO.DriveInfo ([IO.Path]::GetPathRoot($script:dir))).AvailableFreeSpace / 1GB) } catch { 0 }
  $space.Text = $T.free -f $need, $free; $space.ForeColor = if ($free -lt $need) { $orange } else { & $col $c.soft }
  $how.Text = if ($up) { $T.again } elseif ($base) { $T.found } elseif ($hermes) { $T.newer -f $hermes[0].Version } else { $T.get }
  $bring.Visible = $bringNote.Visible = [bool]($base -and $base.Home -and -not $up -and -not (Test-Path "$env:LOCALAPPDATA\Dianoia\home\config.yaml")); $go.Text = if ($up) { $T.update } else { $T.go }
}
function Set-Busy($on) { $pick.Enabled = -not $on; $bring.Enabled = -not $on; $go.Enabled = -not $on; $go.BackColor = if ($on) { & $col $c.line } else { $orange }; $rail.Visible = $on }
function Show-At($percent, $text) { $bar.Width = [int]($rail.Width * $percent / 100); $note.ForeColor = & $col $c.soft; $note.Text = "$text  $percent%" }
function Read-Report { try { Get-Content $script:report -Raw -ErrorAction Stop | ConvertFrom-Json } catch { $null } }
$pick.Add_Click({ $d = New-Object Windows.Forms.FolderBrowserDialog -Property @{ Description = $T.place; ShowNewFolderButton = $true }
  if ($d.ShowDialog($w) -eq 'OK') { $p = $d.SelectedPath; if (-not (Test-Ours $p) -and ((Split-Path $p -Leaf) -ne 'Dianoia')) { $p = Join-Path $p 'Dianoia' }; $script:dir = $p; Show-Place } })
$timer = New-Object Windows.Forms.Timer -Property @{ Interval = 400 }
$timer.Add_Tick({
  $r = Read-Report
  if ($r.step -and $r.step -ne 'done') { $s = if ($T[$r.step]) { $T[$r.step] } else { $T.apply }; Show-At $r.percent $s }
  if ($script:run.HasExited) {
    $timer.Stop(); Set-Busy $false; $r = Read-Report; Remove-Item $script:report -ErrorAction SilentlyContinue
    if ($script:run.ExitCode -eq 0) { $script:done = $true; $note.Text = $T.done; $note.ForeColor = & $col $c.text; $go.Text = $T.open; $pick.Enabled = $bring.Enabled = $false }
    else { $e = if ($r.error -and $T["e_$($r.error)"]) { $T["e_$($r.error)"] } else { $T.e_other }; $note.Text = $e; $note.ForeColor = $orange; $note.Width = & $px 252; $go.Text = $T.retry; if ($r.detail) { (New-Object Windows.Forms.ToolTip).SetToolTip($note, $r.detail) } }
  }
})
$go.Add_Click({
  if ($script:done) { Start-Process "$($script:dir)\Dianoia.exe" -WorkingDirectory $script:dir; $w.Close(); return }
  Set-Busy $true; Show-At 0 $T.apply
  $a = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSScriptRoot\worker.ps1`"", '-Dir', "`"$($script:dir)`"", '-Lang', $Lang, '-Report', "`"$($script:report)`""); if ($bring.Visible -and $bring.Checked) { $a += '-CopyData' }
  $script:run = Start-Process powershell.exe -ArgumentList $a -WindowStyle Hidden -PassThru; $null = $script:run.Handle; $timer.Start()
})
$close.Add_Click({ $w.Close() })
$w.Add_FormClosing({ param($s, $e) if ($script:run -and -not $script:run.HasExited) { if ([Windows.Forms.MessageBox]::Show($w, $T.cancel, 'Dianoia', 'YesNo', 'Question') -eq 'Yes') { & taskkill.exe /PID $script:run.Id /T /F 2>$null | Out-Null } else { $e.Cancel = $true } } })
$w.Add_Shown({ $v = if ($light) { 0 } else { 1 }; [void][W.Dpi]::DwmSetWindowAttribute($w.Handle, 20, [ref]$v, 4); $w.Activate()
  if ($Shot) { if ($State -eq 'busy') { Set-Busy $true; Show-At 42 $T.copy }; if ($State -eq 'error') { $note.Text = $T.e_folder; $note.ForeColor = $orange; $note.Width = & $px 252; $go.Text = $T.retry }; $w.Refresh(); $b = New-Object Drawing.Bitmap $w.Width, $w.Height; $w.DrawToBitmap($b, (New-Object Drawing.Rectangle 0, 0, $w.Width, $w.Height)); $b.Save($Shot); $w.Close() } })
Show-Place; [void]$w.ShowDialog()
