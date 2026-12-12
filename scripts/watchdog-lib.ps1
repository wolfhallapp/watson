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
