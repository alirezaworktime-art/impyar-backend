# backup-desktop.ps1 — after every change: one new dated folder in Desktop\IMPYar\backups\<yyyy-MM-dd_HHmmss>-v<ver> with
# (1) the source as a zip (all impyar-* repos), (2) the built release file, (3) a copy of the demo, dev and staging databases taken from the server,
# (4) MD5SUMS.txt of everything in the folder. Nothing is ever overwritten or deleted; every run makes a new folder.
# -NoServer: skip (3) (no ssh; code-only backup, also used as a dry run).  Only the demo, dev and staging instances are read.
param([switch]$NoServer)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot; $ver = (Get-Content "$root\VERSION" -Raw).Trim()
$base = if ($env:IMPYAR_HOME) { $env:IMPYAR_HOME } else { Join-Path ([Environment]::GetFolderPath('Desktop')) 'IMPYar' }
# server address: not in the repo (public). Same local file as deploy.ps1: deploy\server.local.json (gitignored), see server.local.json.example
if (-not $NoServer) { $cfgf = "$root\deploy\server.local.json"; if (-not (Test-Path $cfgf)) { throw "missing $cfgf (gitignored): {""host"":""root@<server>"",""port"":<ssh port>}  (or run with -NoServer)" }
  $cfg = Get-Content $cfgf -Raw | ConvertFrom-Json; $h = $cfg.host; $p = [string]$cfg.port; if (-not $h -or -not $p) { throw "server.local.json needs host and port" } }
$stamp = Get-Date -Format 'yyyy-MM-dd_HHmmss'; $dst = Join-Path $base "backups\$stamp-v$ver"
if (Test-Path $dst) { throw "exists: $dst" }
New-Item -ItemType Directory -Path $dst -Force | Out-Null
$tmp = Join-Path $env:TEMP "impyar-demo-src-$stamp"; New-Item -ItemType Directory -Path $tmp | Out-Null
# source = all impyar-* repos when this repo sits in IMPYar\repos (backend, frontend, tablet together), else just this repo
$src = if ((Split-Path -Leaf (Split-Path -Parent $root)) -eq 'repos') { Split-Path -Parent $root } else { $root }
robocopy $src $tmp /E /XD node_modules .git-old-100819 out /NFL /NDL /NJH /NJS /NP | Out-Null
Compress-Archive -Path "$tmp\*" -DestinationPath "$dst\source-v$ver.zip"; Remove-Item $tmp -Recurse -Force
if (Test-Path "$root\dist\worker-demo-$ver.mjs") { Copy-Item "$root\dist\worker-demo-$ver.mjs" $dst }
$branch = (git -C $root rev-parse --abbrev-ref HEAD 2>$null); $commit = (git -C $root rev-parse --short HEAD 2>$null)
"backup of IMPYar demo, source version $ver, $stamp, branch $branch @ $commit" | Add-Content "$dst\INFO.txt"
if ($NoServer) { "code-only backup (-NoServer: no server DB)" | Add-Content "$dst\INFO.txt" }
else {
  # instance keys on the server: demo, dev, staging are separate sites (2026-12-04; old demostg became staging).
  # a key that does not exist (yet) on the server is skipped ("none")
  foreach ($k in 'demo','dev','staging') {
    $r = "/root/impyar-up/bk-$k-$stamp.db"
    ssh -n -p $p -o BatchMode=yes -o ConnectTimeout=20 $h "install -d -m 700 /root/impyar-up; if [ -f /opt/clinics/$k/data/clinic.db ]; then echo '.backup $r' | sqlite3 /opt/clinics/$k/data/clinic.db && md5sum /opt/clinics/$k/app/worker.js | cut -d' ' -f1; else echo none; fi" | Tee-Object -Variable live | Out-Null
    if ("$live".Trim() -ne 'none') { scp -P $p -o BatchMode=yes "${h}:$r" "$dst\$k-clinic.db" | Out-Null; ssh -n -p $p -o BatchMode=yes -o ConnectTimeout=20 $h "rm -f $r"; "$k live worker md5: $("$live".Trim())" | Add-Content "$dst\INFO.txt" }
  }
}
Get-ChildItem $dst -File | Where-Object Name -ne 'MD5SUMS.txt' | ForEach-Object { "{0}  {1}" -f (Get-FileHash $_.FullName -Algorithm MD5).Hash.ToLower(), $_.Name } | Set-Content -Encoding ascii "$dst\MD5SUMS.txt"
Get-ChildItem $dst | Select-Object Name, Length | Format-Table -AutoSize
"backup: $dst"
