import sys
import os
import django
import json
import pandas as pd
import numpy as np
import pandas as pd
from django.db import connection

# 設定 Django 環境
sys.path.append("/home/peian/medicinebio")
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'medicinebio.settings')
django.setup()

def read_table(table_name):
    with connection.cursor() as cursor:
        cursor.execute(f'SELECT * FROM "data"."{table_name}"')
        columns = [col[0] for col in cursor.description]
        rows = cursor.fetchall()
    return pd.DataFrame(rows, columns=columns)

def get_title():
    df = read_table('table0_study_info')
    target_vars = ['study_full_name', 'aurthorship', 'update_date']
    result = {}
    for var in target_vars:
        match = df.loc[df['VarName'] == var, 'VarLabel']
        result[var] = match.values[0] if not match.empty else None
    return result

def convert_for_json(obj):
    if isinstance(obj, (np.integer, np.int64, np.int32)):
        return int(obj)
    if isinstance(obj, (np.floating, np.float64, np.float32)):
        return float(obj)
    if isinstance(obj, pd.Timestamp):
        return obj.isoformat()
    return str(obj) 

def get_flow_data(study_period):
    df = read_table('table1_study_cohort')
    df = df[df['study_period'] == study_period]

    data = {
        "include": {"label": "", "details": []},
        "exclude": {"label": "", "details": []},
        "target": {"label": "", "details": []}
    }

    group_map = { "include": {}, "exclude": {}, "target": {} }

    def find_group(varname):
        '''根據 varname 判斷是哪個 group (include/exclude/target)'''
        for g in group_map.keys():
            if varname.startswith(g):
                return g
        return None

    def parse_suffix(varname, group):
        '''去掉 group 前綴，回傳後綴編號拆解為 list'''
        suffix = varname.replace(group, "").strip("_")
        parts = suffix.split("_") if suffix else []
        return suffix, parts

    def add_to_group(group, parts, label_text):
        '''把資料放進 group_map 對應層級'''
        try:
            top = int(parts[0])
        except (IndexError, ValueError):
            top = parts[0] if parts else varname

        if top not in group_map[group]:
            group_map[group][top] = { "label": "", "children": [] }

        if len(parts) > 1:
            group_map[group][top]["children"].append(f"• {label_text}")
        else:
            prefix = f"{top}. " if isinstance(top, int) else ""
            group_map[group][top]["label"] = f"{prefix}{label_text}"

    def assemble_result():
        '''將 group_map 資料轉成 data 結構'''
        for g in group_map.keys():
            for k in sorted(group_map[g].keys(), key=lambda x: (not isinstance(x, int), x)):
                item = group_map[g][k]
                if item["children"]:
                    data[g]["details"].append({
                        "label": item["label"],
                        "children": item["children"]
                    })
                else:
                    data[g]["details"].append(item["label"])

    for _, row in df.iterrows():
        varname = row['VarName']
        varlabel = row['VarLabel']
        numbers = row['Numbers']
        label_text = f"{varlabel} (n={numbers})"

        group = find_group(varname)
        if not group:
            continue

        suffix, parts = parse_suffix(varname, group)

        if not suffix or suffix == "all":
            data[group]["label"] = label_text
            continue

        add_to_group(group, parts, label_text)

    assemble_result()

    print(json.dumps(data, indent=2, ensure_ascii=False))
    return data

