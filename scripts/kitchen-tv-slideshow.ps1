Add-Type @"
using System; using System.Runtime.InteropServices; using System.Text;
public class W { public delegate bool CB(IntPtr h, IntPtr l);
[DllImport("user32.dll")] public static extern bool EnumWindows(CB cb, IntPtr l);
[DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
[DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
[DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr h,int x,int y,int w,int ht,bool r);
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h,int c);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); }
"@
Start-Process chrome -ArgumentList '--new-window','http://localhost:8787/tv.html'
$h=[IntPtr]::Zero
for($i=0;$i -lt 20 -and $h -eq [IntPtr]::Zero;$i++){ Start-Sleep -Milliseconds 500
 [W]::EnumWindows({param($w,$l) $sb=New-Object Text.StringBuilder 256; [W]::GetWindowText($w,$sb,256)|Out-Null; if([W]::IsWindowVisible($w) -and $sb.ToString() -like 'Wolf Hall TV*'){ $script:h=$w; return $false }; $true },[IntPtr]::Zero)|Out-Null }
if($h -eq [IntPtr]::Zero){ "not found"; exit }
[W]::ShowWindow($h,9)|Out-Null
[W]::MoveWindow($h,3840,55,1280,720,$true)|Out-Null
Start-Sleep -Milliseconds 400; [W]::SetForegroundWindow($h)|Out-Null; Start-Sleep -Milliseconds 400
(New-Object -ComObject WScript.Shell).SendKeys('{F11}')
"ok $h"
