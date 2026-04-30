$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$sadTalkerDir = Join-Path $root "tools\SadTalker"

if (!(Test-Path $sadTalkerDir)) {
  throw "SadTalker is not installed at $sadTalkerDir."
}

$downloads = @(
  @{ Url = "https://github.com/OpenTalker/SadTalker/releases/download/v0.0.2-rc/mapping_00109-model.pth.tar"; Path = "checkpoints\mapping_00109-model.pth.tar" },
  @{ Url = "https://github.com/OpenTalker/SadTalker/releases/download/v0.0.2-rc/mapping_00229-model.pth.tar"; Path = "checkpoints\mapping_00229-model.pth.tar" },
  @{ Url = "https://github.com/OpenTalker/SadTalker/releases/download/v0.0.2-rc/SadTalker_V0.0.2_256.safetensors"; Path = "checkpoints\SadTalker_V0.0.2_256.safetensors" },
  @{ Url = "https://github.com/OpenTalker/SadTalker/releases/download/v0.0.2-rc/SadTalker_V0.0.2_512.safetensors"; Path = "checkpoints\SadTalker_V0.0.2_512.safetensors" },
  @{ Url = "https://github.com/xinntao/facexlib/releases/download/v0.1.0/alignment_WFLW_4HG.pth"; Path = "gfpgan\weights\alignment_WFLW_4HG.pth" },
  @{ Url = "https://github.com/xinntao/facexlib/releases/download/v0.1.0/detection_Resnet50_Final.pth"; Path = "gfpgan\weights\detection_Resnet50_Final.pth" },
  @{ Url = "https://github.com/TencentARC/GFPGAN/releases/download/v1.3.0/GFPGANv1.4.pth"; Path = "gfpgan\weights\GFPGANv1.4.pth" },
  @{ Url = "https://github.com/xinntao/facexlib/releases/download/v0.2.2/parsing_parsenet.pth"; Path = "gfpgan\weights\parsing_parsenet.pth" }
)

foreach ($item in $downloads) {
  $out = Join-Path $sadTalkerDir $item.Path
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $out) | Out-Null
  $needsDownload = !(Test-Path $out)
  if (!$needsDownload) {
    $existing = Get-Item -LiteralPath $out
    $needsDownload = $existing.Length -eq 0
  }
  if ($needsDownload) {
    if (Test-Path $out) {
      Remove-Item -LiteralPath $out -Force
    }
    Write-Host "Downloading $($item.Path)"
    Invoke-WebRequest -Uri $item.Url -OutFile $out
  }
}

Write-Host "SadTalker model files are ready."
