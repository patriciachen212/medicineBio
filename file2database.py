import pandas as pd
from sqlalchemy import create_engine
import psycopg2

# 資料庫連線參數
db_config = {
    "dbname": "drugbio",
    "user": "sgoiiyuan",
    "password": "624001479",
    "host": "140.116.214.140",
    "port": "5432",
}

# 建立 psycopg2 連線（用來設定 schema）
conn = psycopg2.connect(**db_config)
print("✅ Connect database successful!")

cursor = conn.cursor()
cursor.execute('SET search_path TO data_20260130')
conn.commit()

# 建立 SQLAlchemy engine（pandas 用來寫入 DB）
engine = create_engine(
    f"postgresql+psycopg2://{db_config['user']}:{db_config['password']}@{db_config['host']}:{db_config['port']}/{db_config['dbname']}",
    connect_args={"options": "-c search_path=data_20260130"}
)

# 多工作表讀取 + 寫入
excel_path = "data/Visualization_dummy_data_20260130.xlsx"
# excel_path = "data/Coding_table.xlsx"
sheets = pd.ExcelFile(excel_path).sheet_names

for sheet in sheets:
    df = pd.read_excel(excel_path, sheet_name=sheet)
    table_name = sheet.lower().replace(" ", "_")
    
    # 匯入資料表
    df.to_sql(table_name, con=engine, if_exists="replace", index=False)
    print(f"✅ 匯入 {sheet} → 資料表 {table_name}")

# 關閉連線
cursor.close()
conn.close()
print("✅ All done, connection closed.")
