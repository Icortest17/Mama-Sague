param(
  [Parameter(Mandatory=$true)][string]$Image,
  [Parameter(Mandatory=$true)][string]$Out,
  [Parameter(Mandatory=$true)][string]$Prompt,
  [Parameter(Mandatory=$true)][string]$Workdir,
  [int]$Width = 512,
  [int]$Height = 896,
  [int]$Frames = 97,
  [int]$Fps = 24,
  [int]$Seed = 171198
)

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$ltxDir = Join-Path $root "tools\LTX-Video"
$python = Join-Path $root "tools\python310-ltx\python.exe"

if (!(Test-Path $python)) {
  throw "LTX Python not found at $python. Run scripts\install-ltx-video.ps1 first."
}
if (!(Test-Path $ltxDir)) {
  throw "LTX-Video not found at $ltxDir. Run scripts\install-ltx-video.ps1 first."
}

New-Item -ItemType Directory -Force -Path $Workdir | Out-Null
$outDir = Join-Path $Workdir "generated"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

$config = $env:LTX_CONFIG
if (!$config) {
  $config = Join-Path $root "config\ltxv-2b-lowvram.yaml"
}
if ($config -and !(Split-Path -IsAbsolute $config)) {
  $config = Join-Path $root $config
}
if (!(Test-Path $config)) {
  $config = Join-Path $ltxDir "configs\ltxv-2b-0.9.8-distilled.yaml"
}
if (!(Test-Path $config)) {
  $config = Join-Path $ltxDir "configs\ltxv-2b-0.9.6-distilled.yaml"
}
if (!(Test-Path $config)) {
  throw "No compact LTX pipeline config found in $ltxDir\configs."
}

Push-Location $ltxDir
try {
  & $python inference.py `
    --prompt $Prompt `
    --conditioning_media_paths $Image `
    --conditioning_start_frames 0 `
    --height $Height `
    --width $Width `
    --num_frames $Frames `
    --frame_rate $Fps `
    --seed $Seed `
    --offload_to_cpu True `
    --pipeline_config $config `
    --output_path $outDir

  if ($LASTEXITCODE -ne 0) {
    throw "LTX-Video failed with exit code $LASTEXITCODE"
  }
}
finally {
  Pop-Location
}

$latest = Get-ChildItem -LiteralPath $outDir -Recurse -Filter *.mp4 |
  Sort-Object LastWriteTime -Descending |
  Select-Object -First 1

if (!$latest) {
  throw "LTX-Video did not produce an MP4 in $outDir"
}

Copy-Item -LiteralPath $latest.FullName -Destination $Out -Force
