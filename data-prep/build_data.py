from pathlib import Path
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
OUT = ROOT / "data"


def clean_ids(df, column):
    df = df.copy()
    df["School ID"] = pd.to_numeric(df[column], errors="coerce")
    df = df.dropna(subset=["School ID"])
    df["School ID"] = df["School ID"].astype(int)
    return df


# ELA growth: all students, 2023-24, ELA only
api = pd.read_csv(RAW / "API_StudentGrowth_SY2024_Present.csv")
api = api[(api["Student Group"] == "All Students") & (api["School Year"] == "2023-2024")].copy()
api["Metric"] = api["Metric"].str.replace("Student Growth", "").str.strip()
api = clean_ids(api[api["Metric"] == "ELA"], "School Code")
ela = api[["School ID", "EffectSize"]].rename(columns={"EffectSize": "ela_growth"})

# Chronic absenteeism: all students, 2023-24
absence = pd.read_csv(RAW / "Chronic_Absence_SY2022_Present.csv")
absence = absence[(absence["Category"] == "ALL") & (absence["School Year"] == "2023-2024")]
absence = clean_ids(absence, "School Code")
ca = absence[["School ID", "Chronic Absence Rate (%)"]].rename(
    columns={"Chronic Absence Rate (%)": "chronic_absenteeism"})

# 5Essentials: average of the five essentials' 2024 scores
files = ["Ambitious Instruction", "Collaborative Teachers", "Effective Leaders",
         "Involved Families", "Supportive Environment"]
fiveE = None
for name in files:
    one = clean_ids(pd.read_csv(RAW / "5Essentials" / f"{name}.csv"), "School ID")
    one = one[["School ID", "2024 Score"]].rename(columns={"2024 Score": name})
    fiveE = one if fiveE is None else fiveE.merge(one, on="School ID")
fiveE["avg_5essentials"] = fiveE[files].mean(axis=1, skipna=False)
fiveE = fiveE[["School ID", "avg_5essentials"]]

# School list: name and community area for each school
school_list = clean_ids(pd.read_csv(RAW / "demographics_2026-27.csv"), "School ID")
school_list = school_list[["School ID", "School Name", "Community Area"]].rename(
    columns={"Community Area": "community"})

# One row per school
schools = (school_list
           .merge(fiveE, on="School ID", how="left")
           .merge(ela, on="School ID", how="left")
           .merge(ca, on="School ID", how="left"))
schools["community"] = schools["community"].str.strip().str.upper()

# One row per community area, built from the school table
areas = (schools.groupby("community")
         .agg(school_count=("School ID", "count"),
              ela_growth=("ela_growth", "mean"),
              avg_5essentials=("avg_5essentials", "mean"),
              chronic_absenteeism=("chronic_absenteeism", "mean"))
         .reset_index())

schools.to_csv(OUT / "school_metrics.csv", index=False)
areas.to_csv(OUT / "community_metrics.csv", index=False)
print(len(schools), "schools,", len(areas), "community areas")
