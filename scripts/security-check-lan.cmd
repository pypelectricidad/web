@echo off
rem Corrida LAN del security-check (incluye PocketBase, n8n interno, pyp-pic).
rem Programar en Task Scheduler, p.ej. semanal lunes 09:00:
rem   schtasks /create /tn "PyP Security Check" /sc weekly /d MON /st 09:00 /tr "\"C:\Users\mevan\web\scripts\security-check-lan.cmd\""
cd /d %~dp0..
node scripts\security-check.mjs --lan --json security-report.json >> security-check.log 2>&1
