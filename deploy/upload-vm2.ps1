[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$KeyPath,
    [ValidatePattern('^[a-zA-Z0-9.-]+$')][string]$Address = '20.89.18.85',
    [ValidatePattern('^[a-z_][a-z0-9_-]*$')][string]$Username = 'azureuser',
    [ValidatePattern('^[a-z0-9-]+(?:\.[a-z0-9-]+)+$')][string]$Site = 'ctt5.japaneast.cloudapp.azure.com'
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$repository = Split-Path -Parent $PSScriptRoot
$resolvedKey = (Resolve-Path -LiteralPath $KeyPath).Path
$destination = "${Username}@${Address}"
$sshOptions = @('-o', 'StrictHostKeyChecking=ask', '-o', 'ConnectTimeout=20', '-i', $resolvedKey)
Push-Location $repository
try {
    # Only committed application code is exported. The new VM helper is sent separately.
    git diff --quiet HEAD -- shared sandbox checker worker backend frontend package.json package-lock.json deploy/Dockerfile deploy/compose.prod.yaml deploy/compose.small.yaml deploy/compose.sh deploy/bootstrap-ubuntu.sh deploy/init-env.mjs deploy/smoke.mjs
    if ($LASTEXITCODE -ne 0) { throw 'Tracked files have uncommitted changes. Review/commit before exporting.' }
    $release = (git rev-parse --short=12 HEAD).Trim()
    if ($LASTEXITCODE -ne 0 -or $release -notmatch '^[a-f0-9]{12}$') { throw 'Cannot determine release.' }
    $bundleId = "leetkob-vm2-$release-$([Guid]::NewGuid().ToString('N'))"
    $archive = Join-Path $env:TEMP "$bundleId.tar"
    git archive --format=tar "--output=$archive" HEAD
    if ($LASTEXITCODE -ne 0) { throw 'Source archive failed.' }
    $checksum = (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant()
    $helper = Join-Path $PSScriptRoot 'vm2.sh'
    $helperChecksum = (Get-FileHash -LiteralPath $helper -Algorithm SHA256).Hash.ToLowerInvariant()
    Write-Output "Release: $release; source SHA256: $checksum"
    Write-Output 'On first SSH connection, verify the VM2 host fingerprint using Azure Console/Run Command.'
    & ssh @sshOptions $destination "mkdir -m 700 $bundleId"
    if ($LASTEXITCODE -ne 0) { throw 'SSH failed; source was not installed.' }
    & scp @sshOptions $archive "${destination}:${bundleId}/source.tar"
    if ($LASTEXITCODE -ne 0) { throw 'Source upload failed.' }
    & scp @sshOptions $helper "${destination}:${bundleId}/vm2.sh"
    if ($LASTEXITCODE -ne 0) { throw 'Helper upload failed.' }
    $command = "printf '%s  %s\n' '$helperChecksum' '$bundleId/vm2.sh' | sha256sum -c - && bash '$bundleId/vm2.sh' unpack '$bundleId/source.tar' '$checksum' '$release' '$Site'"
    & ssh @sshOptions $destination $command
    if ($LASTEXITCODE -ne 0) { throw 'Remote unpack failed. Check the output above.' }
    Write-Output "Upload finished. SSH: ssh -i `"$resolvedKey`" $destination"
    Write-Output 'Then run: bash ~/leetkob/deploy/vm2.sh prepare'
} finally { Pop-Location }
