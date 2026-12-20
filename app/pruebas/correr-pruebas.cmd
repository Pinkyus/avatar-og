@echo off
rem Pruebas de og: no llaman a Claude (no gastan la suscripcion) y escriben
rem solo en carpetas temporales. Doble clic para correrlas.
rem Las de Python cargan Whisper y usan el corpus de ~/.og/pruebas-corpus
rem (la primera vez lo genera con edge-tts: necesita internet).
setlocal
cd /d "%~dp0.."
set FALLO=0
set ELECTRON_RUN_AS_NODE=1
for %%P in (prueba-og prueba-despertar prueba-interrumpir prueba-llamada prueba-arranque prueba-tablero prueba-critico) do (
  "node_modules\electron\dist\electron.exe" pruebas\%%P.js || set FALLO=1
)
set ELECTRON_RUN_AS_NODE=
echo.
echo Python
"%LOCALAPPDATA%\Programs\Python\Python312\python.exe" -m unittest discover -s pruebas -p "prueba_*.py" || set FALLO=1
echo.
if "%FALLO%"=="0" (echo TODAS LAS PRUEBAS OK) else (echo HAY PRUEBAS QUE FALLAN)
if not defined OG_SIN_PAUSA pause
exit /b %FALLO%
