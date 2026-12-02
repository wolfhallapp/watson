# Dims the two Sceptre desk monitors to black when Horace says it is time to sleep; the kitchen TV (LG) is never touched (12/2).
# To dim: create %LOCALAPPDATA%monitor-dim.go. A mouse move or key press 10 s or more later brings both back.
# They ignore the sleep command, so this lowers their brightness to 0 behind a black window and puts both back on input.
#   powershell -STA -File monitor-sleep.ps1 -TestOne        dims ONE Sceptre for 6 seconds, then restores it
#   powershell -STA -File monitor-sleep.ps1 [-IdleMinutes 0]   waits for the command (0 = no idle timer) and runs until stopped. No download, no admin.
param([switch]$TestOne, [double]$IdleMinutes = 0)
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type -ReferencedAssemblies System.Windows.Forms, System.Drawing -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Windows.Forms;
public static class Mon {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] public struct MIEX { public int cb; public RECT m; public RECT w; public uint f; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dev; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] public struct DD { public int cb; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string name; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string str; public uint flags; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string id; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string key; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] public struct PM { public IntPtr h; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string d; }
  [StructLayout(LayoutKind.Sequential)] public struct LII { public uint cb; public uint t; }
  delegate bool Cb(IntPtr m, IntPtr dc, IntPtr r, IntPtr d);
  [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr a, IntPtr b, Cb c, IntPtr d);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool GetMonitorInfoW(IntPtr h, ref MIEX i);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool EnumDisplayDevicesW(string n, uint i, ref DD d, uint f);
  [DllImport("dxva2.dll")] static extern bool GetNumberOfPhysicalMonitorsFromHMONITOR(IntPtr h, out uint n);
  [DllImport("dxva2.dll", CharSet = CharSet.Unicode)] static extern bool GetPhysicalMonitorsFromHMONITOR(IntPtr h, uint n, [Out] PM[] p);
  [DllImport("dxva2.dll")] static extern bool DestroyPhysicalMonitor(IntPtr h);
  [DllImport("dxva2.dll")] static extern bool GetVCPFeatureAndVCPFeatureReply(IntPtr h, byte c, out uint t, out uint cur, out uint max);
  [DllImport("dxva2.dll")] static extern bool SetVCPFeature(IntPtr h, byte c, uint v);
  [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LII l);
  public class One { public string dev, id; public IntPtr h; }
  public static List<One> All() {
    var hs = new List<IntPtr>(); EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, (m, a, b, c) => { hs.Add(m); return true; }, IntPtr.Zero);
    var o = new List<One>();
    foreach (var m in hs) {
      var mi = new MIEX(); mi.cb = Marshal.SizeOf(mi); if (!GetMonitorInfoW(m, ref mi)) continue;
      var dd = new DD(); dd.cb = Marshal.SizeOf(dd); EnumDisplayDevicesW(mi.dev, 0, ref dd, 0);
      uint n; if (!GetNumberOfPhysicalMonitorsFromHMONITOR(m, out n) || n == 0) continue;
      var p = new PM[n]; if (!GetPhysicalMonitorsFromHMONITOR(m, n, p)) continue;
      foreach (var x in p) o.Add(new One { dev = mi.dev, id = dd.id + " " + x.d, h = x.h });
    }
    return o;
  }
  public static int GetB(IntPtr h) { for (int i = 0; i < 4; i++) { uint t, c, m; if (GetVCPFeatureAndVCPFeatureReply(h, 0x10, out t, out c, out m)) return (int)c; System.Threading.Thread.Sleep(120); } return -1; }
  public static bool SetB(IntPtr h, int v) { for (int i = 0; i < 4; i++) { if (SetVCPFeature(h, 0x10, (uint)v)) return true; System.Threading.Thread.Sleep(120); } return false; }
  public static void Free(IntPtr h) { DestroyPhysicalMonitor(h); }
  public static double IdleSeconds() { var l = new LII(); l.cb = (uint)Marshal.SizeOf(l); GetLastInputInfo(ref l); return unchecked((uint)Environment.TickCount - l.t) / 1000.0; }
}
public class Cover : Form {
  protected override bool ShowWithoutActivation { get { return true; } }
  protected override CreateParams CreateParams { get { var p = base.CreateParams; p.ExStyle |= 0x08000000 | 0x80 | 0x8; return p; } }
  public Cover(System.Drawing.Rectangle r) { FormBorderStyle = FormBorderStyle.None; StartPosition = FormStartPosition.Manual; Bounds = r; BackColor = System.Drawing.Color.Black; ShowInTaskbar = false; TopMost = true; }
}
'@
$save = Join-Path $env:LOCALAPPDATA 'monitor-dim.json'
function Get-Sceptres { @([Mon]::All() | Where-Object { $_.id -match 'SPT08C4' }) }
function Find-Screen($dev) { [System.Windows.Forms.Screen]::AllScreens | Where-Object { $_.DeviceName -eq $dev } }
$script:covers = @()
function Dim($mons) {
  $old = @{}
  foreach ($m in $mons) { $b = [Mon]::GetB($m.h); $old[$m.dev] = $(if ($b -gt 0) { $b } else { 80 }) }
  $old | ConvertTo-Json | Out-File $save -Encoding utf8   # so a killed run can still be put back
  foreach ($m in $mons) {
    $c = New-Object Cover((Find-Screen $m.dev).Bounds); $c.Show(); $script:covers += $c
    [void][Mon]::SetB($m.h, 0); [Mon]::Free($m.h)
  }
  [System.Windows.Forms.Application]::DoEvents()
}
function Restore {
  foreach ($c in $script:covers) { $c.Close(); $c.Dispose() }; $script:covers = @()
  [System.Windows.Forms.Application]::DoEvents()
  if (Test-Path $save) {
    $old = Get-Content $save -Raw | ConvertFrom-Json
    foreach ($m in Get-Sceptres) { $b = $old.($m.dev); if ($b) { [void][Mon]::SetB($m.h, [int]$b) }; [Mon]::Free($m.h) }
    Remove-Item $save -Confirm:$false
  }
}
if (Test-Path $save) { Restore }
if ($TestOne) {
  $m = Get-Sceptres | Where-Object { -not (Find-Screen $_.dev).Primary } | Select-Object -First 1
  try { 'before ' + [Mon]::GetB($m.h); $dev = $m.dev; Dim @($m)
    $c = $script:covers[0]; "cover on $dev bounds=$($c.Bounds) screen=$((Find-Screen $dev).Bounds) visible=$($c.Visible)"
    $end = (Get-Date).AddSeconds(6); while ((Get-Date) -lt $end) { [System.Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 100 }
    $n = Get-Sceptres | Where-Object { $_.dev -eq $dev }; 'while dim ' + [Mon]::GetB($n.h)
  } finally { Restore }
  Start-Sleep 1; $n = Get-Sceptres | Where-Object { $_.dev -eq $dev }; 'after ' + [Mon]::GetB($n.h); return
}
$created = $false; $mutex = New-Object System.Threading.Mutex($true, 'WatsonMonitorDim', [ref]$created); if (-not $created) { return }
$dark = $false; $at = Get-Date; $go = Join-Path $env:LOCALAPPDATA 'monitor-dim.go'; $slept = Join-Path $env:LOCALAPPDATA 'monitor-sleep.at'
if (Test-Path $go) { Remove-Item $go -Confirm:$false }   # an old command never fires at start
try {
  while ($true) {
    $idle = [Mon]::IdleSeconds()
    $said = Test-Path $go
    if ($said) { [IO.File]::WriteAllText($slept, 'asleep'); Remove-Item $go -Confirm:$false }   # the time tells the TV to leave the cameras alone (server/monitors.js)
    if (-not $dark -and ($said -or ($IdleMinutes -gt 0 -and $idle -ge $IdleMinutes * 60))) { Dim (Get-Sceptres); $dark = $true; $at = Get-Date }
    elseif ($dark -and $idle -lt 3 -and ((Get-Date) - $at).TotalSeconds -ge 10) { Restore; $dark = $false }
    [System.Windows.Forms.Application]::DoEvents()
    Start-Sleep -Milliseconds $(if ($dark) { 250 } else { 1000 })
  }
} finally { Restore }
