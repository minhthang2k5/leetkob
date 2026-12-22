[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$KeyPath,
    [ValidatePattern('^[a-zA-Z0-9.-]+$')][string]$Address = 'ctt5.japaneast.cloudapp.azure.com',
    [string]$Ref = 'origin/main'
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$repository = Split-Path -Parent $PSScriptRoot
$resolvedKey = (Resolve-Path -LiteralPath $KeyPath).Path
$sshOptions = @('-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=20', '-i', $resolvedKey)
$destination = "azureuser@$Address"
$archive = $null
Push-Location $repository
try {
    git fetch origin --prune --tags
    if ($LASTEXITCODE -ne 0) { throw 'Fetch failed.' }
    $commit = (git rev-parse --verify "${Ref}^{commit}").Trim()
    if ($LASTEXITCODE -ne 0 -or $commit -notmatch '^[a-f0-9]{40}$') { throw "Invalid commit SHA for ref '$Ref'." }
    $names = @(git ls-tree -r --name-only $commit)
    if ($LASTEXITCODE -ne 0) { throw 'Cannot inspect source.' }
    $unsafe = @($names | Where-Object {
        ($_ -match '(^|/)\.env($|\.)' -and $_ -notmatch '\.example$') -or
        $_ -match '(^|/)(marking\.env|ACCESS\.md)$|\.(pem|key|dump)$'
    })
    if ($unsafe.Count -gt 0) { throw 'Refusing archive with private configuration or key files.' }
    $release = $commit.Substring(0, 12)
    $bundle = "leetkob-update-$release-$([Guid]::NewGuid().ToString('N'))"
    $archive = Join-Path $env:TEMP "$bundle.tar"
    git archive --format=tar "--output=$archive" $commit
    if ($LASTEXITCODE -ne 0) { throw 'Archive failed.' }
    $checksum = (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant()
    $helper = Join-Path $PSScriptRoot 'update-vm2.sh'
    $helperChecksum = (Get-FileHash -LiteralPath $helper -Algorithm SHA256).Hash.ToLowerInvariant()
    & ssh @sshOptions $destination "umask 077; mkdir '$bundle'"
    if ($LASTEXITCODE -ne 0) { throw 'SSH staging failed.' }
    & scp @sshOptions $archive "${destination}:$bundle/source.tar"
    if ($LASTEXITCODE -ne 0) { throw 'Archive upload failed.' }
    & scp @sshOptions $helper "${destination}:$bundle/update-vm2.sh"
    if ($LASTEXITCODE -ne 0) { throw 'Helper upload failed.' }
    & ssh @sshOptions $destination "printf '%s  %s\n' '$helperChecksum' '$bundle/update-vm2.sh' | sha256sum -c - && printf '%s\n' '$commit' > '$bundle/commit' && printf '%s\n' '$checksum' > '$bundle/checksum'"
    if ($LASTEXITCODE -ne 0) { throw 'Helper verification failed.' }
    Write-Output "UPLOADED ($Ref): $commit; application and database unchanged."
    Write-Output "On VM: bash ~/$bundle/update-vm2.sh prepare"
} finally {
    if ($archive -and (Test-Path -LiteralPath $archive)) { Remove-Item -LiteralPath $archive }
    Pop-Location
}
