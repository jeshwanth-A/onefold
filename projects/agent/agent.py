import subprocess 
from model import ask
import json 
import base64
import time
import psycopg
from psycopg.rows import dict_row
from prompt import prompt
from config import model,effort,vm_port,vm_key,vm_user,vm_host,agent_url,system_url,max_context_size

def get_lastid(tablenames):
    ids = [] 
    try : 
        with psycopg.connect(agent_url,row_factory=dict_row) as conn :
            for i in tablenames :
                response = conn.execute(
                    f"SELECT COALESCE(MAX(id), 0) AS id from {i}"
                ).fetchone()
                ids.append(response["id"])
    except psycopg.Error as e :
        return f"SQL Error: {e}"
    return ids

def idchecks(tablenames,lastids,newids):
    passes = [] 
    for i in range(len(newids)):
        if newids[i] > lastids[i]:
             passes.append(tablenames[i])
    return passes

def record(author:str, content:str):
    with psycopg.connect(system_url) as conn : 
        conn.execute(
            "insert into activity (author,content) values (%s,%s)",
            (author,content)
        )

def fetch(command:str):
    try : 
        with psycopg.connect(agent_url,row_factory=dict_row) as conn : 
            return conn.execute(command).fetchall() 
    except psycopg.Error as e :
            return f"SQL Error: {e}"

def save_to_handoff(author:str,message:str):
    with psycopg.connect(system_url) as conn : 
        conn.execute(
            "insert into handoff (author,content) values (%s,%s)",
            (author,message)
        )

def save_to_maintainer(author:str,message:str):
    with psycopg.connect(system_url) as conn : 
        conn.execute(
            "insert into maintainer (author,content) values (%s,%s)",
            (author,message)
        )

def save_to_discussions(message:str,parent_id:int|None=None):
    with psycopg.connect(system_url) as conn : 
        conn.execute(
            "insert into discussions (parent_id,user_id,user_name,message) values (%s,%s,%s,%s)",
            (parent_id,1,"agent",message)
        )

def sync_onefold():
    repo = "https://github.com/jeshwanth-A/onefold.git"
    command = f"""
    (test -d ~/source/.git || git clone -q --no-checkout {repo} ~/source) &&
    cd ~/source &&
    git sparse-checkout set --no-cone '/projects/agent/' &&
    git fetch -q origin main &&
    git reset --hard -q FETCH_HEAD &&
    git clean -fdqx &&
    git rev-parse --short HEAD
"""

    response = subprocess.run([
        "ssh","-i",str(vm_key),"-p",vm_port, f"{vm_user}@{vm_host}", command], 
        capture_output = True, text = True,check = True)
    commit = response.stdout.strip()
    record("system",f"Git {commit} synced to VM")
    print(f"\ngit done")

def vming(command : str):
    response = subprocess.run([
        "ssh","-i",str(vm_key),"-p",vm_port, f"{vm_user}@{vm_host}", command], 
        capture_output = True  
    )
    raw = response.stdout
    
    if raw.startswith(b"\x89PNG\r\n\x1a\n"):
        encoded = base64.b64encode(raw).decode("ascii")
        return encoded, f"returncode:{response.returncode}\nstdout:screenshot captured\nstderr:{response.stderr}" 
    else :  
        return None, f"returncode:{response.returncode}\nstdout:{response.stdout}\nstderr:{response.stderr}" 

def talky():
    mem = "" 
    sys_prompt = prompt 
    encoded = None 
    safety_buffer = 50_000
    limit = max_context_size - safety_buffer
    while True : 
        context_size = (len(sys_prompt) + len(mem)) // 4
        if context_size > limit:
            count = 0 
            while True : 
                count += 1 
                mem = ask(f"summarise this as context_size {context_size} > {limit}",mem,model,"low",None)
                context_size = (len(sys_prompt) + len(mem)) // 4
                if context_size < limit:
                    break
                else:
                    if count >= 3 : 
                        mem = mem[-50_000:]
                        context_size = (len(sys_prompt) + len(mem)) // 4
                        break
        user_input = f"context_size: ~{context_size} / {limit} tokens\n{mem}"
        model_output = ask(sys_prompt,user_input,model,effort,encoded)
        response = json.loads(model_output)
        encoded = None
        record("agent",model_output)
        mem += f"agent {response}"
        if response["type"] == "command": 
            encoded, output = vming(response["command"])
            record("system",output)
            mem+= f"System: {output}" 
        elif response["type"] == "database":
            execute = fetch(response["command"])
            record("system",str(execute))
            mem += f"System: {execute}"
        elif response["type"] == "memory":
            command = (response.get("command") or "").strip() 
            text = (response.get("text") or "").strip()
            parts = []
            if command : 
                result = fetch(response["command"])
                record("system",str(result))
                if isinstance(result, str):  
                    mem += f"result {str(result)}"
                    continue
                if result : 
                    parts.append(str(result))
            if text : 
                parts.append(text)
            if parts : 
                mem = " ".join(parts)
        elif response["type"] == "handoff":
            save_to_handoff("agent",str(response["message"]))
        elif response["type"] == "respond":
            save_to_maintainer("agent",str(response["message"]))
        elif response["type"] == "stop":
            break
        elif response["type"] == "discussions":
            parent_id = response["parent_id"]
            pid = None if parent_id in (None, "", "null", "NULL") else int(parent_id)
            save_to_discussions(str(response["response"]),pid)
        elif response["type"] in ("trigger","triggermixwait"):
            tablenames = [t.strip() for t in response["tablenames"].split(",") if t.strip()]
            if not tablenames:
                record("system","no tablenames found")
                mem += f"no tablenames found"
                continue
            """
            lastids = get_lastid(tablenames)
            if isinstance(lastids, str):
                record("system",str(lastids))
                mem += f"error {lastids}"
                continue
            """
            try:
                lastids = [int(t.strip()) for t in response.get("lastids","").split(",") if t.strip()]
            except ValueError:
                record("system", "lastids must be integers")
                mem += "lastids must be integers"
                continue            
            if not lastids : 
                record("system","no lastids found")
                mem += f"no lastids found"
                continue
            if len(lastids) != len(tablenames):
                record("system",f"count of lastids is {len(lastids)} whereas len of tablenames is {len(tablenames)}")
                mem += f"count of lastids is {len(lastids)} whereas len of tablenames is {len(tablenames)}"
                continue
            full_time = 0 
            while True:
                if response["type"] == "triggermixwait":
                    timer = int(response["time"])
                    if timer < 0:
                        record("system","enter a positive time")
                        mem += f"enter a positive time"
                        break
                    if full_time >= timer :
                        record("system",f"woken after {timer} seconds")
                        mem += f"woken after {timer} seconds"
                        break
                time.sleep(10)
                full_time += 10 
                newids = get_lastid(tablenames)
                if isinstance(newids, str):
                    record("system",str(newids))
                    mem += f"error {newids}"
                    break
                check = idchecks(tablenames,lastids,newids) 
                if check : 
                    record("system",f"woken as {check} changed")
                    mem += f"woken as {check} changed"
                    break
        elif response["type"] == "wait":
            timer = int(response["time"])
            if timer < 0:
                record("system","enter a positive time")
                mem += f"enter a positive time"
                continue
            time.sleep(timer)
            record("system",f"woken after {timer} seconds")
            mem += f"woken after {timer} seconds"

if __name__ == "__main__": 
    a = input("\n0-start_agent\n1-sync_onefold\nenter: ")
    required = ["DATABASE_URL_OF_SYSTEM"]
    if a == "1" : 
        sync_onefold()
    elif a == "0" : 
        print("started agent")
        talky()
