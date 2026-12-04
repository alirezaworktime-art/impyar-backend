# deploy.ps1 dev|staging|demo  — fallback when GitHub Actions is not available: same server scripts, same guards as the Action.
# Sends the recorded release (VERSION + releases\<version>.json) to a private folder on the server and runs deploy.sh there,
# detached (a dropped link never leaves a half-done deploy), then waits for its result. demo is refused by the server unless
# staging runs the very same file and the demo instance is marked as demo.
param([Parameter(Mandatory=$true)][ValidateSet('dev','staging','demo')][string]$Env)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot; $ver = (Get-Content "$root\VERSION" -Raw).Trim()
$rel = Get-Content "$root\releases\$ver.json" -Raw | ConvertFrom-Json; $file = "$root\dist\worker-demo-$ver.mjs"
if (-not (Test-Path $file)) { throw "no built file: $file (npm run release writes it)" }
$md5 = (Get-FileHash $file -Algorithm MD5).Hash.ToLower(); if ($md5 -ne $rel.md5) { throw "built file md5 $md5 is not the recorded release md5 $($rel.md5)" }
# server address: not in the repo (public). Local file deploy\server.local.json (gitignored): {"host":"root@<server>","port":<port>}
$cfgf = "$root\deploy\server.local.json"; if (-not (Test-Path $cfgf)) { throw "missing $cfgf (gitignored): {""host"":""root@<server>"",""port"":<ssh port>}" }
$cfg = Get-Content $cfgf -Raw | ConvertFrom-Json; $h = $cfg.host; $p = [string]$cfg.port
$o = @('-P',$p,'-o','BatchMode=yes'); $U = "/root/impyar-up/laptop-$(Get-Date -Format yyyyMMdd-HHmmss)"; $w = "worker-$ver-$md5.mjs"
function Invoke-Srv([string]$c) { ssh -n -p $p -o BatchMode=yes -o ConnectTimeout=20 $h $c }
Invoke-Srv "install -d -m 700 /root/impyar-up $U"
Copy-Item $file "$env:TEMP\$w" -Force
scp @o "$env:TEMP\$w" "$root\deploy\server\lib.sh" "$root\deploy\server\deploy.sh" "${h}:$U/"
Remove-Item "$env:TEMP\$w"
Invoke-Srv "sed --in-place 's/\r$//' $U/*.sh && setsid nohup bash -c 'bash $U/deploy.sh $Env $ver $md5 $U/$w > $U/run.log 2> $U/run.err; echo `$? > $U/run.rc' >/dev/null 2>&1 < /dev/null &"
$rc = ''; for ($i = 0; $i -lt 270 -and -not $rc; $i++) { Start-Sleep 10; $rc = (Invoke-Srv "cat $U/run.rc 2>/dev/null") }
Invoke-Srv "cat $U/run.log"
if (-not $rc) { throw "no result after 45 minutes: look at $U/run.log on the server" }
Invoke-Srv "rm -f $U/*.mjs"
if ([int]$rc -ne 0) { throw "deploy FAILED (exit $rc)" }
