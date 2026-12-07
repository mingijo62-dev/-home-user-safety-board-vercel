# 자체안전점검 시정조치 현황판 - 회사 PC 자동 백업
#   -Install   : 설정(백업 키, 공용폴더, 시간, 보관 기간)을 묻고 작업 스케줄러에 등록한 뒤 시험 백업 1회
#   -Run       : 백업 1회 실행 (작업 스케줄러가 호출)
#   -Uninstall : 예약 작업과 설정 삭제 (공용폴더의 백업 파일은 지우지 않음)
param([switch]$Install, [switch]$Run, [switch]$Uninstall)

$ErrorActionPreference = 'Stop'
$DefaultUrl = 'https://jh-safety-board.vercel.app'
$AppDir     = Join-Path $env:APPDATA 'SafetyBoardBackup'
$CfgPath    = Join-Path $AppDir 'config.json'
$LocalLog   = Join-Path $AppDir 'backup-log.txt'
$TaskName   = 'SafetyBoardBackup'
$FilePart   = '_시정조치_백업.zip'
$PptPart    = '_시정조치_백업.pptx'

try { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 } catch {}

function Write-Log([string]$Folder, [string]$Msg) {
  $line = '{0}  {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Msg
  New-Item -ItemType Directory -Force -Path $AppDir | Out-Null
  Add-Content -Path $LocalLog -Value $line -Encoding UTF8
  if ($Folder -and (Test-Path -LiteralPath $Folder)) {
    try { Add-Content -LiteralPath (Join-Path $Folder '백업기록.txt') -Value $line -Encoding UTF8 } catch {}
  }
}

function Read-Config {
  if (-not (Test-Path $CfgPath)) { throw '설정 파일이 없습니다. 자동백업_등록.bat을 먼저 실행하세요.' }
  Get-Content -Path $CfgPath -Raw -Encoding UTF8 | ConvertFrom-Json
}

function Get-PlainKey($Enc) {
  $sec  = ConvertTo-SecureString $Enc
  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
  try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
}

function Save-Ppt($c, $key) {
  $pname = (Get-Date -Format 'yyyy-MM-dd') + $PptPart
  $ptmp  = Join-Path $env:TEMP $pname
  for ($i = 1; $i -le 2; $i++) {
    try {
      $res = Invoke-RestMethod -Uri ($c.url + '/api/backup-ppt') -Headers @{ 'x-backup-key' = $key; 'x-backup-from' = $env:COMPUTERNAME } -TimeoutSec 300
      if ($res.skipped) {
        $nx = ''; try { $nx = ([datetime]$res.next).ToString('yyyy-MM-dd') } catch {}
        Write-Log $c.folder ('PPT 건너뜀: 주 1회만 저장 (다음 PPT 백업 ' + $nx + ' 이후)')
        return
      }
      if (-not $res.url) { throw 'PPT 주소를 받지 못했습니다.' }
      Invoke-WebRequest -Uri $res.url -OutFile $ptmp -UseBasicParsing -TimeoutSec 900
      $info = Get-Item -LiteralPath $ptmp
      $head = [IO.File]::ReadAllBytes($ptmp)[0..1]
      if ($info.Length -lt 1000 -or $head[0] -ne 0x50 -or $head[1] -ne 0x4B) { throw '받은 파일이 PPT가 아닙니다.' }
      Copy-Item -LiteralPath $ptmp -Destination (Join-Path $c.folder $pname) -Force
      Remove-Item -LiteralPath $ptmp -Force
      $miss = $(if ($res.missingPhotos -gt 0) { ', 사진 ' + $res.missingPhotos + '장 누락' } else { '' })
      Write-Log $c.folder ('PPT 저장: {0} ({1:N1} MB, {2}건, 사진 {3}장{4})' -f $pname, ($info.Length / 1MB), $res.count, $res.photos, $miss)
      return
    } catch {
      Write-Log $c.folder ('PPT 실패({0}/2, ZIP 백업은 저장됨): {1}' -f $i, $_.Exception.Message)
      if ($i -lt 2) { Start-Sleep -Seconds 120 }
    }
  }
}

