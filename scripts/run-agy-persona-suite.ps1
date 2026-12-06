param(
  [ValidateRange(1, 10)]
  [int]$MaxIterations = 3,
  [string]$PrintTimeout = "15m",
  [string]$Model = "",
  [switch]$Sandbox
)

$webRoot = Split-Path -Parent $PSScriptRoot
$iteration = 0
$allPassed = $false

Push-Location -LiteralPath $webRoot
try {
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

    Write-Warning "Failures detected in test run. Assembling failure payload for Antigravity CLI..."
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
      $prompt = "Analyze test failures in $tempFile and apply targeted repository repairs in web/ only, without changing tests, fixtures, package metadata, or workflow files. Preserve the 40-persona schema and run only focused checks for your change."

      $agyArgs = @(
        "-p", $prompt,
        "--dangerously-skip-permissions",
        "--print-timeout", $PrintTimeout
      )
      if ($Model) {
        $agyArgs += @("--model", $Model)
      }
      if ($Sandbox) {
        $agyArgs += "--sandbox"
      }

      Write-Host "Invoking Antigravity CLI for bounded, targeted repository repair..." -ForegroundColor Yellow
      & agy @agyArgs
      if ($LASTEXITCODE -ne 0) { Write-Warning "Antigravity CLI repair attempt returned exit code $LASTEXITCODE." }
    }
    finally {
      Remove-Item -LiteralPath $tempFile -Force -ErrorAction SilentlyContinue
    }
  }
}
finally {
  Pop-Location
}

if (-not $allPassed) {
  Write-Error "ERROR: Regression suite failed after $MaxIterations bounded remediation attempts."
  exit 1
}
