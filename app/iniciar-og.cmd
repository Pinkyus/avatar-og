@echo off
rem og: un solo comando. Prepara el oido y la voz (la primera vez descarga
rem los modelos), deja el arranque con Windows y abre og. Ver README.md.
setlocal
set "ELECTRON=%~dp0node_modules\electron\dist\electron.exe"
set ELECTRON_RUN_AS_NODE=1
"%ELECTRON%" "%~dp0lanzar.js"
set ELECTRON_RUN_AS_NODE=
start "" "%ELECTRON%" "%~dp0." %*
