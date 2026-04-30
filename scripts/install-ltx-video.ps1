$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$tools = Join-Path $root "tools"
$downloadDir = Join-Path $tools "downloads"
$pythonDir = Join-Path $tools "python310-ltx"
$ltxDir = Join-Path $tools "LTX-Video"
$pythonZip = Join-Path $downloadDir "python-3.10.11-embed-amd64.zip"
$getPip = Join-Path $downloadDir "get-pip.py"
$pythonUrl = "https://www.python.org/ftp/python/3.10.11/python-3.10.11-embed-amd64.zip"
$pipUrl = "https://bootstrap.pypa.io/get-pip.py"

New-Item -ItemType Directory -Force -Path $downloadDir | Out-Null

if (!(Test-Path (Join-Path $pythonDir "python.exe"))) {
  if (!(Test-Path $pythonZip)) {
    Invoke-WebRequest -Uri $pythonUrl -OutFile $pythonZip
  }
  if (Test-Path $pythonDir) {
    Remove-Item -LiteralPath $pythonDir -Recurse -Force
  }
  New-Item -ItemType Directory -Force -Path $pythonDir | Out-Null
  Expand-Archive -LiteralPath $pythonZip -DestinationPath $pythonDir -Force
}

$pth = Join-Path $pythonDir "python310._pth"
if (Test-Path $pth) {
  $lines = Get-Content $pth
  $lines = $lines | ForEach-Object { $_ -replace "#import site", "import site" }
  Set-Content -LiteralPath $pth -Value $lines -Encoding ASCII
}

if (!(Test-Path (Join-Path $pythonDir "Scripts\pip.exe"))) {
  if (!(Test-Path $getPip)) {
    Invoke-WebRequest -Uri $pipUrl -OutFile $getPip
  }
  & (Join-Path $pythonDir "python.exe") $getPip
}

$git = "git"
if (!(Get-Command git -ErrorAction SilentlyContinue)) {
  $gitCandidate = "C:\Program Files\Git\cmd\git.exe"
  if (Test-Path $gitCandidate) {
    $git = $gitCandidate
  }
  else {
    throw "Git is required. Install Git for Windows, then rerun this script."
  }
}

if (!(Test-Path $ltxDir)) {
  & $git clone https://github.com/Lightricks/LTX-Video.git $ltxDir
  if ($LASTEXITCODE -ne 0) {
    throw "Could not clone LTX-Video."
  }
}

$python = Join-Path $pythonDir "python.exe"
& $python -m pip install --upgrade pip setuptools wheel
& $python -m pip install --upgrade torch torchvision --index-url https://download.pytorch.org/whl/cu121

Push-Location $ltxDir
try {
  & $python -m pip install -e ".[inference]"
  if ($LASTEXITCODE -ne 0) {
    & $python -m pip install -e ".[inference-script]"
  }
}
finally {
  Pop-Location
}

& $python -c "import torch; print('torch', torch.__version__); print('cuda_available', torch.cuda.is_available()); print('device', torch.cuda.get_device_name(0) if torch.cuda.is_available() else 'CPU')"

Write-Host ""
Write-Host "LTX-Video setup complete."
Write-Host "Recommended .env:"
Write-Host "AVATAR_ENGINE=ltx"
Write-Host "LTX_COMMAND=powershell -ExecutionPolicy Bypass -File scripts/ltx-video-adapter.ps1 -Image {image} -Out {out} -Prompt {prompt} -Workdir {workdir} -Width {width} -Height {height} -Frames {frames} -Fps {fps} -Seed {seed}"
