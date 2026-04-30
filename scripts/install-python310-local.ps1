$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$tools = Join-Path $root "tools"
$downloadDir = Join-Path $tools "downloads"
$target = "C:\tmp\mama-sage-python310"
$installer = Join-Path $downloadDir "python-3.10.11-amd64.exe"
$log = Join-Path $downloadDir "python-3.10-install.log"
$url = "https://www.python.org/ftp/python/3.10.11/python-3.10.11-amd64.exe"

New-Item -ItemType Directory -Force -Path $downloadDir | Out-Null

if (Test-Path (Join-Path $target "python.exe")) {
  Write-Host "Python 3.10 is already installed locally at $target"
  exit 0
}

if (!(Test-Path $installer)) {
  Invoke-WebRequest -Uri $url -OutFile $installer
}

$process = Start-Process -FilePath $installer -ArgumentList @(
  "/quiet",
  "/log",
  "$log",
  "InstallAllUsers=0",
  "PrependPath=0",
  "Include_launcher=0",
  "InstallLauncherAllUsers=0",
  "Include_test=0",
  "Include_pip=1",
  "Shortcuts=0",
  "TargetDir=$target"
) -Wait -PassThru

if ($process.ExitCode -ne 0) {
  throw "Python installer failed with exit code $($process.ExitCode)."
}

$python = Join-Path $target "python.exe"
if (!(Test-Path $python)) {
  throw "Python 3.10 local installation did not finish correctly."
}

& $python --version
Write-Host "Python 3.10 installed locally at $target"
