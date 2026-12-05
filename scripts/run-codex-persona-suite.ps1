param(
  [ValidateRange(1, 10)]
  [int]$MaxIterations = 3
)

$iteration = 0
$allPassed = $false

while (-not $allPassed -and $iteration -lt $MaxIterations) {
  $iteration++
  Write-Host "=== Starting Persona Suite Test Run (Attempt $iteration of $MaxIterations) ===" -ForegroundColor Cyan

  $vitestResult = npx vitest run --reporter=verbose 2>&1
  $vitestExit = $LASTEXITCODE
  $playwrightResult = npx playwright test --reporter=list 2>&1
  $playwrightExit = $LASTEXITCODE
  $vitestText = $vitestResult -join "`n"
  $playwrightText = $playwrightResult -join "`n"
  $vitestCount = [int]([regex]::Match($vitestText, 'Tests\s+(\d+)\s+passed').Groups[1].Value -as [string])
  $playwrightCount = [int]([regex]::Match($playwrightText, '(?:^|\n)\s*(\d+)\s+passed\s+\(').Groups[1].Value -as [string])
  $testsFailed = ($vitestExit -ne 0 -or $playwrightExit -ne 0 -or $vitestCount -lt 75 -or $playwrightCount -lt 45)

  if (-not $testsFailed) {
    Write-Host "SUCCESS: $($vitestCount + $playwrightCount) tests across all six suites passed (120 minimum)." -ForegroundColor Green
    $allPassed = $true
    break
  }

  Write-Warning "Failures detected. Assembling structured failure payload for bounded Codex repair..."
  $failurePayload = @{
    iteration = $iteration
    vitestExitCode = $vitestExit
    vitestTestCount = $vitestCount
    vitest = @($vitestResult | ForEach-Object { [string]$_ })
    playwrightExitCode = $playwrightExit
    playwrightTestCount = $playwrightCount
    playwright = @($playwrightResult | ForEach-Object { [string]$_ })
    guardrails = "Fix only source regressions. Do not edit tests, fixtures, package metadata, or workflow files. Preserve the 40-persona schema."
  } | ConvertTo-Json -Depth 5

  $tempFile = [System.IO.Path]::GetTempFileName()
  try {
    Set-Content -LiteralPath $tempFile -Value $failurePayload -Encoding UTF8
    $prompt = "Read the JSON failure report at $tempFile. Fix the underlying application code only, without changing tests or fixtures. Preserve the 40-persona schema and run only focused checks for your change."
    codex exec -s workspace-write -a never $prompt
    if ($LASTEXITCODE -ne 0) { Write-Warning "Codex repair attempt returned exit code $LASTEXITCODE." }
  }
  finally {
    Remove-Item -LiteralPath $tempFile -Force -ErrorAction SilentlyContinue
  }
}

if (-not $allPassed) {
  Write-Error "ERROR: Regression suite failed after $MaxIterations bounded remediation attempts."
  exit 1
}
