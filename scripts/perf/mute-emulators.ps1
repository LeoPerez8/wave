# Mutes every Android emulator's audio session in the Windows volume mixer, without touching the
# guest, which keeps its audio device (#1927). weakEmulator.ts runs it hidden after boot and reads
# its lines: one "muted: <process> (<pid>)" per session, or "no emulator audio session found".
# Windows keeps the mute per executable, so later emulators start muted too.
#   powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File scripts/perf/mute-emulators.ps1 [-Unmute]
param([switch]$Unmute)
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;

[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumerator {}

[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator {
  int EnumAudioEndpoints(int dataFlow, int stateMask, out IMMDeviceCollection devices);
}
[Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceCollection {
  int GetCount(out int count);
  int Item(int index, out IMMDevice device);
}
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice {
  int Activate(ref Guid iid, int clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object iface);
}
[Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionManager2 {
  int GetAudioSessionControl(IntPtr a, int b, out IntPtr c);
  int GetSimpleAudioVolume(IntPtr a, int b, out IntPtr c);
  int GetSessionEnumerator(out IAudioSessionEnumerator sessions);
}
[Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionEnumerator {
  int GetCount(out int count);
  int GetSession(int index, out IAudioSessionControl2 session);
}
[Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionControl2 {
  int GetState(out int state);
  int GetDisplayName(out IntPtr name);
  int SetDisplayName(string name, ref Guid ctx);
  int GetIconPath(out IntPtr path);
  int SetIconPath(string path, ref Guid ctx);
  int GetGroupingParam(out Guid group);
  int SetGroupingParam(ref Guid group, ref Guid ctx);
  int RegisterAudioSessionNotification(IntPtr n);
  int UnregisterAudioSessionNotification(IntPtr n);
  int GetSessionIdentifier(out IntPtr id);
  int GetSessionInstanceIdentifier(out IntPtr id);
  int GetProcessId(out uint pid);
}
[Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface ISimpleAudioVolume {
  int SetMasterVolume(float level, ref Guid ctx);
  int GetMasterVolume(out float level);
  int SetMute(bool mute, ref Guid ctx);
  int GetMute(out bool mute);
}

public static class EmulatorAudio {
  public static List<string> SetMute(string namePrefix, bool mute) {
    var done = new List<string>();
    var enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumerator());
    IMMDeviceCollection devices;
    enumerator.EnumAudioEndpoints(0 /* render */, 1 /* active */, out devices);
    int deviceCount; devices.GetCount(out deviceCount);
    Guid iid = typeof(IAudioSessionManager2).GUID, ctx = Guid.Empty;
    for (int d = 0; d < deviceCount; d++) {
      IMMDevice device; devices.Item(d, out device);
      object o; device.Activate(ref iid, 23 /* CLSCTX_ALL */, IntPtr.Zero, out o);
      IAudioSessionEnumerator sessions; ((IAudioSessionManager2)o).GetSessionEnumerator(out sessions);
      int count; sessions.GetCount(out count);
      for (int i = 0; i < count; i++) {
        IAudioSessionControl2 session; sessions.GetSession(i, out session);
        uint pid; session.GetProcessId(out pid);
        if (pid == 0) continue;
        string name;
        try { name = Process.GetProcessById((int)pid).ProcessName; } catch { continue; }
        if (!name.StartsWith(namePrefix, StringComparison.OrdinalIgnoreCase)) continue;
        ((ISimpleAudioVolume)session).SetMute(mute, ref ctx);
        done.Add(name + " (" + pid + ")");
      }
    }
    return done;
  }
}
'@
$done = [EmulatorAudio]::SetMute('qemu-system-', -not $Unmute)
if ($done.Count -eq 0) { 'no emulator audio session found' } else { $done | ForEach-Object { "$(if ($Unmute) { 'unmuted' } else { 'muted' }): $_" } }
