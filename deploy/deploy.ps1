# deploy.ps1 dev|staging|demo  — fallback when GitHub Actions is not available: same server script, same guards as the Action.
# Sends the recorded release (VERSION + releases\<version>.json) to a private folder on the server and runs deploy.sh there.
# demo is refused by the server unless staging runs the very same file.
param([Parameter(Mandatory=$true)][ValidateSet('dev','staging','demo')][string]$Env)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot; $ver = (Get-Content "$root\VERSION" -Raw).Trim()
$rel = Get-Content "$root\releases\$ver.json" -Raw | ConvertFrom-Json; $file = "$root\dist\worker-demo-$ver.mjs"
if (-not (Test-Path $file)) { throw "no built file: $file" }
$md5 = (Get-FileHash $file -Algorithm MD5).Hash.ToLower(); if ($md5 -ne $rel.md5) { throw "built file md5 $md5 is not the recorded release md5 $($rel.md5)" }
# server address: not in the repo (public). Local file deploy\server.local.json (gitignored): {"host":"root@<ip>","port":<port>}
$cfgf = "$root\deploy\server.local.json"; if (-not (Test-Path $cfgf)) { throw "missing $cfgf (gitignored): {""host"":""root@<server>"",""port"":<ssh port>}" }
$cfg = Get-Content $cfgf -Raw | ConvertFrom-Json; $h = $cfg.host; $p = [string]$cfg.port
$o = @('-P',$p,'-o','BatchMode=yes'); $U = "/root/impyar-up/laptop-$(Get-Date -Format yyyyMMdd-HHmmss)"
ssh -n -p $p -o BatchMode=yes -o ConnectTimeout=20 $h "install -d -m 700 /root/impyar-up $U"
scp @o $file "$root\deploy\server\deploy.sh" "${h}:$U/"
ssh -n -p $p -o BatchMode=yes -o ConnectTimeout=20 $h "sed --in-place 's/\r$//' $U/deploy.sh && bash $U/deploy.sh $Env $ver $md5 $U/worker-demo-$ver.mjs"
