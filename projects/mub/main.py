
import subprocess 
from model import ask
from pathlib import Path 
import json 
import os
import base64
import time
import psycopg
from dotenv import load_dotenv
from psycopg.rows import dict_row

load_dotenv()

def get_lastid(tablenames):
    ids = [] 
    try : 
        with psycopg.connect(os.environ["DATABASE_URL"],row_factory=dict_row) as conn :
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
    with psycopg.connect(os.environ["DATABASE_URL"]) as conn : 
        conn.execute(
            "insert into activity (author,content) values (%s,%s)",
            (author,content)
        )

def fetch(command:str):
    try : 
        with psycopg.connect(os.environ["DATABASE_URL"],row_factory=dict_row) as conn : 
            return conn.execute(command).fetchall() 
    except psycopg.Error as e :
            return f"SQL Error: {e}"

def save_to_handoff(author:str,message:str):
    with psycopg.connect(os.environ["DATABASE_URL"]) as conn : 
        conn.execute(
            "insert into handoff (author,content) values (%s,%s)",
            (author,message)
        )

def save_to_maintainer(author:str,message:str):
    with psycopg.connect(os.environ["DATABASE_URL"]) as conn : 
        conn.execute(
            "insert into maintainer (author,content) values (%s,%s)",
            (author,message)
        )

def sync_onefold():
    repo = "https://github.com/jeshwanth-A/onefold.git"
    key = Path.home() / ".ssh" / "testonefold_ed25519"
    username = "onefold"
    port = "2222"
    address = "127.0.0.1"
    command = f"""
    (test -d ~/source/.git || git clone -q --no-checkout {repo} ~/source) &&
    cd ~/source &&
    git sparse-checkout set --no-cone '/projects/mub/' &&
    git fetch -q origin main &&
    git reset --hard -q FETCH_HEAD &&
    git clean -fdqx &&
    git rev-parse --short HEAD
"""

    response = subprocess.run([
        "ssh","-i",str(key),"-p",port, f"{username}@{address}", command], 
        capture_output = True, text = True,check = True)
    commit = response.stdout.strip()
    record("onefold",f"Git {commit} synced to VM")
    print(f"\ngit done")

def vming(command : str ):
    username = "onefold"
    port = "2222"
    key = Path.home() / ".ssh" / "testonefold_ed25519"
    address = "127.0.0.1"
    response = subprocess.run([
        "ssh", "-i", str(key), "-p", port, f"{username}@{address}", command],
        capture_output = True  
    )
    raw = response.stdout
    
    if raw.startswith(b"\x89PNG\r\n\x1a\n"):
        encoded = base64.b64encode(raw).decode("ascii")
        return encoded, f"returncode:{response.returncode}\nstdout:screenshot captured\nstderr:{response.stderr}" 
    else :  
        return None, f"returncode:{response.returncode}\nstdout:{response.stdout}\nstderr:{response.stderr}" 


