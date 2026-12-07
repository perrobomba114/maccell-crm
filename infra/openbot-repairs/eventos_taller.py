from datetime import datetime
from zoneinfo import ZoneInfo

ZONA = ZoneInfo("America/Argentina/San_Luis")

BANDEJA = "file:/data/maccell-repairs/events.sqlite3?mode=ro"

SUCURSALES = {
    "cmj0ewq7l0002touv96f57pdc": "8 BIT ACCESORIOS",
    "cmj0eutuw0000touvx2hom5fb": "MACCELL 1",
    "cmj0cgvkr0000fluvglfruv3d": "MACCELL 2",
    "cmj0ew1480001touvyujk8jy5": "MACCELL 3",
}

def instante(valor):
    fecha = datetime.fromisoformat(valor.replace("Z", "+00:00"))
    return fecha.replace(tzinfo=ZONA) if fecha.tzinfo is None else fecha

def local(fecha):
    return fecha.astimezone(ZONA).isoformat(timespec="seconds")
