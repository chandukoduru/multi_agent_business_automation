@echo off
cd frontend
if not exist .env copy .env.example .env
npm install
npm run dev
pause
