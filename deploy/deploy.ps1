# deploy.ps1 dev|staging|demo  — fallback when GitHub Actions is not available: same server script, same guards as the Action.
# Sends the recorded release (VERSION + releases\<version>.json) to a private folder on the server and runs deploy.sh there.
# demo is refused by the server unless staging runs the very same file.
param([Parameter(Mandatory=$true)][ValidateSet('dev','staging','demo')][string]$Env)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot; $ver = (Get-Content "$root\VERSION" -Raw).Trim()
$rel = Get-Content "$root\releases\$ver.json" -Raw | ConvertFrom-Json; $file = "$root\dist\worker-demo-$ver.mjs"
if (-not (Test-Path $file)) { throw "no built file: $file" }
$md5 = (Get-FileHash $file -Algorithm MD5).Hash.ToLower(); if ($md5 -ne $rel.md5) { throw "built file md5 $md5 is not the recorded release md5 $($rel.md5)" }
$h = 'root@SERVER_IP'; $o = @('-P','2060','-o','BatchMode=yes'); $U = "/root/impyar-up/laptop-$(Get-Date -Format yyyyMMdd-HHmmss)"
ssh -n -p SSH_PORT -o BatchMode=yes -o ConnectTimeout=20 $h "install -d -m 700 /root/impyar-up $U"
scp @o $file "$root\deploy\server\deploy.sh" "${h}:$U/"
ssh -n -p SSH_PORT -o BatchMode=yes -o ConnectTimeout=20 $h "sed --in-place 's/\r$//' $U/deploy.sh && bash $U/deploy.sh $Env $ver $md5 $U/worker-demo-$ver.mjs"