def get_chart_data(variable, study_period):
    """
    mode: 'pie' -> 取 total_number 畫圓餅圖
          'age_bar' -> 取年齡資料畫柱狀圖
          'year_bar' -> 取年度資料畫柱狀圖
    """
    df = read_table('table2_characteristics')
    df = df[df['study_period'] == study_period]

    def get_var_map():
        """從 coding_table 動態生成 VAR_MAP，排除 study_period"""
        df_coding = read_table('coding_table')
        unique_vars = df_coding['Variable'].unique()
        var_map = {}

        for var in unique_vars:
            if var != 'study_period':
                var_map[var.lower()] = var 

        var_map['exposure'] = 'Exposure'
        var_map['ascvd_history'] = 'hx_ASCVD'
        return var_map

    def get_label(variable):
        df_coding = read_table('coding_table')
        df_coding = df_coding[df_coding['Variable'] == variable]
        return {row['Code']: row['Label'] for _, row in df_coding.iterrows()}

    VAR_MAP = get_var_map()
    col_name = VAR_MAP.get(variable.lower())

    label_mapping = get_label(col_name)

    result = {
        "pie": [],
        "age_bar": [],
        "year_bar": []
    }

    # === PIE 資料 ===
    df_pie = df[df['VarName'] == 'total_number']

    all_variables = [v for v in VAR_MAP.values() if v != 'Exposure']
    
    if variable.lower() == "exposure":
        row = df_pie[(df_pie['Sex'] == 0) & (df_pie['age_group'] == 0) & (df_pie['hx_ASCVD'] == 0)].iloc[0]
        result["pie"] = [
            {"label": "Exposure", "count": row['Exposure']},
            {"label": "None Exposure", "count": row['None_exposure']}
        ]
    else:
        for col in all_variables:
            if col == col_name:
                df_pie = df_pie[df_pie[col] != 0]
            else:
                df_pie = df_pie[df_pie[col] == 0]

        for _, row in df_pie.iterrows():
            code = row[col_name]
            label = label_mapping.get(code, f"{col_name} = {code}")
            count = row.get("ALL", 0)
            result["pie"].append({"label": label, "count": count})

    # 共用的 bar 邏輯 function
    def build_bar_data(df_bar, target):
        bars_result = []
        for col in all_variables:
            if col == col_name:
                df_bar = df_bar[df_bar[col] != 0]
            else:
                df_bar = df_bar[df_bar[col] == 0]

        def sort_key(x):
            if target == 'age':
                return int(x[3:].split('to')[0]) if 'to' in x else 999
            elif target == 'year':
                return int(x.split('_')[-1])  # e.g., index_year_2020 -> 2020
            return x

        if variable.lower() == "exposure":
            # Exposure 特例處理
            for varname in sorted(df_bar['VarName'].unique(), key=sort_key):
                group_df = df_bar[df_bar['VarName'] == varname]
                row = group_df.iloc[0]
                bars = [
                    {"label": "Exposure", "count": row['Exposure']},
                    {"label": "None Exposure", "count": row['None_exposure']}
                ]
                bars_result.append({
                    f"{target}_group": varname,
                    "bars": bars
                })
        else:
            # 一般邏輯
            for col in all_variables:
                if col == col_name:
                    df_bar = df_bar[df_bar[col] != 0]
                else:
                    df_bar = df_bar[df_bar[col] == 0]

            for varname in sorted(df_bar['VarName'].unique(), key=sort_key):
                group_df = df_bar[df_bar['VarName'] == varname]
                bars = []
                codes = group_df[col_name].unique()

                for code in codes:
                    row = group_df[group_df[col_name] == code].iloc[0]
                    label = label_mapping.get(code, f"{col_name} = {code}")
                    count = row.get("ALL", 0)
                    bars.append({"label": label, "count": count})

                bars_result.append({
                    f"{target}_group": varname,
                    "bars": bars
                })

        return bars_result

    # 年齡分佈柱狀圖
    df_age = df[df['VarName'].str.startswith('age')]
    result["age_bar"] = build_bar_data(df_age, target='age')

    # 年度分佈柱狀圖
    df_year = df[df['VarName'].str.startswith('index_year')]
    result["year_bar"] = build_bar_data(df_year, target='year')

    return result

if __name__ == '__main__':
    
    # 測試：根據 study_period 取 0 或 1 的資料
    study_period = int(input("請輸入 study_period (0 或 1): ").strip())

    # title = get_title()
    # print("Title Info:")
    # print(json.dumps(title, indent=2, ensure_ascii=False))

    # print("\nFlow Data:")
    # get_flow_data(study_period)

    print("\n可選變項：sex, age_group, ascvd_history, exposure")
    variable = input("請輸入要查詢的變項：").strip() 
    chart_data = get_chart_data(variable, study_period)
    with open("result.json", "w", encoding="utf-8") as f:
        json.dump(chart_data, f, ensure_ascii=False, indent=2, default=convert_for_json)