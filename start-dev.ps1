# 一键启动 DeepResearch Wiki 全栈环境（Milvus + Ollama + FastAPI + React）
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path

if (-not (Test-Path (Join-Path $Root ".env"))) {
    Write-Host "[提示] 未检测到 .env，已自动从 .env.example 复制。请先填入 MySQL / Dify / LLM 凭据。" -ForegroundColor Yellow
    Copy-Item (Join-Path $Root ".env.example") (Join-Path $Root ".env")
}

# 1. 确保本机 Docker Milvus Standalone 已启动
$MilvusCompose = Join-Path $Root "docker\milvus\docker-compose.yml"
if ((Test-Path $MilvusCompose) -and (Get-Command docker -ErrorAction SilentlyContinue)) {
    Write-Host "检查并拉起 Docker Milvus Standalone (19530)..." -ForegroundColor DarkCyan
    Push-Location (Split-Path -Parent $MilvusCompose)
    docker compose up -d | Out-Null
    Pop-Location
}

# 2. 确保本机 Ollama Embedding 服务已监听 11434
$OllamaPort = Get-NetTCPConnection -LocalPort 11434 -State Listen -ErrorAction SilentlyContinue
if (-not $OllamaPort -and (Get-Command ollama -ErrorAction SilentlyContinue)) {
    Write-Host "启动本机 Ollama Embedding 服务 (127.0.0.1:11434)..." -ForegroundColor Magenta
    Start-Process powershell -WindowStyle Minimized -ArgumentList "-NoExit", "-Command", "ollama serve"
}

Write-Host "启动 FastAPI 后端 (http://127.0.0.1:8000)..." -ForegroundColor Cyan
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$Root\backend'; uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload"

Write-Host "启动 React + Vite 前端 (http://localhost:5173)..." -ForegroundColor Green
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$Root\frontend'; pnpm dev"

Write-Host "全部服务启动指令已发出！稍等 3 秒后访问：http://localhost:5173" -ForegroundColor Green
