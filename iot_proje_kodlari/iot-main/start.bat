@echo off
chcp 65001 >nul
echo ========================================
echo   Smart Shoe Web Uygulamasi
echo   Baslatiliyor...
echo ========================================
echo.

REM Check if virtual environment exists
if not exist "venv\" (
    echo [1/3] Sanal ortam olusturuluyor...
    python -m venv venv
    echo.
)

REM Activate virtual environment
echo [2/3] Sanal ortam aktiflestiriliyor...
call venv\Scripts\activate.bat

REM Install/update requirements
echo [3/3] Gereksinimler kontrol ediliyor...
pip install -r requirements.txt --quiet >nul 2>&1

echo.
echo ========================================
echo   Uygulama baslatiliyor...
echo ========================================
echo.
echo   Tarayicida su adrese gidin:
echo   http://localhost:5000
echo.
echo   Durdurmak icin: Ctrl + C
echo ========================================
echo.

python app.py

pause

