# deploy.ps1 staging|production     — sends the recorded release (VERSION + releases\<version>.json) to the server and runs deploy.sh there.
# Production is refused by the server unless staging is running the very same file.
param([Parameter(Mandatory=$true)][ValidateSet('staging','production')][string]$Env)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot; $ver = (Get-Content "$root\VERSION" -Raw).Trim()
$rel = Get-Content "$root\releases\$ver.json" -Raw | ConvertFrom-Json; $file = "$root\dist\worker-demo-$ver.mjs"
if (-not (Test-Path $file)) { throw "no built file: $file" }
$md5 = (Get-FileHash $file -Algorithm MD5).Hash.ToLower(); if ($md5 -ne $rel.md5) { throw "built file md5 $md5 is not the recorded release md5 $($rel.md5)" }
$h = 'root@SERVER_IP'; $o = @('-P','2060','-o','BatchMode=yes')
ssh -n -p SSH_PORT -o BatchMode=yes -o ConnectTimeout=20 $h "install -d -m 700 /root/impyar-up"  # sec: private upload dir (was world-writable /tmp/up)
scp @o $file "$root\deploy\server\deploy.sh" "${h}:/root/impyar-up/"
ssh -n -p SSH_PORT -o BatchMode=yes -o ConnectTimeout=20 $h "tr -d '\r' < /root/impyar-up/deploy.sh > /root/impyar-up/deploy.run.sh && bash /root/impyar-up/deploy.run.sh $Env $ver $md5"
