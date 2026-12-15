param(
  [Parameter(Mandatory = $true)][string]$Name,
  [Parameter(Mandatory = $true)][string]$Executable,
  [Parameter(ValueFromRemainingArguments = $true)][string[]]$Arguments
)

$mutex = [System.Threading.Mutex]::new($false, "Global\$Name")
if (-not $mutex.WaitOne([TimeSpan]::FromHours(2))) {
  Write-Error "Timed out waiting for $Name."
  exit 124
}

try {
  & $Executable @Arguments
  exit $LASTEXITCODE
} finally {
  $mutex.ReleaseMutex()
  $mutex.Dispose()
}
