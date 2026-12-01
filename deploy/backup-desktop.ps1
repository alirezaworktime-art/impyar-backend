# backup-desktop.ps1 — after every change: one new dated folder on the Desktop with (1) the whole source tree as a zip,
# (2) the built release files, (3) a copy of the demo database and of the staging database taken from the server.
# Nothing is ever overwritten or deleted; every run makes a new folder. Only demo.impyar.ir and its staging are read.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot; $ver = (Get-Content "$root\VERSION" -Raw).Trim()
$stamp = Get-Date -Format 'yyyy-MM-dd_HHmmss'; $dst = Join-Path ([Environment]::GetFolderPath('Desktop')) "Impyar-Demo-Backup\$stamp-v$ver"
New-Item -ItemType Directory -Path $dst | Out-Null
$tmp = Join-Path $env:TEMP "impyar-demo-src-$stamp"; New-Item -ItemType Directory -Path $tmp | Out-Null
robocopy $root $tmp /E /XD node_modules /NFL /NDL /NJH /NJS /NP | Out-Null
Compress-Archive -Path "$tmp\*" -DestinationPath "$dst\source-v$ver.zip"; Remove-Item $tmp -Recurse -Force
if (Test-Path "$root\dist\worker-demo-$ver.mjs") { Copy-Item "$root\dist\worker-demo-$ver.mjs" $dst }
$h = 'root@SERVER_IP'
foreach ($k in 'demo','demostg') {
  $r = "/root/impyar-up/bk-$k-$stamp.db"
  ssh -n -p SSH_PORT -o BatchMode=yes -o ConnectTimeout=20 $h "install -d -m 700 /root/impyar-up; if [ -f /opt/clinics/$k/data/clinic.db ]; then echo '.backup $r' | sqlite3 /opt/clinics/$k/data/clinic.db && md5sum /opt/clinics/$k/app/worker.js | cut -d' ' -f1; else echo none; fi" | Tee-Object -Variable live | Out-Null
  if ("$live".Trim() -ne 'none') { scp -P SSH_PORT -o BatchMode=yes "${h}:$r" "$dst\$k-clinic.db" | Out-Null; ssh -n -p SSH_PORT -o BatchMode=yes -o ConnectTimeout=20 $h "rm -f $r"; "$k live worker md5: $("$live".Trim())" | Add-Content "$dst\INFO.txt" }
}
"backup of demo.impyar.ir, source version $ver, $stamp" | Add-Content "$dst\INFO.txt"
Get-ChildItem $dst | Select-Object Name, Length | Format-Table -AutoSize
"backup: $dst"
