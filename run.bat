@echo off
REM EventEase Pro - start script (Windows)
cd /d "%~dp0"

echo Compiling Java backend...
if not exist out mkdir out
javac -d out src\com\eventease\*.java
if errorlevel 1 goto :error

echo Starting server on http://localhost:8080  (Ctrl+C to stop)
java -cp out com.eventease.Main 8080
goto :eof

:error
echo.
echo Compilation failed. Make sure a JDK 17+ is installed and on your PATH.
pause