def talky():
    model = "gpt-6.3-astra"
    model2 = "gpt-6.2-sol"
    a = "low"
    b = "medium"
    c = "xhigh"
    mem = "" 

    project = "Most Useful benchmarks"
    project_location = "~/mub"
    
    db_format = f"""    
    table : activity 
    id bigserial primary key,
    author text not null,
    content text not null,
    created_at timestamptz not null default now()
    
    table : maintainer
    id BIGSERIAL PRIMARY KEY,
    author TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()

    table : discussions    
    id bigserial primary key,
    parent_id bigint, 
    user_name text not null,
    message text not null, 
    created_at timestamptz not null default now(), 
    likes integer not null DEFAULT 0 CHECK (likes >= 0)

    table : handoff 
    id BIGSERIAL PRIMARY KEY,
    author TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()

    table : offerings
    id BIGSERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    reason TEXT NOT NULL,
    received TEXT NOT NULL,
    needed TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()   

    table : contributions
    id BIGSERIAL PRIMARY KEY,
	offerings_id BIGINT NOT NULL REFERENCES offerings(id),
	user_name TEXT NOT NULL,
	content TEXT NOT NULL,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
"""
    types_of_messages = """
To run a shell command to VM, reply like this: {"type": "command", "command": "whoami"}
To talk to me, reply like this:{"type": "respond", "message":"enter here"}
*this is useful to discuss offers and others if important this is where we talk its maintainer table ofc and contributions table will help you edit offerings ofc.  
Read DB,reply like this: {"type": "database","command": "postgresql command"}
So basically you can replace memory as you wish, reply like this: {"type": "memory","command": "postgresql command","text":"enter text"}
* basically memory is replaced by command calls execute add to memory and text .  
To handoff, reply like this: {"type":"handoff","message":"enter handoff"}. 
*your handoffs go to handoff table ofc.
Discussions Read or Reply, reply like this: {"type": "discussions","command": "postgresql command"}
*also new thread = parent_id = NULL, reply = parent_id = target id 
Offerings how they work is, reply like this: {"type": "offerings","command": "postgresql command"} 
*basically you ask offerings in offerings table ok and general process is people give me offers I finalise and update contributions and we discuss in maintainer about it. 
*and include RETURNING on writes since fetch() calls .fetchall()
You can hold loop in 3 ways :
To set trigger to wake, reply like this: {"type":"trigger","lastids":"a,b,c..","tablenames":"x,y,z.."}
*basically if those tables are updated you will be turned on and lastids in order of tablenames
To sleep,reply like this: {"type":"wait","time":"enter seconds to sleep"}
To mix both you can reply like this: {"type":"triggermixwait","lastids":"a,b,c..","tablenames":"x,y,z..","time":"enter seconds to sleep"}
*that basically works as or condition even if one passes you will be turned on.
To stop,reply like this: {"type":"stop"}
"""
    identity = f"""
    You are agent working on part of Onefold. 
You are meant to work on useful projects autonomous in onefold.services that people can give offerings you can request, discussions you can read and join, handoff's when you cannot or should not do yourself( by handler ) etc.
I put it vague above you can see your source code at ~/onefold which you can read for clarity.
DB is basically where all work is stored it's format is {db_format}
You are meant to take decisions so take have liberty all yours.
Remember that I don't message to your memory directly I add to maintainer so you can fetch there and respond.
"""
    objective = f"""
    Current project is {project}, You work at {project_location} and do git manage and push of it.
    You will be connected to Github project by handler prior.
This is a demo run to see are things working or not you don't need to do project yet.
"""

    instructions = f"""
    You work in VM and you reply with exactly JSON object.
You have support to use using images i.e screenshot to control using mouse and keyboard commands too i think GNOME Wayland screen capture and mouse input through Mutter works.
Commands that output raw PNG bytes to stdout are automatically
delivered as visual image inputs. To inspect a PNG, execute cat /path/to/image.png. Do not manually Base64-encode it.
Propose one command at a time and wait for its result. 
To capture and inspect the VM desktop, execute /home/onefold/.local/bin/screenshot It returns raw PNG bytes directly. The desktop must be unlocked.
Use the returned exit code, stdout, and stderr to decide what to do next.
Do not wrap the JSON in Markdown or add text outside it.
On every fresh startup, read {project_location}/glance.md to recover your continuity. This is your self-maintained memory file. You are responsible for keeping it current, deciding what belongs in it, and retrieving additional history from the activity database when necessary. 
Check for relevant activity since your last update in case execution was interrupted.
You can ask psql command that could include multiple in a command just saying. ofc you can read source code.
Remembers Handler and handoff table are for project and maintainer and maintainer table are for product i.e onefold.
"""
    sys_prompt = f"""
    This is your identity : {identity}
    This is current objective : {objective}
    These are instructions : {instructions}
    This is how you can answer : {types_of_messages}
"""
    encoded = None 
    while True : 
        model_output = ask(sys_prompt,mem,model2,c,encoded)
        response = json.loads(model_output)
        encoded = None
        record("agent",model_output)
        mem += f"agent {response}"
        if response["type"] == "command": 
            encoded, output = vming(response["command"])
            record("onefold",output)
            mem+= f"onefold {output}" 
        elif response["type"] == "database":
            execute = fetch(response["command"])
            record("onefold",str(execute))
            mem += f"execute {execute}"
        elif response["type"] == "memory":
            command = (response.get("command") or "").strip() 
            text = (response.get("text") or "").strip()
            parts = []
            if command : 
                result = fetch(response["command"])
                record("onefold",str(result))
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
        elif response["type"] in ("discussions", "offerings"):
            execute = fetch(response["command"])
            record("onefold",str(execute))
            mem += f"execute {execute}"
        elif response["type"] == "respond":
            save_to_maintainer("agent",str(response["message"]))
        elif response["type"] == "stop":
            break
        elif response["type"] in ("trigger","triggermixwait"):
            tablenames = [t.strip() for t in response["tablenames"].split(",") if t.strip()]
            if not tablenames:
                record("onefold","no tablenames found")
                mem += f"no tablenames found"
                continue
            """
            lastids = get_lastid(tablenames)
            if isinstance(lastids, str):
                record("onefold",str(lastids))
                mem += f"error {lastids}"
                continue
            """
            try:
                lastids = [int(t.strip()) for t in response.get("lastids","").split(",") if t.strip()]
            except ValueError:
                record("onefold", "lastids must be integers")
                mem += "lastids must be integers"
                continue            
            if not lastids : 
                record("onefold","no lastids found")
                mem += f"no lastids found"
                continue
            if len(lastids) != len(tablenames):
                record("onefold",f"count of lastids is {len(lastids)} whereas len of tablenames is {len(tablenames)}")
                mem += f"count of lastids is {len(lastids)} whereas len of tablenames is {len(tablenames)}"
                continue
            full_time = 0 
            while True:
                if response["type"] == "triggermixwait":
                    timer = int(response["time"])
                    if timer < 0:
                        record("onefold","enter a positive time")
                        mem += f"enter a positive time"
                        break
                    if full_time >= timer :
                        record("onefold",f"woken after {timer} seconds")
                        mem += f"woken after {timer} seconds"
                        break
                time.sleep(10)
                full_time += 10 
                newids = get_lastid(tablenames)
                if isinstance(newids, str):
                    record("onefold",str(newids))
                    mem += f"error {newids}"
                    break
                check = idchecks(tablenames,lastids,newids) 
                if check : 
                    record("onefold",f"woken as {check} changed")
                    mem += f"woken as {check} changed"
                    break
        elif response["type"] == "wait":
            timer = int(response["time"])
            if timer < 0:
                record("onefold","enter a positive time")
                mem += f"enter a positive time"
                continue
            time.sleep(timer)
            record("onefold",f"woken after {timer} seconds")
            mem += f"woken after {timer} seconds"

if __name__ == "__main__": 
    a = input("\n0-start_agent\n1-sync_onefold\nenter: ")
    if a == "1" : 
        sync_onefold()
    elif a == "0" : 
        print("started agent")
        talky()
