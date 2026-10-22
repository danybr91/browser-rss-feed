$extensionRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$chromeManifest = Get-Content (Join-Path $extensionRoot "manifest.chrome.json") -Raw | ConvertFrom-Json -AsHashtable
$firefoxManifest = Get-Content (Join-Path $extensionRoot "manifest.json") -Raw | ConvertFrom-Json
$chromeManifest.version = $firefoxManifest.version
$outputDirectory = Join-Path $extensionRoot "dist\chrome"

New-Item -ItemType Directory -Force -Path $outputDirectory | Out-Null
Get-ChildItem -Path $extensionRoot -File | Where-Object { $_.Extension -in ".js", ".html" } |
  Copy-Item -Destination $outputDirectory -Force
Copy-Item (Join-Path $extensionRoot "popup.css") -Destination $outputDirectory -Force
Copy-Item (Join-Path $extensionRoot "README.md") -Destination $outputDirectory -Force
Copy-Item (Join-Path $extensionRoot "icons") -Destination $outputDirectory -Recurse -Force
$chromeManifest | ConvertTo-Json -Depth 20 | Set-Content (Join-Path $outputDirectory "manifest.json") -Encoding utf8
