param([string]$OutputDirectory = (Join-Path $env:TEMP 'leetkob-release'))
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$repository = Split-Path -Parent $PSScriptRoot
Push-Location $repository
try {
    $pending = @(git status --porcelain --untracked-files=all -- deploy worker/src sandbox/src checker/src shared/src backend/src frontend/src)
    if ($LASTEXITCODE -ne 0 -or $pending.Count -gt 0) { throw 'Commit/review deployment and application files before exporting a release.' }
    $architecture = (docker info --format '{{.Architecture}}').Trim()
    if ($LASTEXITCODE -ne 0 -or $architecture -notin @('x86_64', 'amd64')) { throw 'This release targets a Linux amd64 Docker Engine.' }
    $release = (git rev-parse --short=12 HEAD).Trim()
    if ($LASTEXITCODE -ne 0 -or $release -notmatch '^[a-f0-9]{12}$') { throw 'Cannot determine release commit.' }
    $environmentPath = Join-Path $PSScriptRoot '.env'
    if (-not (Test-Path -LiteralPath $environmentPath)) { throw 'Create local deploy/.env with init-env.mjs first (local credentials are NOT uploaded).' }
    $environmentText = [IO.File]::ReadAllText($environmentPath)
    $environmentText = [regex]::Replace($environmentText, '(?m)^RELEASE_TAG=.*$', "RELEASE_TAG=$release")
    [IO.File]::WriteAllText($environmentPath, $environmentText, [Text.UTF8Encoding]::new($false))
    docker compose --env-file deploy/.env -f deploy/compose.prod.yaml --profile tools build
    if ($LASTEXITCODE -ne 0) { throw 'Application image build failed.' }
    docker build -t leetkob-sandbox:pa3 sandbox
    if ($LASTEXITCODE -ne 0) { throw 'Sandbox build failed.' }
    foreach ($baseImage in @('postgres:16-alpine', 'node:20-bookworm-slim')) {
        docker pull $baseImage
        if ($LASTEXITCODE -ne 0) { throw "Cannot pull $baseImage" }
    }
    $null = New-Item -ItemType Directory -Path $OutputDirectory -Force
    $imageTar = Join-Path $OutputDirectory "leetkob-images-$release.tar"
    $imageGzip = "$imageTar.gz"
    $sourceTar = Join-Path $OutputDirectory "leetkob-source-$release.tar"
    foreach ($targetPath in @($imageTar, $imageGzip, $sourceTar)) {
        if (Test-Path -LiteralPath $targetPath) { throw 'Release output already exists. Choose a new output directory.' }
    }
    docker image save --output $imageTar "leetkob-backend:$release" "leetkob-worker:$release" "leetkob-web:$release" "leetkob-tools:$release" leetkob-sandbox:pa3 postgres:16-alpine node:20-bookworm-slim
    if ($LASTEXITCODE -ne 0) { throw 'Docker image export failed.' }
    $inputImage = [IO.File]::OpenRead($imageTar)
    $outputImage = [IO.File]::Open($imageGzip, [IO.FileMode]::CreateNew)
    $compressor = [IO.Compression.GZipStream]::new($outputImage, [IO.Compression.CompressionLevel]::Fastest)
    try { $inputImage.CopyTo($compressor) }
    finally { $compressor.Dispose(); $outputImage.Dispose(); $inputImage.Dispose() }
    # One known intermediate file, never a recursive cleanup of the output directory.
    Remove-Item -LiteralPath $imageTar
    git archive --format=tar --output=$sourceTar HEAD
    if ($LASTEXITCODE -ne 0) { throw 'Source archive export failed.' }
    Write-Output "Release: $release"
    Write-Output "Images: $imageGzip"
    Write-Output "Source: $sourceTar"
    Get-FileHash -LiteralPath $imageGzip, $sourceTar -Algorithm SHA256 | ForEach-Object { Write-Output "SHA256 $($_.Hash) $($_.Path)" }
} finally { Pop-Location }
