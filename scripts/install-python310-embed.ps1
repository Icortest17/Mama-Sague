$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$tools = Join-Path $root "tools"
$downloadDir = Join-Path $tools "downloads"
$target = Join-Path $tools "python310-embed"
$zip = Join-Path $downloadDir "python-3.10.11-embed-amd64.zip"
$getPip = Join-Path $downloadDir "get-pip.py"
$pythonUrl = "https://www.python.org/ftp/python/3.10.11/python-3.10.11-embed-amd64.zip"
$pipUrl = "https://bootstrap.pypa.io/get-pip.py"

New-Item -ItemType Directory -Force -Path $downloadDir | Out-Null

if (!(Test-Path (Join-Path $target "python.exe"))) {
  if (!(Test-Path $zip)) {
    Invoke-WebRequest -Uri $pythonUrl -OutFile $zip
  }
  if (Test-Path $target) {
    Remove-Item -LiteralPath $target -Recurse -Force
  }
  New-Item -ItemType Directory -Force -Path $target | Out-Null
  Expand-Archive -LiteralPath $zip -DestinationPath $target -Force
}

$pth = Join-Path $target "python310._pth"
if (Test-Path $pth) {
  $lines = Get-Content $pth
  $lines = $lines | ForEach-Object { $_ -replace "#import site", "import site" }
  if ($lines -notcontains "..\SadTalker") {
    $lines = @("..\SadTalker") + $lines
  }
  Set-Content -LiteralPath $pth -Value $lines -Encoding ASCII
}

if (!(Test-Path (Join-Path $target "Scripts\pip.exe"))) {
  if (!(Test-Path $getPip)) {
    Invoke-WebRequest -Uri $pipUrl -OutFile $getPip
  }
  & (Join-Path $target "python.exe") $getPip
  if ($LASTEXITCODE -ne 0) {
    throw "Could not bootstrap pip for embedded Python 3.10."
  }
}

& (Join-Path $target "python.exe") --version
Write-Host "Embedded Python 3.10 ready at $target"
