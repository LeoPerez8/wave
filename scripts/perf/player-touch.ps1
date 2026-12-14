# Run on the English, seeded emulator with the default tabs and Home selected.
# Pass the bound agent-device command from device_open. No accessibility clicks:
# press and longpress inject physical gestures at the matching node's centre.
param([Parameter(Mandatory)][string]$AgentDevice)
$ErrorActionPreference = 'Stop'

function Invoke-WaveDevice {
    $output = & $AgentDevice @args
    if ($LASTEXITCODE) { throw "agent-device $args failed" }
    $output
}

function Find-WaveNode([string]$Pattern) {
    $deadline = [DateTime]::UtcNow.AddSeconds(8)
    do {
        foreach ($line in (Invoke-WaveDevice snapshot -i)) {
            if ($line -match "^(@e[0-9]+) .*?$Pattern") { return $Matches[1] }
        }
        Start-Sleep -Milliseconds 200
    } while ([DateTime]::UtcNow -lt $deadline)
    throw "Expected $Pattern after a physical gesture"
}

Invoke-WaveDevice open dev.leoperez.wave | Out-Null
Find-WaveNode '"Home" \[selected\]' | Out-Null
Invoke-WaveDevice press (Find-WaveNode '"Library"')
Find-WaveNode '"Library" \[selected\]' | Out-Null
Invoke-WaveDevice press (Find-WaveNode '"Home"')
Invoke-WaveDevice press (Find-WaveNode '"Settings"')
Find-WaveNode '"Playback"' | Out-Null
Invoke-WaveDevice press (Find-WaveNode '"Back"')
Invoke-WaveDevice press (Find-WaveNode '"Now playing:')
Invoke-WaveDevice press (Find-WaveNode '"Close Now Playing"')
Find-WaveNode '"Home" \[selected\]' | Out-Null
Invoke-WaveDevice press (Find-WaveNode '"Library"')
Invoke-WaveDevice press (Find-WaveNode '"Songs, [0-9]')
Invoke-WaveDevice longpress (Find-WaveNode ', downloaded') 700
Find-WaveNode '"Add to Playlist"' | Out-Null
Invoke-WaveDevice back
Write-Output 'PASS: tabs, Settings, player open/close and song menu'
