@echo off
echo Starting CG FPO ^& APU FastAPI Backend...
echo API docs: http://localhost:8000/docs
echo.
"C:\Users\hp\AppData\Local\Programs\Python\Python312\python.exe" -m uvicorn main:app --host 0.0.0.0 --port 8000 --reload
pause

