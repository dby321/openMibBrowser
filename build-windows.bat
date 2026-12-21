@echo off
call "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat"
cd /d E:\idea_workspace\mib-browser
npm run tauri build
exit /b %ERRORLEVEL%
