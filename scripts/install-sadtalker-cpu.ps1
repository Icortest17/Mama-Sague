param(
  [string]$InstallDir = "tools\SadTalker",
  [string]$PythonExe = ""
)

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$target = Join-Path $root $InstallDir
$tools = Join-Path $root "tools"

New-Item -ItemType Directory -Force -Path $tools | Out-Null

if (!(Get-Command git -ErrorAction SilentlyContinue)) {
  throw "Git is required. Install Git for Windows, then rerun this script."
}

if (!(Test-Path $target)) {
  git clone https://github.com/OpenTalker/SadTalker.git $target
  if ($LASTEXITCODE -ne 0) {
    throw "Could not clone SadTalker. Check network access and rerun this script."
  }
}

Push-Location $target
try {
  if (!$PythonExe) {
    $localPython = Join-Path $root "tools\python310-embed\python.exe"
    $tmpPython = "C:\tmp\mama-sage-python310\python.exe"
    if (Test-Path $localPython) {
      $PythonExe = $localPython
    }
    elseif (Test-Path $tmpPython) {
      $PythonExe = $tmpPython
    }
    elseif (Get-Command py -ErrorAction SilentlyContinue) {
      & py -3.10 --version | Out-Null
      if ($LASTEXITCODE -eq 0) {
        $PythonExe = "py -3.10"
      }
    }
  }

  if (!$PythonExe) {
    throw "SadTalker needs Python 3.10 or 3.9. Run scripts\install-python310-embed.ps1 first, then rerun this script."
  }

  $embeddedMode = $PythonExe -like "*python310-embed*"

  if ($embeddedMode) {
    $python = $PythonExe
  }
  elseif (!(Test-Path ".venv")) {
    if ($PythonExe -eq "py -3.10") {
      py -3.10 -m venv .venv
    }
    else {
      & $PythonExe -m venv .venv
    }
    if ($LASTEXITCODE -ne 0) {
      throw "Could not create Python virtual environment."
    }
  }

  if (!$embeddedMode) {
    $python = Join-Path $target ".venv\Scripts\python.exe"
  }
  & $python -m pip install --upgrade pip setuptools wheel
  if ($LASTEXITCODE -ne 0) {
    throw "Could not upgrade pip/setuptools/wheel."
  }

  if (Test-Path "requirements.txt") {
    & $python -m pip install -r requirements.txt
    if ($LASTEXITCODE -ne 0) {
      throw "Could not install SadTalker requirements."
    }
  }

  & (Join-Path $root "scripts\download-sadtalker-models.ps1")

  if (Test-Path "scripts\download_models.bat") {
    & "scripts\download_models.bat"
  }
  elseif (Test-Path "scripts\download_models.sh") {
    Write-Host "Model downloader is a shell script in this SadTalker version. Download checkpoints following the SadTalker README."
  }
  else {
    Write-Host "No SadTalker model downloader script found. Download checkpoints following the SadTalker README."
  }
}
finally {
  Pop-Location
}

Write-Host ""
Write-Host "SadTalker CPU setup attempted."
Write-Host "Set this in .env:"
Write-Host "AVATAR_ENGINE=sadtalker"
Write-Host "AVATAR_COMMAND=powershell -ExecutionPolicy Bypass -File scripts/sadtalker-adapter.ps1 -Image {image} -Audio {audio} -Out {out} -Workdir {workdir}"
