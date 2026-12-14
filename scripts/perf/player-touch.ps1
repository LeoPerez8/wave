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

function Find-WaveNode([string]$Pattern, [switch]$WithTitle) {
    $deadline = [DateTime]::UtcNow.AddSeconds(8)
    do {
        foreach ($line in (Invoke-WaveDevice snapshot -i)) {
            if ($line -match "^(@e[0-9]+) .*?$Pattern") {
                if ($WithTitle) {
                    return [pscustomobject]@{ Ref = $Matches[1]; Title = $Matches.title }
                }
                return $Matches[1]
            }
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
Invoke-WaveDevice press (Find-WaveNode '"Queue"')
Find-WaveNode '"Clear Up Next"' | Out-Null
Invoke-WaveDevice press (Find-WaveNode '"Show player"')
Invoke-WaveDevice press (Find-WaveNode '"Related"')
Invoke-WaveDevice press (Find-WaveNode '"Show player"')
Find-WaveNode '"Related"' | Out-Null
Invoke-WaveDevice press (Find-WaveNode '"Close Now Playing"')
Find-WaveNode '"Home" \[selected\]' | Out-Null
Invoke-WaveDevice press (Find-WaveNode '"Library"')
Invoke-WaveDevice press (Find-WaveNode '"Songs, [0-9]')
# The closing quote excludes the current row, marked "downloaded, now playing".
# Seed titles have no commas. Require the specific new track before pausing it.
$song = Find-WaveNode '\[button\] "(?<title>[^,]+), Song . .+, downloaded"' -WithTitle
$title = [regex]::Escape($song.Title)
Invoke-WaveDevice press $song.Ref
Invoke-WaveDevice press (Find-WaveNode ('"Pause {0}"' -f $title))
Find-WaveNode ('"Play {0}"' -f $title) | Out-Null
$other = Find-WaveNode '\[button\] "(?<title>[^,]+), Song . .+, downloaded"' -WithTitle
if ($other.Title -eq $song.Title) { throw 'Expected a different song to hold' }
Invoke-WaveDevice longpress $other.Ref 700
Find-WaveNode '"Add to Playlist"' | Out-Null
Invoke-WaveDevice back
Find-WaveNode ('"Now playing: {0},' -f $title) | Out-Null
Find-WaveNode ('"Play {0}"' -f $title) | Out-Null
Invoke-WaveDevice press (Find-WaveNode '"Back"')
Invoke-WaveDevice press (Find-WaveNode '"Home"')
Find-WaveNode '"Home" \[selected\]' | Out-Null
Write-Output 'PASS: tabs, Settings, Queue, Related, playback and song menu without changing the track'
