@echo off
chcp 65001 >nul
cd /d "%~dp0"
start "AutoSGS 本机控制台" /min node tools\workbench-control.js --open
