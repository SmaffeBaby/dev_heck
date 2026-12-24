import os
import re
import time
from pathlib import Path


def server_memory():
    text = Path('/proc/meminfo').read_text()
    memory = {key: int(value) * 1024 for key, value in re.findall(r'^(MemTotal|MemAvailable):\s+(\d+)', text, re.M)}
    return {'totalBytes': memory['MemTotal'], 'usedBytes': memory['MemTotal'] - memory['MemAvailable']}


def cpu_info():
    # A guest sees vCPUs. Some hypervisors expose only the nominal clock.
    try:
        info = Path('/proc/cpuinfo').read_text(errors='replace')
    except OSError:
        info = ''
    cores = len(re.findall(r'(?m)^processor\s*:', info)) or os.cpu_count()
    mhz = [float(value) for value in re.findall(r'(?m)^cpu MHz\s*:\s*([0-9]+(?:\.[0-9]+)?)', info)
           if float(value) > 0]
    return {'cores': cores, 'frequencyMHz': round(sum(mhz) / len(mhz)) if mhz else None}


def cpu_times():
    with open('/proc/stat') as stat:
        fields = stat.readline().split()
    if fields[0] != 'cpu' or len(fields) < 9:
        raise ValueError('CPU counters are unavailable')
    counters = [int(value) for value in fields[1:9]]
    return sum(counters), counters[3] + counters[4]


def cpu_percent():
    try:
        total, idle = cpu_times()
        time.sleep(0.6)
        next_total, next_idle = cpu_times()
        elapsed = next_total - total
        if elapsed <= 0:
            return None
        busy = 1 - (next_idle - idle) / elapsed
        return round(max(0, min(1, busy)) * 100, 1)
    except (OSError, ValueError, IndexError):
        return None


def machine_metrics():
    return {'memory': server_memory(), 'cpuPercent': cpu_percent()}


def history_metrics():
    # The collector keeps the previous reading, so the VM needs no state or sleep.
    try:
        total, idle = cpu_times()
        counters = {'total': total, 'idle': idle, 'boot': Path('/proc/sys/kernel/random/boot_id').read_text().strip()}
    except (OSError, ValueError, IndexError):
        return machine_metrics()
    return {'memory': server_memory(), 'cpuCounters': counters}
