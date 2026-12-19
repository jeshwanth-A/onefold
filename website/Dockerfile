FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY backendserver.py .
COPY static ./static
CMD ["sh", "-c", "uvicorn backendserver:app --host 0.0.0.0 --port ${PORT:-8667}"]
