import json
import re
import sys
from pathlib import Path

sys.path.insert(0, '/data/OpenBot/Agents/agent-9c20a0ab-84dc-4223-8fbd-a6c96071bbac/.crm-driver')
from pg8000 import dbapi

request = json.load(sys.stdin)
params = request.get('params', [])
arguments = []
def parameter(match):
    arguments.append(params[int(match[1]) - 1])
    return '%s'

sql = re.sub(r'\$([1-9]\d*)', parameter, request['sql'])
key = Path('/data/.config/OpenBot/agent-api-keys/.vault/agent-f2b73632-ee71-4473-adf3-2d6c23328a0d/MACCELL_CRM_PASSWORD')
conn = dbapi.connect(host='maccell-crm-maccell-buietn', port=5432, database='maccell', user='maccell_ia_lectura', password=key.read_text().strip(), timeout=30)
try:
    cur = conn.cursor()
    cur.execute('SET TRANSACTION READ ONLY')
    cur.execute(sql, arguments)
    columns = [d[0] for d in cur.description]
    print(json.dumps({'rows': [dict(zip(columns, row)) for row in cur.fetchall()]}, default=str))
finally:
    conn.rollback()
    conn.close()
