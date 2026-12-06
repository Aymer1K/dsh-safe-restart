import { spawnSync } from 'node:child_process'
import path from 'node:path'

export function powershell(script, vars = {}, timeout = 10000) {
  const exe = path.join(process.env.SystemRoot || 'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe')
  const command = "$ProgressPreference='SilentlyContinue';$ErrorActionPreference='Stop'\n"+script
  const run = spawnSync(exe,['-NoProfile','-NonInteractive','-EncodedCommand', Buffer.from(command,'utf16le').toString('base64')],{
    env:{...process.env,...vars}, windowsHide:true, encoding:'utf8', timeout
  })
  if(run.error || run.status!==0) throw run.error ?? Error(run.stderr.trim() || 'PowerShell failed')
  return run.stdout.trim()
}
export function desktopProcess(pid) {
  if(!Number.isSafeInteger(pid) || pid<=0) throw Error('Invalid desktop PID')
  const raw=powershell([
    '$p=Get-Process -Id ([int]$env:DSH_TARGET) -ErrorAction SilentlyContinue',
    'if($p){try{[Console]::OutputEncoding=[Text.Encoding]::UTF8; @{exe=$p.Path; birth=$p.StartTime.ToUniversalTime().Ticks.ToString(); window=($p.MainWindowHandle.ToInt64() -ne 0)} | ConvertTo-Json -Compress}catch{}}'
  ].join('\n'),{DSH_TARGET:String(pid)})
  return raw ? JSON.parse(raw) : null
}
export function closeDesktop(pid, identity, force=false) {
  powershell([
    '$p=Get-Process -Id ([int]$env:DSH_TARGET) -ErrorAction SilentlyContinue',
    'if($p -and $p.Path -eq $env:DSH_EXE -and $p.StartTime.ToUniversalTime().Ticks.ToString() -eq $env:DSH_BIRTH){',
    force ? '$p.Kill()' : '[void]$p.CloseMainWindow()', '}'
  ].join('\n'),{DSH_TARGET:String(pid),DSH_EXE:identity.exe,DSH_BIRTH:identity.birth})
}
export function sweepTray() {
  powershell(String.raw`
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class DshTraySweep {
 [StructLayout(LayoutKind.Sequential)] public struct Rect { public int left,top,right,bottom; }
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern IntPtr FindWindow(string cls,string title);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr parent,IntPtr after,string cls,string title);
 [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr h,out Rect r);
 [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h,uint msg,IntPtr wp,IntPtr lp);
 static void Move(IntPtr h) {
  Rect r;
  if(h==IntPtr.Zero || !GetClientRect(h,out r)) return;
  for(int y=2;y<Math.Min(2048,r.bottom);y+=8)
   for(int x=2;x<Math.Min(4096,r.right);x+=8)
    PostMessage(h,0x0200,IntPtr.Zero,new IntPtr((y<<16)|x));
 }
 static IntPtr Child(IntPtr p,string name){return p==IntPtr.Zero?p:FindWindowEx(p,IntPtr.Zero,name,null);}
 public static void Run(){
  IntPtr area=Child(FindWindow("Shell_TrayWnd",null),"TrayNotifyWnd");
  Move(Child(Child(area,"SysPager"),"ToolbarWindow32"));
  Move(Child(area,"ToolbarWindow32"));
  Move(Child(FindWindow("NotifyIconOverflowWindow",null),"ToolbarWindow32"));
 }
}
'@
[DshTraySweep]::Run()
`)
}
export function lookupExe(exe) {
  const raw=powershell('[Console]::OutputEncoding=[Text.Encoding]::UTF8; @(Get-Process -Name ([IO.Path]::GetFileNameWithoutExtension($env:DSH_EXE)) -ErrorAction SilentlyContinue | Where-Object {$_.Path -eq $env:DSH_EXE} | ForEach-Object {$_.Id}) -join ","',{DSH_EXE:exe})
  return raw ? raw.split(',').map(Number).filter(pid=>pid!==process.pid) : []
}
export function wmiLaunch(args) {
  // Serialize argument data independently from the PowerShell program.
  const encoded=Buffer.from(JSON.stringify(args)).toString('base64')
  const home=Buffer.from(process.env.DSH_HOME || '').toString('base64')
  const script="$a=ConvertFrom-Json ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('"+encoded+"'))); $env:DSH_HOME=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('"+home+"')); $env:ELECTRON_RUN_AS_NODE='1'; $exe=$a[0]; $rest=$a[1..($a.Length-1)]; & $exe @rest; exit $LASTEXITCODE"
  const ps=path.join(process.env.SystemRoot || 'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe')
  const command='"'+ps+'" -NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand '+Buffer.from(script,'utf16le').toString('base64')
  return powershell('$r=Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{CommandLine=$env:DSH_COMMAND}; if($r.ReturnValue -ne 0){throw "WMI Create failed: $($r.ReturnValue)"}; $r.ProcessId',{DSH_COMMAND:command})
}
