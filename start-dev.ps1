# 一键并行启动 DeepResearch Wiki 前后端（Windows PowerShell）
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path

if (-not (Test-Path (Join-Path $Root ".env"))) {
    Write-Host "[提示] 未检测到 .env 文件，已自动从 .env.example 复制一份。请先编辑 .env 填入本机 MySQL 密码、Dify API Key 与大模型 API Key。" -ForegroundColor Yellow
    Copy-Item (Join-Path $Root ".env.example") (Join-Path $Root ".env")
}

Write-Host "正在启动 FastAPI 后端 (http://127.0.0.1:8000)..." -ForegroundColor Cyan
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$Root\backend'; uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload"

Write-Host "正在启动 React + Vite 前端 (http://localhost:5173)..." -ForegroundColor Green
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$Root\frontend'; pnpm dev"

Write-Host "启动指令已发出！稍等 3 秒后访问：http://localhost:5173" -ForegroundColor Green
