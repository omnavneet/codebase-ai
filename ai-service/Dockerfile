# syntax=docker/dockerfile:1

FROM python:3.11-slim AS build

ENV PIP_DISABLE_PIP_VERSION_CHECK=1 \
    HF_HOME=/opt/huggingface

WORKDIR /app
COPY requirements.txt .
RUN --mount=type=cache,target=/root/.cache/pip pip install --prefix=/install -r requirements.txt

# Preload the default 384-dimensional embedding model during image build.
RUN PYTHONPATH=/install/lib/python3.11/site-packages \
    /usr/local/bin/python -c "from sentence_transformers import SentenceTransformer; SentenceTransformer('all-MiniLM-L6-v2')"

FROM python:3.11-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    HF_HOME=/opt/huggingface \
    UPLOAD_DIR=/app/uploads

WORKDIR /app
RUN groupadd --gid 101 appgroup \
    && useradd --uid 100 --gid appgroup --system --create-home --shell /usr/sbin/nologin appuser \
    && mkdir -p /app/uploads \
    && chown appuser:appgroup /app /app/uploads

COPY --from=build /install /usr/local
COPY --from=build --chown=appuser:appgroup /opt/huggingface /opt/huggingface
COPY --chown=appuser:appgroup *.py ./

USER appuser
EXPOSE 8000
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
