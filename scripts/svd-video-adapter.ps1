param(
  [Parameter(Mandatory=$true)][string]$Image,
  [Parameter(Mandatory=$true)][string]$Out,
  [string]$Prompt = "",
  [Parameter(Mandatory=$true)][string]$Workdir,
  [int]$Width = 576,
  [int]$Height = 1024,
  [int]$Frames = 25,
  [int]$Fps = 7,
  [int]$Seed = 171198
)

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$python = Join-Path $root "tools\python310-ltx\python.exe"
$adapter = Join-Path $root "scripts\svd-video-adapter.py"

if (!(Test-Path $python)) {
  throw "Python environment not found at $python. Run scripts\install-ltx-video.ps1 first."
}

New-Item -ItemType Directory -Force -Path $Workdir | Out-Null

& $python $adapter `
  --image $Image `
  --out $Out `
  --width $Width `
  --height $Height `
  --frames $Frames `
  --fps $Fps `
  --seed $Seed

if ($LASTEXITCODE -ne 0) {
  throw "Stable Video Diffusion failed with exit code $LASTEXITCODE"
}
