param(
  [Parameter(Mandatory=$true)][string]$Image,
  [Parameter(Mandatory=$true)][string]$Out,
  [Parameter(Mandatory=$true)][string]$Prompt,
  [Parameter(Mandatory=$true)][string]$Workdir,
  [double]$Seconds = 3,
  [int]$Seed = 171199,
  [int]$Steps = 25,
  [double]$PreserveGb = 7,
  [int]$Crf = 16
)

$ErrorActionPreference = "Stop"
$root = Resolve-Path (Join-Path $PSScriptRoot "..")
$python = Join-Path $root "tools\python310-ltx\python.exe"
if (!(Test-Path $python)) {
  $python = Join-Path $root "tools\python310-embed\python.exe"
}
if (!(Test-Path $python)) {
  throw "No project Python runtime found. Expected tools\python310-ltx\python.exe or tools\python310-embed\python.exe"
}

& $python (Join-Path $PSScriptRoot "framepack-adapter.py") `
  --image $Image `
  --out $Out `
  --prompt $Prompt `
  --workdir $Workdir `
  --seconds $Seconds `
  --seed $Seed `
  --steps $Steps `
  --preserve-gb $PreserveGb `
  --crf $Crf

if ($LASTEXITCODE -ne 0) {
  throw "FramePack adapter failed with exit code $LASTEXITCODE"
}
