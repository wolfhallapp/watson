Add-Type @"
using System; using System.Text; using System.Runtime.InteropServices;
public class W3 {
 public delegate bool P(IntPtr h, IntPtr l);
 [DllImport("user32.dll")] public static extern bool EnumWindows(P p, IntPtr l);
 [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
 [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
 public static IntPtr Find(string pre){ IntPtr f=IntPtr.Zero; EnumWindows((h,l)=>{ var sb=new StringBuilder(300); GetWindowText(h,sb,300); if(sb.ToString().StartsWith(pre)){f=h;return false;} return true;}, IntPtr.Zero); return f; }
}
"@
$h=[W3]::Find('The Midnight Bell')
if ($h -ne [IntPtr]::Zero) { [W3]::SetForegroundWindow($h)|Out-Null; Start-Sleep -Milliseconds 400; (New-Object -ComObject WScript.Shell).SendKeys('{F5}'); 'reloaded' } else { 'none' }
