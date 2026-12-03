@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist node_modules call npm install
if not exist data\almasar.sqlite call npm run seed
start "" http://localhost:3000
npm start
pause