function Invoke-Backup {
  $c = Read-Config
  $key  = Get-PlainKey $c.key
  $name = (Get-Date -Format 'yyyy-MM-dd') + $FilePart
  $tmp  = Join-Path $env:TEMP $name
  for ($i = 1; $i -le 3; $i++) {
    try {
      Invoke-WebRequest -Uri ($c.url + '/api/backup') -Headers @{ 'x-backup-key' = $key; 'x-backup-from' = $env:COMPUTERNAME } `
        -OutFile $tmp -UseBasicParsing -TimeoutSec 180
      $info = Get-Item -LiteralPath $tmp
      $head = [IO.File]::ReadAllBytes($tmp)[0..1]
      if ($info.Length -lt 100 -or $head[0] -ne 0x50 -or $head[1] -ne 0x4B) { throw '받은 파일이 백업 ZIP이 아닙니다.' }
      if (-not (Test-Path -LiteralPath $c.folder)) { throw ('공용폴더에 접근할 수 없습니다: ' + $c.folder) }
      Copy-Item -LiteralPath $tmp -Destination (Join-Path $c.folder $name) -Force
      Remove-Item -LiteralPath $tmp -Force
      $cut = (Get-Date).AddDays(-[int]$c.keepDays)
      $old = Get-ChildItem -LiteralPath $c.folder -File | Where-Object { ($_.Name -like ('*' + $FilePart) -or $_.Name -like ('*' + $PptPart)) -and $_.LastWriteTime -lt $cut }
      foreach ($f in $old) { Remove-Item -LiteralPath $f.FullName -Force }
      Write-Log $c.folder ('성공: {0} ({1:N0} KB){2}' -f $name, ($info.Length / 1KB), $(if ($old) { ', 오래된 백업 ' + @($old).Count + '개 삭제' } else { '' }))
      if ($c.makePpt -ne $false) { Save-Ppt $c $key }
      return $true
    } catch {
      $msg = $_.Exception.Message
      if ($msg -match '401') { $msg = '백업 키가 맞지 않습니다. 자동백업_등록.bat을 다시 실행해 키를 넣어 주세요.' }
      elseif ($msg -match '503') { $msg = '사이트에 BACKUP_KEY가 설정되지 않았습니다. Vercel 환경 변수를 확인하세요.' }
      Write-Log $c.folder ('실패({0}/3): {1}' -f $i, $msg)
      if ($i -lt 3) { Start-Sleep -Seconds 300 }
    }
  }
  return $false
}

function Install-Backup {
  New-Item -ItemType Directory -Force -Path $AppDir | Out-Null
  $old = $null; if (Test-Path $CfgPath) { $old = Read-Config }
  Write-Host ''
  Write-Host '=== 시정조치 현황판 자동 백업 등록 ===' -ForegroundColor Cyan
  Write-Host ''

  $url = Read-Host ('1) 사이트 주소 [그냥 Enter = ' + $DefaultUrl + ']')
  if (-not $url) { $url = $DefaultUrl }
  $url = $url.Trim().TrimEnd('/')

  $sec = Read-Host '2) 백업 키를 붙여넣고 Enter (Vercel 환경 변수 BACKUP_KEY 값, 화면에는 * 로 보임)' -AsSecureString
  if ($sec.Length -gt 0) { $keyEnc = ConvertFrom-SecureString $sec }
  elseif ($old) { $keyEnc = $old.key; Write-Host '   기존 키를 그대로 씁니다.' }
  else { throw '백업 키가 없습니다.' }

  Write-Host '3) 잠시 뒤 뜨는 창에서 백업을 저장할 공용폴더를 고르세요. (창이 안 보이면 작업 표시줄 확인)'
  Add-Type -AssemblyName System.Windows.Forms
  $owner = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true }
  $dlg = New-Object System.Windows.Forms.FolderBrowserDialog
  $dlg.Description = '백업 파일을 저장할 공용폴더를 고르세요 (네트워크 > 172.19.1.97 또는 Z: 드라이브)'
  $dlg.ShowNewFolderButton = $true
  if ($old -and $old.folder) { $dlg.SelectedPath = $old.folder }
  $folder = $null
  if ($dlg.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { $folder = $dlg.SelectedPath }
  $owner.Dispose()
  if (-not $folder) {
    $hint = $(if ($old -and $old.folder) { ' [그냥 Enter = 기존 폴더 ' + $old.folder + ']' } else { '' })
    $folder = Read-Host ('   폴더 경로를 직접 입력하세요 (예: \\172.19.1.97\tpm\...\시정조치 백업)' + $hint)
    if (-not $folder -and $old -and $old.folder) { $folder = $old.folder }
  }
  if (-not $folder) { throw '폴더를 정하지 않아 중단합니다.' }
  $folder = $folder.Trim().Trim('"')
  if (-not (Test-Path -LiteralPath $folder)) {
    $yn = Read-Host ('   폴더가 없습니다. 새로 만들까요? (Y/N) ' + $folder)
    if ($yn -match '^[Yy]') { New-Item -ItemType Directory -Force -Path $folder | Out-Null } else { throw '폴더가 없어 중단합니다.' }
  }
  $probe = Join-Path $folder ('.write-test-' + [guid]::NewGuid().ToString('N') + '.tmp')
  try { Set-Content -LiteralPath $probe -Value 'ok'; Remove-Item -LiteralPath $probe -Force }
  catch { throw ('이 폴더에 파일을 만들 권한이 없습니다: ' + $folder) }
  Write-Host ('   저장 폴더: ' + $folder)

  $dTime = $(if ($old -and $old.time) { $old.time } else { '18:00' })
  $time = Read-Host ('4) 백업 시간 (24시간, 예: 18:00) [그냥 Enter = ' + $dTime + ']')
  if (-not $time) { $time = $dTime }
  if ($time -notmatch '^\d{1,2}:\d{2}$') { throw '시간 형식이 맞지 않습니다. 예: 18:00' }
  $at = [datetime]::ParseExact($time, 'H:mm', $null)

  # 기존 설정에 schedule이 없으면(예전 등록) 기본값은 매주 금요일
  $dMode = $(if ($old -and $old.schedule -eq 'daily') { '1' } elseif ($old -and $old.schedule -eq 'weekdays') { '2' } else { '3' })
  $mode = Read-Host ('5) 언제 할까요? 1 = 매일, 2 = 평일(월~금), 3 = 매주 금요일 [그냥 Enter = ' + $dMode + ']')
  if (-not $mode) { $mode = $dMode }
  $schedule = $(if ($mode -eq '1') { 'daily' } elseif ($mode -eq '2') { 'weekdays' } else { 'friday' })
  $weekdays = ($schedule -eq 'weekdays')
  $schedText = @{ daily = '매일'; weekdays = '평일(월~금)'; friday = '매주 금요일' }[$schedule]

  $dKeep = $(if ($old -and $old.keepDays) { $old.keepDays } else { 90 })
  $keep = Read-Host ('6) 보관 기간(일) - 이보다 오래된 백업은 자동 삭제 [그냥 Enter = ' + $dKeep + ']')
  if (-not $keep) { $keep = $dKeep }
  $keep = [int]$keep

  $dPpt = $(if ($old -and $old.makePpt -eq $false) { '2' } else { '1' })
  $pp = Read-Host ('7) 사진이 들어간 점검 양식 PPT도 함께 저장할까요? 1 = 예, 2 = 아니오 (엑셀 ZIP만) [그냥 Enter = ' + $dPpt + ']')
  if (-not $pp) { $pp = $dPpt }
  $makePpt = ($pp -ne '2')

  $cfg = [ordered]@{ url = $url; key = $keyEnc; folder = $folder; time = $time; schedule = $schedule; weekdays = $weekdays; keepDays = $keep; makePpt = $makePpt }
  ($cfg | ConvertTo-Json) | Set-Content -Path $CfgPath -Encoding UTF8
  $ps = Join-Path $AppDir 'safety-backup.ps1'
  if ($PSCommandPath -ne $ps) { Copy-Item -LiteralPath $PSCommandPath -Destination $ps -Force }

  $arg = '-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + $ps + '" -Run'
  $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $arg
  if ($schedule -eq 'friday') { $trigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Friday -At $at }
  elseif ($weekdays) { $trigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Monday, Tuesday, Wednesday, Thursday, Friday -At $at }
  else { $trigger = New-ScheduledTaskTrigger -Daily -At $at }
  $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 60) -MultipleInstances IgnoreNew
  $principal = New-ScheduledTaskPrincipal -UserId ($env:USERDOMAIN + '\' + $env:USERNAME) -LogonType Interactive -RunLevel Limited
  Register-ScheduledTask -TaskName $TaskName -Description '자체안전점검 시정조치 현황판 자동 백업 (공용폴더 저장)' `
    -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force | Out-Null

  Write-Host ''
  Write-Host ('등록 완료: ' + $schedText + ' ' + $time + ', 보관 ' + $keep + '일' + $(if ($makePpt) { ', PPT 포함' } else { '' })) -ForegroundColor Green
  if ($makePpt) { Write-Host '(PPT는 사진이 많아 만드는 데 1~2분 걸릴 수 있습니다)' }
  Write-Host '지금 시험 백업을 1회 실행합니다...'
  if (Invoke-Backup) {
    Write-Host '시험 백업 성공! 공용폴더를 엽니다.' -ForegroundColor Green
    Start-Process explorer.exe -ArgumentList ('"' + $folder + '"')
  } else {
    Write-Host '시험 백업 실패. 아래 기록을 확인하세요.' -ForegroundColor Red
    Get-Content -Path $LocalLog -Encoding UTF8 -Tail 3
  }
}

function Uninstall-Backup {
  try { Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction Stop; Write-Host '예약 작업을 삭제했습니다.' }
  catch { Write-Host '등록된 예약 작업이 없습니다.' }
  if (Test-Path $AppDir) { Remove-Item -LiteralPath $AppDir -Recurse -Force; Write-Host '설정(백업 키 포함)을 삭제했습니다.' }
  Write-Host '공용폴더에 이미 저장된 백업 파일은 그대로 남아 있습니다.'
}

try {
  if ($Install) { Install-Backup }
  elseif ($Uninstall) { Uninstall-Backup }
  elseif ($Run) { if (Invoke-Backup) { exit 0 } else { exit 1 } }
  else { Write-Host '사용법: 자동백업_등록.bat / 자동백업_해제.bat 을 더블클릭하세요.' }
} catch {
  Write-Host ('오류: ' + $_.Exception.Message) -ForegroundColor Red
  if ($Run) { Write-Log $null ('오류: ' + $_.Exception.Message); exit 1 }
}
