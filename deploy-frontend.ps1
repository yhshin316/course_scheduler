# deploy-frontend.ps1 (place inside course_scheduler)
$ErrorActionPreference = "Stop"

$ProjectDir = $PSScriptRoot
$DockerfilePath = Join-Path $ProjectDir "Dockerfile"

$ProjectId = "coursescheduler-515701"
$Region = "us-central1"
$ServiceName = "course-scheduler"
$RepoName = "schedulespark"
$ImageUri = "$Region-docker.pkg.dev/$ProjectId/$RepoName/${ServiceName}:latest"

$ApiBaseUrl = "https://schedulespark-api-463732376341.us-central1.run.app"
$GoogleClientId = "463732376341-rmlq0l83v6vhfqdo815vnrkpckcv7g3n.apps.googleusercontent.com"

gcloud config set project $ProjectId
gcloud auth configure-docker "$Region-docker.pkg.dev" --quiet

docker build --platform linux/amd64 -f $DockerfilePath `
  --build-arg "VITE_API_BASE_URL=$ApiBaseUrl" `
  --build-arg "VITE_GOOGLE_CLIENT_ID=$GoogleClientId" `
  -t $ImageUri $ProjectDir
docker push $ImageUri

gcloud run deploy $ServiceName `
  --image=$ImageUri `
  --region=$Region `
  --platform=managed `
  --allow-unauthenticated `
  --port=8080

Write-Output "Frontend deployed at: https://course-scheduler-463732376341.us-central1.run.app"