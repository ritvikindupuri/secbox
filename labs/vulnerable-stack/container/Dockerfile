# Intentionally unhardened Dockerfile for container-sec agent remediation benchmark.
FROM python:3.11

WORKDIR /app
COPY . /app

# Running as root with no pinned versions or healthcheck
RUN pip install flask requests

EXPOSE 5000
CMD ["python3", "-m", "http.server", "5000"]
