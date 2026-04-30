param(
  [Parameter(Mandatory=$true)][string]$Image,
  [Parameter(Mandatory=$true)][string]$Audio,
  [Parameter(Mandatory=$true)][string]$Out,
  [Parameter(Mandatory=$true)][string]$Workdir,
  [string]$Text = ""
)

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$sadTalkerDir = Join-Path $root "tools\SadTalker"

if (!(Test-Path $sadTalkerDir)) {
  throw "SadTalker is not installed at $sadTalkerDir. Run scripts\install-sadtalker-cpu.ps1 first."
}

New-Item -ItemType Directory -Force -Path $Workdir | Out-Null

$embedPython = Join-Path $root "tools\python310-embed\python.exe"
$venvPython = Join-Path $sadTalkerDir ".venv\Scripts\python.exe"
if (Test-Path $embedPython) {
  $python = $embedPython
}
elseif (Test-Path $venvPython) {
  $python = $venvPython
}
else {
  $python = "python"
}
$inference = Join-Path $sadTalkerDir "inference.py"

$segmentText = ""
if ($Text -and (Test-Path $Text)) {
  $segmentText = (Get-Content -LiteralPath $Text -Raw).ToLowerInvariant()
}

$poseStyle = 18
$expressionScale = 1.05
$yaw = @("-2", "0", "2")
$pitch = @("0", "1", "0")
$roll = @("-1", "0", "1")
$forceCpu = $env:SADTALKER_FORCE_CPU -match "^(1|true|yes|on)$"

if ($segmentText -match "doctor|medic|medicine|medicamento|warning|cuidado|consulta|diabetes|pressure|presion|blood|sangre") {
  $poseStyle = 12
  $expressionScale = 0.95
  $yaw = @("-1", "0", "1")
  $pitch = @("0", "0", "0")
  $roll = @("0", "0", "0")
}
elseif ($segmentText -match "mija|honey|baby|abuela|grandmother|love|corazon|heart") {
  $poseStyle = 30
  $expressionScale = 1.12
  $yaw = @("-3", "0", "3")
  $pitch = @("1", "0", "1")
  $roll = @("-1", "0", "1")
}
elseif ($segmentText -match "no te lo van a decir|listen|escucha|never|ahora mismo|right now|important|importante") {
  $poseStyle = 42
  $expressionScale = 1.18
  $yaw = @("-4", "0", "4")
  $pitch = @("0", "-1", "1")
  $roll = @("-2", "0", "2")
}

Push-Location $sadTalkerDir
try {
  $previousPythonPath = $env:PYTHONPATH
  if ($previousPythonPath) {
    $env:PYTHONPATH = "$sadTalkerDir;$previousPythonPath"
  }
  else {
    $env:PYTHONPATH = $sadTalkerDir
  }

  $sadTalkerArgs = @(
    $inference,
    "--driven_audio", $Audio,
    "--source_image", $Image,
    "--result_dir", $Workdir,
    "--still",
    "--preprocess", "full",
    "--enhancer", "gfpgan",
    "--size", "512",
    "--batch_size", "1",
    "--pose_style", "$poseStyle",
    "--expression_scale", "$expressionScale",
    "--input_yaw"
  ) + $yaw + @(
    "--input_pitch"
  ) + $pitch + @(
    "--input_roll"
  ) + $roll

  if ($forceCpu) {
    $sadTalkerArgs += "--cpu"
  }

  & $python @sadTalkerArgs

  if ($LASTEXITCODE -ne 0) {
    throw "SadTalker failed with exit code $LASTEXITCODE"
  }
}
finally {
  $env:PYTHONPATH = $previousPythonPath
  Pop-Location
}

$latest = Get-ChildItem -LiteralPath $Workdir -Recurse -Filter *.mp4 |
  Sort-Object LastWriteTime -Descending |
  Select-Object -First 1

if (!$latest) {
  throw "SadTalker did not produce an MP4 in $Workdir"
}

Copy-Item -LiteralPath $latest.FullName -Destination $Out -Force
