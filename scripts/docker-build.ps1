# Usage: scripts/docker-build.ps1 [-Repo olafimus/olivers-master-repo] [-Tag 0.1.0] [-Push] [-Platform linux/arm64]
# Images: <repo>:vochat-backend-<tag>, <repo>:vochat-web-<tag>, <repo>:vochat-caddy-<tag> (+ -latest, wenn tag != latest)
#
#   -Push      baut für amd64 + arm64 (Raspberry Pi) und lädt direkt nach Docker Hub hoch (vorher "docker login")
#   ohne -Push baut nur für die lokale Plattform und lädt die Images in den lokalen Docker
param([string]$Repo = $(if ($env:IMAGE_REPO) { $env:IMAGE_REPO } else { "olafimus/olivers-master-repo" }),
      [string]$Tag = $(if ($env:TAG) { $env:TAG } else { "latest" }),
      [string]$Platform = "",
      [switch]$Push)
# Nicht "Stop": Windows PowerShell 5.1 wertet sonst jede stderr-Zeile von docker (Fortschritt, Hinweise) als Fehler.
# Fehler werden über die Exit-Codes geprüft (Check).
$ErrorActionPreference = "Continue"
Set-Location (Join-Path $PSScriptRoot "..")
function Check { if ($LASTEXITCODE) { exit $LASTEXITCODE } }

$builder = "vochat-builder"
docker buildx inspect $builder *> $null
if ($LASTEXITCODE -ne 0) { docker buildx create --name $builder --driver docker-container; Check }

if ($Push) {
  $out = "--push"
  if (-not $Platform) { $Platform = "linux/amd64,linux/arm64" }
} else {
  $out = "--load"
  if (-not $Platform) { $Platform = "linux/amd64" }
  if ($Platform -like "*,*") { Write-Host "Mehrere Plattformen gehen nur mit -Push"; exit 1 }
}

# Steht in der App unter Profil -> App
$commit = "$(git rev-parse --short HEAD 2>$null)"

foreach ($app in "backend", "web", "caddy") {
  $dir = if ($app -eq "caddy") { "deploy/raspi/caddy" } else { $app }
  $t = @("-t", "${Repo}:vochat-$app-$Tag")
  if ($Tag -ne "latest") { $t += @("-t", "${Repo}:vochat-$app-latest") }
  Write-Host "==> ${Repo}:vochat-$app-$Tag ($Platform)"
  $a = if ($app -ne "caddy") { @("--build-arg", "APP_COMMIT=$commit") } else { @() }
  docker buildx build --builder $builder --platform $Platform $out -f "$dir/Dockerfile" @a @t .; Check
}
