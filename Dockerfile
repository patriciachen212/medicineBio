FROM python:3.10

# 設定工作目錄
WORKDIR /medicineBioDocker

# 複製 requirements.txt 並安裝 Python 套件
COPY requirements.txt /medicineBioDocker/
RUN pip install --upgrade pip && pip install -r /medicineBioDocker/requirements.txt

# 複製整個專案進 container
COPY . /medicineBioDocker/

# 啟動 Django 伺服器
CMD ["python", "manage.py", "runserver", "0.0.0.0:8040"]