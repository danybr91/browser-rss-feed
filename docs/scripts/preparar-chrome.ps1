$extensionRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$chromeManifest = Get-Content (Join-Path $extensionRoot "manifest.chrome.json") -Raw | ConvertFrom-Json -AsHashtable
$firefoxManifest = Get-Content (Join-Path $extensionRoot "manifest.json") -Raw | ConvertFrom-Json
$chromeManifest.version = $firefoxManifest.version
$outputDirectory = Join-Path $extensionRoot "dist\chrome"
$resolvedOutputDirectory = [System.IO.Path]::GetFullPath($outputDirectory)
$resolvedDistDirectory = [System.IO.Path]::GetFullPath((Join-Path $extensionRoot "dist")) + [System.IO.Path]::DirectorySeparatorChar
if (-not $resolvedOutputDirectory.StartsWith($resolvedDistDirectory, [System.StringComparison]::OrdinalIgnoreCase)) {
  throw "La ruta de salida queda fuera de dist: $resolvedOutputDirectory"
}

if (Test-Path $resolvedOutputDirectory) {
  Remove-Item -LiteralPath $resolvedOutputDirectory -Recurse -Force
}
New-Item -ItemType Directory -Force -Path $outputDirectory | Out-Null
Copy-Item (Join-Path $extensionRoot "README.md") -Destination $outputDirectory -Force
Copy-Item (Join-Path $extensionRoot "src") -Destination $outputDirectory -Recurse -Force
$chromeManifest | ConvertTo-Json -Depth 20 | Set-Content (Join-Path $outputDirectory "manifest.json") -Encoding utf8
