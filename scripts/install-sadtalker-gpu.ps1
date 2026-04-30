$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$sadTalkerDir = Join-Path $root "tools\SadTalker"
$python = Join-Path $root "tools\python310-embed\python.exe"

& (Join-Path $root "scripts\install-python310-embed.ps1")

if (!(Get-Command git -ErrorAction SilentlyContinue)) {
  throw "Git is required. Install Git for Windows, then rerun this script."
}

if (!(Test-Path $sadTalkerDir)) {
  git clone https://github.com/OpenTalker/SadTalker.git $sadTalkerDir
  if ($LASTEXITCODE -ne 0) {
    throw "Could not clone SadTalker."
  }
}

$pth = Join-Path $root "tools\python310-embed\python310._pth"
if (Test-Path $pth) {
  $lines = Get-Content $pth
  $lines = $lines | ForEach-Object { $_ -replace "#import site", "import site" }
  if ($lines -notcontains "..\SadTalker") {
    $lines = @("..\SadTalker") + $lines
  }
  Set-Content -LiteralPath $pth -Value $lines -Encoding ASCII
}

Push-Location $sadTalkerDir
try {
  & $python -m pip install --upgrade pip setuptools wheel

  if (Test-Path "requirements.txt") {
    & $python -m pip install -r requirements.txt
  }

  & $python -m pip install --force-reinstall torch==2.0.1 torchvision==0.15.2 torchaudio==2.0.2 --index-url https://download.pytorch.org/whl/cu118
  & $python -m pip install --force-reinstall numpy==1.23.4
}
finally {
  Pop-Location
}

& (Join-Path $root "scripts\download-sadtalker-models.ps1")

& $python -c "import torch, torchvision, numpy; print('torch', torch.__version__); print('torchvision', torchvision.__version__); print('numpy', numpy.__version__); print('cuda_available', torch.cuda.is_available()); print('device', torch.cuda.get_device_name(0) if torch.cuda.is_available() else 'CPU')"

Write-Host ""
Write-Host "GPU setup complete. If cuda_available is True, run:"
Write-Host "npm run video -- `".\guiones\guion-01.txt`""
