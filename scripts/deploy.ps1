param(
  [string]$SshKeyPath,
  [switch]$IncludeApi,
  [switch]$IncludeHtaccess,
  [switch]$IncludeGuide
)

$ErrorActionPreference = "Stop"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
if ([string]::IsNullOrWhiteSpace($SshKeyPath)) {
  $SshKeyPath = Join-Path $RepoRoot "ssh-access\ssh_key.pem"
}
if (-not (Test-Path $SshKeyPath)) {
  throw "SSH key file not found at: $SshKeyPath"
}

# Ensure Windows OpenSSH accepts the private key permissions on a new machine
icacls $SshKeyPath /inheritance:r /grant:r "${env:USERNAME}:(R)" | Out-Null

$SshHost = "u679710939@82.112.239.146"
$SshPort = "65002"
$RemoteRoot = "~/domains/blisscrm.voxorbit.in/public_html"
$TmpTar = Join-Path ([System.IO.Path]::GetTempPath()) "bliss_dist_deploy.tar.gz"

Push-Location $RepoRoot
try {
  Write-Host "1. Running TypeScript check (npm run lint)..." -ForegroundColor Cyan
  npm run lint
  if ($LASTEXITCODE -ne 0) { throw "TypeScript check failed." }

  Write-Host "2. Building production bundle (npm run build)..." -ForegroundColor Cyan
  npm run build
  if ($LASTEXITCODE -ne 0) { throw "Vite build failed." }

  Write-Host "3. Packaging dist/..." -ForegroundColor Cyan
  if (Test-Path $TmpTar) { Remove-Item -Force $TmpTar }
  tar -czf $TmpTar -C (Join-Path $RepoRoot "dist") .
  if ($LASTEXITCODE -ne 0) { throw "Failed to archive dist/." }

  if ($IncludeHtaccess) {
    Write-Host "4a. Uploading .htaccess..." -ForegroundColor Cyan
    scp -i $SshKeyPath -o IdentitiesOnly=yes -P $SshPort -o BatchMode=yes -o ConnectTimeout=10 -o ServerAliveInterval=5 `
      (Join-Path $RepoRoot "php-api\public.htaccess") "${SshHost}:${RemoteRoot}/.htaccess"
    if ($LASTEXITCODE -ne 0) { throw "Failed to upload .htaccess." }
  }

  if ($IncludeApi) {
    Write-Host "4b. Uploading php-api/index.php..." -ForegroundColor Cyan
    scp -i $SshKeyPath -o IdentitiesOnly=yes -P $SshPort -o BatchMode=yes -o ConnectTimeout=10 -o ServerAliveInterval=5 `
      (Join-Path $RepoRoot "php-api\index.php") "${SshHost}:${RemoteRoot}/api/index.php"
    if ($LASTEXITCODE -ne 0) { throw "Failed to upload api/index.php." }
  }

  Write-Host "4c. Uploading frontend bundle..." -ForegroundColor Cyan
  scp -i $SshKeyPath -o IdentitiesOnly=yes -P $SshPort -o BatchMode=yes -o ConnectTimeout=10 -o ServerAliveInterval=5 `
    $TmpTar "${SshHost}:~/bliss_dist_deploy.tar.gz"
  if ($LASTEXITCODE -ne 0) { throw "Failed to upload dist archive." }

  Write-Host "5. Extracting on server & fixing permissions..." -ForegroundColor Cyan
  $remoteCmd = "rm -rf $RemoteRoot/assets $RemoteRoot/sw.js && tar -xzf ~/bliss_dist_deploy.tar.gz -C $RemoteRoot/ && rm -f ~/bliss_dist_deploy.tar.gz && chmod 755 $RemoteRoot/assets && chmod 644 $RemoteRoot/assets/* && php -l $RemoteRoot/api/index.php"
  ssh -i $SshKeyPath -o IdentitiesOnly=yes -p $SshPort -o BatchMode=yes -o ConnectTimeout=10 $SshHost $remoteCmd
  if ($LASTEXITCODE -ne 0) { throw "Remote extraction/check failed." }

  if ($IncludeGuide) {
    Write-Host "6. Uploading Client User Guide & screenshots..." -ForegroundColor Cyan
    $GuideTar = Join-Path ([System.IO.Path]::GetTempPath()) "bliss_guide_deploy.tar.gz"
    if (Test-Path $GuideTar) { Remove-Item -Force $GuideTar }
    tar -czf $GuideTar -C (Join-Path $RepoRoot "docs") screenshots Bliss_CRM_User_Guide.pdf
    scp -i $SshKeyPath -o IdentitiesOnly=yes -P $SshPort -o BatchMode=yes -o ConnectTimeout=10 -o ServerAliveInterval=5 `
      (Join-Path $RepoRoot "docs\Bliss_CRM_User_Guide.html") "${SshHost}:${RemoteRoot}/how-to-use.html"
    scp -i $SshKeyPath -o IdentitiesOnly=yes -P $SshPort -o BatchMode=yes -o ConnectTimeout=10 -o ServerAliveInterval=5 `
      $GuideTar "${SshHost}:~/bliss_guide_deploy.tar.gz"
    ssh -i $SshKeyPath -o IdentitiesOnly=yes -p $SshPort -o BatchMode=yes -o ConnectTimeout=10 $SshHost `
      "tar -xzf ~/bliss_guide_deploy.tar.gz -C $RemoteRoot/ && rm -f ~/bliss_guide_deploy.tar.gz && chmod 755 $RemoteRoot/screenshots && chmod 644 $RemoteRoot/screenshots/* $RemoteRoot/how-to-use.html $RemoteRoot/Bliss_CRM_User_Guide.pdf"
    if (Test-Path $GuideTar) { Remove-Item -Force $GuideTar }
  }

  Write-Host "7. Verifying live endpoints..." -ForegroundColor Cyan
  $health = Invoke-WebRequest -Uri "https://blisscrm.voxorbit.in/api/health" -UseBasicParsing
  Write-Host "Health: $($health.StatusCode) $($health.Content)" -ForegroundColor Green
  $sw = Invoke-WebRequest -Uri "https://blisscrm.voxorbit.in/sw-v2.js" -Method Head -UseBasicParsing
  Write-Host "SW Cache-Control: $($sw.Headers['Cache-Control'])" -ForegroundColor Green
}
finally {
  if (Test-Path $TmpTar) { Remove-Item -Force $TmpTar }
  Pop-Location
}
