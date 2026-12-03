@echo off
chcp 65001 >nul
rem يبني تطبيق الأندرويد على ويندوز (يحتاج Android Studio منصّب)
cd /d "%~dp0android"
if "%ANDROID_HOME%"=="" set "ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk"
if not exist "%ANDROID_HOME%" (
  echo ما لگيت Android SDK. افتح Android Studio مرة وحدة حتى ينصّبه، وبعدين شغّل هذا الملف.
  pause
  exit /b 1
)
if "%JAVA_HOME%"=="" if exist "%ProgramFiles%\Android\Android Studio\jbr" set "JAVA_HOME=%ProgramFiles%\Android\Android Studio\jbr"
echo sdk.dir=%ANDROID_HOME:\=\\%> local.properties
call gradlew.bat assembleDebug
if errorlevel 1 (
  echo صار خطأ بالبناء — انسخ الرسالة اللي فوك ودزها لـ Claude
  pause
  exit /b 1
)
copy /y app\build\outputs\apk\debug\app-debug.apk "%~dp0..\almasar-android.apk" >nul
echo.
echo ✓ التطبيق جاهز: almasar-android.apk (بمجلد almasar)
pause
