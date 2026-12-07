FROM python:3.12-slim
WORKDIR /opt/cofate
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt && useradd --create-home simulation
COPY backend backend
COPY frontend/public/assets/dormitory-navigation.json frontend/public/assets/dormitory-navigation.json
COPY frontend/public/assets/v6/registry.json frontend/public/assets/v6/registry.json
COPY frontend/public/assets/v6/*.nav.json frontend/public/assets/v6/
COPY frontend/public/assets/v6/plans/*.nav.json frontend/public/assets/v6/plans/
USER simulation
CMD ["python","-m","backend.worker"]
