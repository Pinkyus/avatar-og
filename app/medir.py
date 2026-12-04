"""Mide cuanto consume el monito (todos los procesos electron.exe) durante unos segundos."""
import sys
import time

import psutil

seg = float(sys.argv[1]) if len(sys.argv) > 1 else 10
ps = [p for p in psutil.process_iter(["name"]) if p.info["name"] == "electron.exe"]
for p in ps:
    p.cpu_percent()
time.sleep(seg)
cpu = sum(p.cpu_percent() for p in ps)
ram = sum(p.memory_info().rss for p in ps) / 2**20
n = psutil.cpu_count()
print(f"procesos: {len(ps)}")
print(f"CPU: {cpu / n:.1f}% del total ({cpu:.1f}% de un nucleo, {n} nucleos)")
print(f"RAM: {ram:.0f} MB de {psutil.virtual_memory().total / 2**30:.1f} GB")
