# deploy\setup-github.ps1 — ONE TIME, run by the owner (Claude never sees the values). From the impyar-backend folder:
#   powershell -ExecutionPolicy Bypass -File deploy\setup-github.ps1
# 1. puts the deploy key's PUBLIC half (deploy\keys\impyar-deploy.pub) into root's authorized_keys on the server (uses your own
#    ssh access once; asks for the server address and SSH port, which are written nowhere)
# 2. deploy\keys\known_hosts from ssh-keyscan, checked by logging in with the new key
# 3. GitHub: environments dev / staging / demo / production in impyar-backend, impyar-frontend, impyar-tablet, each limited to
#    the branch of the same name; secrets SSH_KEY, SSH_HOST, SSH_PORT, KNOWN_HOSTS in each; variable URL_HOST in each;
#    ENABLED is NOT set (demo / production stay closed until you open them). Environment 'android' (tablet, branch main) is
#    created empty: its 4 signing secrets are set later with the commands in docs\DEPLOY.md.
# Safe to run again (it overwrites the same secrets; the key is added to the server only once).
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$key = Join-Path $root 'deploy\keys\impyar-deploy'; $pub = "$key.pub"; $kh = Join-Path $root 'deploy\keys\known_hosts'
if (-not (Test-Path $key) -or -not (Test-Path $pub)) { throw "missing $key (make it: ssh-keygen -t ed25519 -N '""' -f $key)" }
$o = 'alirezaworktime-art'; $repos = 'impyar-backend', 'impyar-frontend', 'impyar-tablet'
$url = [ordered]@{ dev = 'dev.impyar.ir'; staging = 'staging.impyar.ir'; demo = 'demo.impyar.ir'; production = 'impyar.ir' }
gh auth status 2>$null | Out-Null; if ($LASTEXITCODE -ne 0) { throw 'gh is not logged in: run gh auth login first' }

$cfgf = Join-Path $root 'deploy\server.local.json'   # gitignored: {"host":"root@<server>","port":<ssh port>}
if (Test-Path $cfgf) { $c = Get-Content $cfgf -Raw | ConvertFrom-Json; $h = $c.host -replace '^root@', ''; $p = [string]$c.port }
else { $h = Read-Host 'server address (IP or name, without root@)'; $p = Read-Host 'SSH port' }
if (-not $h -or $p -notmatch '^\d{2,5}$') { throw 'address or port missing' }

# known_hosts first (no yes/no question later; LF only: the Linux runner reads it)
if (-not (Test-Path $kh) -or -not (Get-Content $kh -Raw)) {
  $scan = (ssh-keyscan -T 20 -p $p $h 2>$null) -join "`n"; [IO.File]::WriteAllText($kh, "$scan`n")
  if (-not (Get-Content $kh -Raw)) { throw 'ssh-keyscan returned nothing: is the server reachable?' } }
$so = @('-p', $p, '-o', 'StrictHostKeyChecking=yes', '-o', "UserKnownHostsFile=$kh", '-o', 'ConnectTimeout=20')
$dk = @('-o', "IdentityFile=$key", '-o', 'IdentitiesOnly=yes', '-o', 'BatchMode=yes')

# 1. public key on the server (once; skipped when the deploy key already logs in)
ssh @so @dk "root@$h" 'true' 2>$null
if ($LASTEXITCODE -eq 0) { Write-Host 'the deploy key is already on the server' } else {
  $line = (Get-Content $pub -Raw).Trim()
  if ($line -notmatch '^ssh-ed25519 [A-Za-z0-9+/=]+ [A-Za-z0-9._-]+$') { throw "unexpected content in $pub" }
  # the key line is passed as text (no stdin: PowerShell would add a CR); it has no quotes, checked above
  $add = "umask 077; mkdir -p ~/.ssh; touch ~/.ssh/authorized_keys; grep -qxF '$line' ~/.ssh/authorized_keys || echo '$line' >> ~/.ssh/authorized_keys; echo key-ok"
  Write-Host 'adding the deploy key to the server with your own ssh key...'
  ssh @so -o BatchMode=yes "root@$h" $add
  if ($LASTEXITCODE -ne 0) {
    Write-Host 'your ssh key did not log in. The server now asks for the root PASSWORD: type it here (it is not shown).'
    ssh @so -o NumberOfPasswordPrompts=3 "root@$h" $add
    if ($LASTEXITCODE -ne 0) { throw 'could not add the key on the server (nothing was put into GitHub)' } } }

# 2. a login with the NEW key only
ssh -p $p -o "IdentityFile=$key" -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes -o "UserKnownHostsFile=$kh" "root@$h" 'echo login-with-deploy-key-ok'
if ($LASTEXITCODE -ne 0) { throw 'login with the deploy key failed: nothing was put into GitHub' }

# 3. GitHub environments, secrets, variables
foreach ($r in $repos) {
  foreach ($e in $url.Keys) {
    Write-Host "$r / $e"
    '{"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}' | gh api -X PUT "repos/$o/$r/environments/$e" --input - | Out-Null
    $have = gh api "repos/$o/$r/environments/$e/deployment-branch-policies" --jq '.branch_policies[].name' 2>$null
    if ($have -notcontains $e) { gh api -X POST "repos/$o/$r/environments/$e/deployment-branch-policies" -f name=$e -f type=branch | Out-Null }
    # files go in through cmd < (exact bytes; a PowerShell 5.1 pipe would add a CR and break the key)
    cmd /c "gh secret set SSH_KEY -R $o/$r --env $e < `"$key`""; if ($LASTEXITCODE -ne 0) { throw "SSH_KEY $r $e" }
    cmd /c "gh secret set KNOWN_HOSTS -R $o/$r --env $e < `"$kh`""; if ($LASTEXITCODE -ne 0) { throw "KNOWN_HOSTS $r $e" }
    gh secret set SSH_HOST -R "$o/$r" --env $e --body $h; gh secret set SSH_PORT -R "$o/$r" --env $e --body $p
    gh variable set URL_HOST -R "$o/$r" --env $e --body $url[$e]
  }
}
'{"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}' | gh api -X PUT "repos/$o/impyar-tablet/environments/android" --input - | Out-Null
$have = gh api "repos/$o/impyar-tablet/environments/android/deployment-branch-policies" --jq '.branch_policies[].name' 2>$null
if ($have -notcontains 'main') { gh api -X POST "repos/$o/impyar-tablet/environments/android/deployment-branch-policies" -f name=main -f type=branch | Out-Null }
Write-Host ''
Write-Host 'DONE: key on the server, environments + secrets + URL_HOST in all three repos. demo/production stay closed (no ENABLED).'
