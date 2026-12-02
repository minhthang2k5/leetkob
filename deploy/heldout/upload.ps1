param(
    [Parameter(Mandatory = $true)][string]$KeyPath,
    [string]$VmHost = 'ctt5.japaneast.cloudapp.azure.com',
    [string]$VmUser = 'azureuser'
)
$ErrorActionPreference = 'Stop'
$repoPath = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$resolvedKey = (Resolve-Path -LiteralPath $KeyPath).Path
if ($VmHost -notmatch '^[a-zA-Z0-9.-]+$' -or $VmUser -notmatch '^[a-z_][a-z0-9_-]*$') { throw 'Invalid VM destination' }
Push-Location $repoPath
$archivePath = Join-Path ([IO.Path]::GetTempPath()) ('leetkob-heldout-' + [guid]::NewGuid().ToString('N') + '.tar')
try {
    git diff --quiet
    if ($LASTEXITCODE -ne 0) { throw 'Commit tracked changes before exporting.' }
    git diff --cached --quiet
    if ($LASTEXITCODE -ne 0) { throw 'Commit staged changes before exporting.' }
    $revision = (git rev-parse --short=12 HEAD).Trim()
    if ($LASTEXITCODE -ne 0 -or $revision -notmatch '^[a-f0-9]{12}$') { throw 'Cannot identify committed source' }
    git archive --format=tar --output=$archivePath HEAD .gitignore .dockerignore .gitattributes package.json package-lock.json shared checker sandbox/package.json backend/package.json worker/package.json deploy/heldout eval/leetkob-eval eval/own-cases
    if ($LASTEXITCODE -ne 0) { throw 'Source export failed' }
    $destination = "${VmUser}@${VmHost}"
    $remote = "leetkob-marking/source-$revision"
    & ssh -o StrictHostKeyChecking=yes -i $resolvedKey $destination "umask 077; mkdir -p ~/$remote"
    if ($LASTEXITCODE -ne 0) { throw 'SSH failed; existing known_hosts entry required' }
    & scp -o StrictHostKeyChecking=yes -i $resolvedKey $archivePath "${destination}:~/$remote/source.tar"
    if ($LASTEXITCODE -ne 0) { throw 'Source upload failed' }
    & ssh -o StrictHostKeyChecking=yes -i $resolvedKey $destination "set -e; umask 022; tar -xf ~/$remote/source.tar -C ~/$remote; rm -f ~/$remote/source.tar; printf %s $revision > ~/$remote/SOURCE_SHA"
    if ($LASTEXITCODE -ne 0) { throw 'Remote extraction failed' }
    Write-Output "Uploaded committed source $revision; application/DB were not changed."
    Write-Output "On VM: bash ~/$remote/deploy/heldout/vm-check.sh prepare"
} finally {
    if (Test-Path -LiteralPath $archivePath) { Remove-Item -LiteralPath $archivePath }
    Pop-Location
}
