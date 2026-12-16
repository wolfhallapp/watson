# Helpers for scripts\watchdog.ps1 (dot-sourced), kept apart so tests can load them without running the watchdog.

# Process IDs from `wsl.exe -e pgrep ...` output. Only whole numbers count. On 12/5 and 12/10 wsl.exe printed an
# error instead ("A connection attempt failed ... Error code: Wsl/Service/0x8007274c") and the watchdog passed
# those words to kill -9 as if they were pids. Garbled is true when the output holds anything but pids, which
# means WSL itself did not answer: then nothing should be killed or started.
function Get-WslPids([object]$Output) {
  $text = (@($Output) | ForEach-Object { "$_" }) -join ' '
  $text = $text -replace "`0", ''
  $tokens = @($text -split '\s+' | Where-Object { $_ -ne '' })
  $pids = @($tokens | Where-Object { $_ -match '^\d{1,9}$' -and [int64]$_ -gt 1 })
  [pscustomobject]@{
    Pids    = $pids
    Garbled = ($tokens.Count -gt 0 -and $pids.Count -ne $tokens.Count)
    Text    = $text.Trim()
  }
}

# One log line per WSL hang, not one per check (12/16). During a hang the watchdog runs every few minutes and each
# run saw the same error, so watchdog.log filled with the same line. A marker file holds when the hang began:
# Start-WslHang returns a message only when it makes the marker (the first check of the hang), and Stop-WslHang
# returns one only when it clears it (the first check after WSL answers again), with how long the hang lasted.
function Start-WslHang([string]$Marker, [string]$Text, [datetime]$Now = (Get-Date)) {
  if (Test-Path $Marker) { return $null }
  Set-Content -Path $Marker -Value $Now.ToString('o')
  "WSL did not answer cleanly (`"$Text`"); not killing or starting anything until it does (logged once per hang)."
}
function Stop-WslHang([string]$Marker, [datetime]$Now = (Get-Date)) {
  if (-not (Test-Path $Marker)) { return $null }
  $began = $null
  try { $began = [datetime]::Parse((Get-Content -Path $Marker -Raw).Trim(), $null, [Globalization.DateTimeStyles]::RoundtripKind) } catch { }
  Remove-Item -Path $Marker -Force -ErrorAction SilentlyContinue
  if ($began) { "WSL is answering again (the hang lasted about $([math]::Max(1, [math]::Round(($Now - $began).TotalMinutes))) min)." }
  else { 'WSL is answering again.' }
}
