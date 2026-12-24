@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Analyse NBA
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js est absent. Installe la version LTS gratuite : https://nodejs.org
  pause
  exit /b 1
)
node -e "process.exit(Number(process.versions.node.split('.')[0]) < 20 ? 1 : 0)"
if errorlevel 1 (
  echo Node.js 20 ou plus est requis. Installe la version LTS gratuite : https://nodejs.org
  pause
  exit /b 1
)
node server\main.js --open
if errorlevel 1 pause
