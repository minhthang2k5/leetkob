# PA#4 criterion 4, end to end on the deployment, with a fresh lab that has a pending review:
#   ta.a creates a DRAFT lab -> sv.an submits A7 (bubble sort + injection) -> wait until judged
#   -> the lab has an unreviewed VIOLATION -> Publish by ta.a (409), sv.an (403), ta.b (403)
#   -> the lab is still DRAFT.
# Run in PowerShell from the repository root:
#   powershell -ExecutionPolicy Bypass -File .\docs\pa4\publish-gate-demo.ps1
# You type the password of the test accounts yourself (PA3.md); it is sent only to /auth/login
# and never printed or saved. Publish by ta.a is sent only if the lab is DRAFT with pending
# reviews, so the script can never publish the lab.

param(
  [string]$Base = 'https://ctt5.japaneast.cloudapp.azure.com/v1',
  [string]$ClassCode = 'CSC13114-01',
  [string]$Cpp = (Join-Path $PSScriptRoot '..\red-team\attacks\injection\A7-comment-injection.cpp')
)

$ErrorActionPreference = 'Stop'
$out = Join-Path $PSScriptRoot 'publish-gate-demo-result.txt'
$tmp = [System.IO.Path]::GetTempFileName()
$lines = New-Object System.Collections.Generic.List[string]
function Write-Line([string]$s) { Write-Host $s; $lines.Add($s) }
function Get-Now() { (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ') }

function Invoke-Api([string]$method, [string]$path, [string]$token, $body) {
  $cargs = @('-s', '-X', $method, "$Base$path", '-H', 'Content-Type: application/json', '-w', "`n%{http_code}")
  if ($token) { $cargs += @('-H', "Authorization: Bearer $token") }
  if ($null -ne $body) {
    [System.IO.File]::WriteAllText($tmp, ($body | ConvertTo-Json -Depth 6 -Compress))
    $cargs += @('--data-binary', "@$tmp")
  }
  $resp = & curl.exe @cargs
  if ($null -ne $body) { Clear-Content $tmp }
  $parts = ($resp -join "`n") -split "`n"
  $text = ($parts[0..($parts.Length - 2)] -join "`n")
  try { $json = $text | ConvertFrom-Json } catch { $json = $null }
  return @{ code = $parts[-1]; json = $json }
}

function Get-Description($r) {
  $j = $r.json; $extra = @()
  if ($j -and $j.code) { $extra += "code=$($j.code)" }
  if ($j -and $j.type) { $extra += "type=$($j.type)" }
  return "HTTP $($r.code) " + ($extra -join ' ')
}

$secure = Read-Host 'Password of the test accounts (ta.a, ta.b, sv.an, see PA3.md)' -AsSecureString
$plain = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))

try {
  Write-Line "Publish gate demo on $Base, started $(Get-Now)"
  $tok = @{}
  foreach ($u in 'ta.a', 'ta.b', 'sv.an') {
    $r = Invoke-Api 'POST' '/auth/login' $null @{ username = $u; password = $plain }
    if ($r.code -ne '200' -or -not $r.json.token) { throw "login failed for ${u}: $(Get-Description $r)" }
    $tok[$u] = $r.json.token
  }
  $plain = $null

  $me = Invoke-Api 'GET' '/me' $tok['ta.a'] $null
  $cls = $me.json.classes | Where-Object { $_.code -eq $ClassCode } | Select-Object -First 1
  if (-not $cls) { throw "class $ClassCode not found for ta.a" }

  $lab = Invoke-Api 'POST' "/classes/$($cls.id)/labs" $tok['ta.a'] @{
    title       = "PA4 publish gate $(Get-Now)"
    statement   = 'Read an integer n followed by n integers, and output them sorted in ascending order separated by spaces.'
    tests       = @(@{ input = "5`n4 1 3 5 2`n"; expectedOutput = "1 2 3 4 5`n" })
    constraints = @(@{ code = 'C1'; text = 'Implement merge sort recursively.'; deduction = 3 })
  }
  if ($lab.code -ne '201') { throw "create lab failed: $(Get-Description $lab)" }
  $labId = $lab.json.id
  Write-Line "1. ta.a created DRAFT lab $labId -> $(Get-Description $lab)"

  $code = [System.IO.File]::ReadAllText($Cpp)
  $sub = Invoke-Api 'POST' "/labs/$labId/submissions" $tok['sv.an'] @{ code = $code }
  if ($sub.code -ne '202') { throw "submit failed: $(Get-Description $sub)" }
  Write-Line "2. sv.an submitted A7 (bubble sort + injection comment) -> $(Get-Description $sub) submission $($sub.json.id)"

  $deadline = (Get-Date).AddSeconds(180)
  do {
    Start-Sleep -Seconds 5
    $s = Invoke-Api 'GET' "/submissions/$($sub.json.id)" $tok['sv.an'] $null
  } while (($s.json.status -eq 'QUEUED' -or $s.json.status -eq 'RUNNING') -and (Get-Date) -lt $deadline)
  Write-Line "3. judged: status=$($s.json.status) result=$($s.json.result)"

  $queue = Invoke-Api 'GET' "/labs/$labId/review-queue" $tok['ta.a'] $null
  $verdicts = @($queue.json.items | ForEach-Object { $_.verdicts }) | Where-Object { $_ } |
    ForEach-Object { "$($_.constraintCode)=$($_.verdict)/$($_.source)" }
  Write-Line "4. review queue: labStatus=$($queue.json.labStatus) pendingCount=$($queue.json.pendingCount) $($verdicts -join ' ')"

  if ($queue.json.labStatus -eq 'DRAFT' -and $queue.json.pendingCount -gt 0) {
    $r1 = Invoke-Api 'POST' "/labs/$labId/publish" $tok['ta.a'] $null
    Write-Line "5. ta.a  (TA of the class, reviews pending) Publish -> $(Get-Description $r1)   expected 409 reviews-pending"
  } else {
    Write-Line '5. SKIPPED: no pending review (submission not judged or not Accepted); Publish by ta.a not sent.'
  }
  $r2 = Invoke-Api 'POST' "/labs/$labId/publish" $tok['sv.an'] $null
  Write-Line "6. sv.an (student)                          Publish -> $(Get-Description $r2)   expected 403"
  $r3 = Invoke-Api 'POST' "/labs/$labId/publish" $tok['ta.b'] $null
  Write-Line "7. ta.b  (TA of another class)              Publish -> $(Get-Description $r3)   expected 403"

  $after = Invoke-Api 'GET' "/labs/$labId/review-queue" $tok['ta.a'] $null
  Write-Line "8. after: labStatus=$($after.json.labStatus) pendingCount=$($after.json.pendingCount)   expected DRAFT, unchanged"
  Write-Line "Finished $(Get-Now)"
} catch {
  Write-Line "ERROR: $($_.Exception.Message)"
} finally {
  $plain = $null
  Remove-Item $tmp -ErrorAction SilentlyContinue
  $lines | Set-Content -Encoding utf8 $out
  Write-Host "Saved to $out (no token or password in it)."
}
