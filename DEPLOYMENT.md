# AutoQA Deployment & Production Guide

This guide details independent deployment configurations for the AutoQA platform.

---

## 1. Local Production Deployment (Single Node)

### Step 1: Install Dependencies & Build Frontend
```bash
npm install
npm --prefix client install
npm --prefix client run build
```

### Step 2: Configure Environment
Copy `.env.example` to `.env` and set your variables:
```bash
cp .env.example .env
```

### Step 3: Start Unified Production Server
```bash
npm start
```
The server will start on port `5000` (serving both the Express API and the pre-built React frontend). Open:
```
http://localhost:5000
```

---

## 2. Docker Deployment

### Run with Docker Compose
```bash
docker-compose up --build -d
```
Access the application at `http://localhost:5000`.

### Standalone Docker Build
```bash
docker build -t autoqa:latest .
docker run -p 5000:5000 -e PORT=5000 -e GEMINI_API_KEY="your-key" autoqa:latest
```
