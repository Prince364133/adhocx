# ==============================================================================
# Sync Production Secrets to GitHub Repository (Prince364133/adhocx)
# Reads values securely from local .env.aws, .env.ec2, and .env
# ==============================================================================

$Repo = "Prince364133/adhocx"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectRoot = Resolve-Path (Join-Path $ScriptDir "..\..")
$KeyFile = Join-Path $ProjectRoot "adhocx-production-key.pem"
$Ec2EnvFile = Join-Path $ProjectRoot ".env.ec2"
$AwsEnvFile = Join-Path $ProjectRoot ".env.aws"
$EnvFile = Join-Path $ProjectRoot ".env"

Write-Host "Syncing Production Secrets to GitHub Repo: [$Repo]..." -ForegroundColor Cyan

function Get-EnvMap($path) {
    $map = @{}
    if (Test-Path $path) {
        Get-Content $path | ForEach-Object {
            $line = $_.Trim()
            if ($line -and -not $line.StartsWith("#") -and ($line -match '^([^=]+)=(.*)$')) {
                $k = $matches[1].Trim()
                $v = $matches[2].Trim()
                $map[$k] = $v
            }
        }
    }
    return $map
}

$awsMap = Get-EnvMap $AwsEnvFile
$ec2Map = Get-EnvMap $Ec2EnvFile
$envMap = Get-EnvMap $EnvFile

# 1. AWS IAM Credentials
$awsKeyId = if ($awsMap.AWS_ACCESS_KEY_ID) { $awsMap.AWS_ACCESS_KEY_ID } else { $env:AWS_ACCESS_KEY_ID }
$awsSecret = if ($awsMap.AWS_SECRET_ACCESS_KEY) { $awsMap.AWS_SECRET_ACCESS_KEY } else { $env:AWS_SECRET_ACCESS_KEY }
$awsRegion = if ($awsMap.AWS_REGION) { $awsMap.AWS_REGION } else { "ap-south-1" }

if ($awsKeyId -and $awsSecret) {
    Write-Host "Setting AWS Credentials..."
    gh secret set AWS_ACCESS_KEY_ID --body "$awsKeyId" --repo $Repo
    gh secret set AWS_SECRET_ACCESS_KEY --body "$awsSecret" --repo $Repo
    gh secret set AWS_REGION --body "$awsRegion" --repo $Repo
}

# 2. EC2 SSH Credentials
if (Test-Path $KeyFile) {
    Write-Host "Setting EC2 SSH Key..."
    $sshKeyContent = [System.IO.File]::ReadAllText($KeyFile)
    gh secret set EC2_SSH_KEY --body "$sshKeyContent" --repo $Repo
    gh secret set EC2_USERNAME --body "ubuntu" --repo $Repo
}

# 3. Read EC2 Public IP if available
if ($ec2Map.EC2_PUBLIC_IP) {
    $ec2Host = $ec2Map.EC2_PUBLIC_IP
    Write-Host "Setting EC2_HOST to $ec2Host..."
    gh secret set EC2_HOST --body "$ec2Host" --repo $Repo
}

# 4. Core Application Secrets (must come from .env; never fall back to hardcoded defaults)
Write-Host "Setting Database and Application Secrets..."
$pgUser = if ($envMap.POSTGRES_USER) { $envMap.POSTGRES_USER } else { $envMap.DB_USER }
$pgPass = if ($envMap.POSTGRES_PASSWORD) { $envMap.POSTGRES_PASSWORD } else { $envMap.DB_PASSWORD }
$pgDb = if ($envMap.POSTGRES_DB) { $envMap.POSTGRES_DB } else { $envMap.DB_NAME }
foreach ($req in @(@{k="POSTGRES_USER";v=$pgUser}, @{k="POSTGRES_PASSWORD";v=$pgPass}, @{k="POSTGRES_DB";v=$pgDb}, @{k="DATABASE_URL";v=$envMap.DATABASE_URL}, @{k="JWT_ACCESS_SECRET";v=$envMap.JWT_ACCESS_SECRET}, @{k="JWT_REFRESH_SECRET";v=$envMap.JWT_REFRESH_SECRET})) {
    if (-not $req.v) { throw "Missing required secret $($req.k) in .env" }
    gh secret set $req.k --body "$($req.v)" --repo $Repo
}

$redisUrl = if ($envMap.REDIS_URL) { $envMap.REDIS_URL } else { "redis://redis:6379" }
gh secret set REDIS_URL --body "$redisUrl" --repo $Repo
gh secret set REDIS_TLS --body "false" --repo $Repo

# 5. Third-Party Integrations
foreach ($key in @("RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET", "GEMINI_API_KEY", "R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET_NAME", "R2_ENDPOINT", "R2_PUBLIC_URL", "SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS", "SMTP_FROM_NAME", "SMTP_FROM_EMAIL", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_PROJECT_ID", "MSG91_AUTH_KEY", "MSG91_OTP_TEMPLATE_ID", "MSG91_SOS_TEMPLATE_ID", "MSG91_SENDER_ID", "MSG91_ENABLED", "GOOGLE_MAPS_API_KEY", "GOOGLE_MAPS_BROWSER_API_KEY", "FIREBASE_PROJECT_ID", "FIREBASE_CLIENT_EMAIL", "FIREBASE_PRIVATE_KEY", "SUPABASE_URL", "SUPABASE_ANON_KEY")) {
    if ($envMap[$key]) {
        $val = $envMap[$key]
        gh secret set $key --body "$val" --repo $Repo
    }
}

Write-Host "All GitHub Secrets successfully synced to repo." -ForegroundColor Green
