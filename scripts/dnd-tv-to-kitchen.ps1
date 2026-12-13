Add-Type @"
using System; using System.Runtime.InteropServices;
public class M { [DllImport("user32.dll")] public static extern IntPtr FindWindow(string c, string t);
[DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr h,int x,int y,int w,int ht,bool r);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); }
"@
$p = Get-Process chrome | ? { $_.MainWindowTitle -like 'The Midnight Bell*' } | select -First 1
$h = $p.MainWindowHandle
[M]::MoveWindow($h, 3840, 55, 1280, 720, $true) | Out-Null
Start-Sleep -Milliseconds 400
[M]::SetForegroundWindow($h) | Out-Null
Start-Sleep -Milliseconds 400
(New-Object -ComObject WScript.Shell).SendKeys('{F11}')
"moved $h"
