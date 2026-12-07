$ErrorActionPreference = "Continue"
$Compiler = ".\minicc.exe"
$Pass = 0
$Fail = 0

function Run-TestCase {
    param(
        [string]$FilePath,
        [int]$ExpectedExit
    )
    $ExpectedFile = $FilePath -replace '\.mc$', '.expected.txt'
    $TmpFile = [System.IO.Path]::GetTempFileName()
    cmd /c "$Compiler `"$FilePath`" > `"$TmpFile`" 2>&1"
    $ActualExit = $LASTEXITCODE

    if ($ActualExit -ne $ExpectedExit) {
        Write-Host "[FAIL] $FilePath : expected exit $ExpectedExit, got $ActualExit" -ForegroundColor Red
        $script:Fail++
        Remove-Item $TmpFile -Force
        return
    }

    if (Test-Path $ExpectedFile) {
        $Exp = (Get-Content $ExpectedFile -Raw) -replace "`r`n", "`n"
        $Act = (Get-Content $TmpFile -Raw) -replace "`r`n", "`n"
        if ($Exp -eq $Act) {
            Write-Host "[PASS] $FilePath" -ForegroundColor Green
            $script:Pass++
        } else {
            Write-Host "[FAIL] $FilePath : output differs from $ExpectedFile" -ForegroundColor Red
            $script:Fail++
        }
    } else {
        Write-Host "[PASS] $FilePath (exit $ActualExit)" -ForegroundColor Green
        $script:Pass++
    }
    Remove-Item $TmpFile -Force
}

Get-ChildItem "tests\valid\*.mc" | Sort-Object Name | ForEach-Object {
    Run-TestCase -FilePath $_.FullName -ExpectedExit 0
}
Get-ChildItem "tests\invalid\*.mc" | Sort-Object Name | ForEach-Object {
    Run-TestCase -FilePath $_.FullName -ExpectedExit 1
}

Write-Host ""
Write-Host "Summary: $Pass passed, $Fail failed"
if ($Fail -ne 0) { exit 1 } else { exit 0 }
